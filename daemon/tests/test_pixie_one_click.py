"""Pixies in one click (B171): the recommended pixies match their docs and are added with
their settings, a description gives a draft without creating anything, and a chat's
`create_pixie` makes a pixie only when the user says yes on its card.
"""

import asyncio
import json
import re
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest

from nestd.pixies.recommended import recommended
from nestd.providers.base import AgentTool, ToolRefusedError, ToolResult
from tests.api_client import Api, running_api
from tests.fake_provider import FakeRun, reply
from tests.fakes import FakeClock, FakeSecretStore
from tests.git_support import init_repo
from tests.test_api_approvals import pending
from tests.test_api_sessions import create, reach

DOCS = Path(__file__).parents[2] / "docs" / "recommended-pixies.md"
ACCESS = {"Read only": "read", "Edit": "edit"}
THINKING = {"Medium": "medium", "High": "high", "Extra high": "xhigh"}


@pytest.fixture
async def api(tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore) -> AsyncIterator[Api]:
    async with running_api(tmp_path, clock, secrets) as running:
        await running.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        yield running


def test_each_recommended_pixie_is_the_one_the_docs_show() -> None:
    doc = DOCS.read_text(encoding="utf-8")
    souls = dict(re.findall(r"^## (.+?)\n.*?```text\n(.*?)\n```", doc, re.DOTALL | re.MULTILINE))
    rows = {
        name: (handle, access, thinking)
        for name, handle, access, thinking in re.findall(
            r"^\| \[(.+?)\]\(#.+?\) \| `@(.+?)` \| .+? \| (.+?) \| (.+?) \|$", doc, re.MULTILINE
        )
    }

    shipped = recommended()

    # Security Audit needs an outside skill and stays hidden: the docs keep it, the app not.
    assert [p.name for p in shipped] == [name for name in rows if name != "Security Audit"]
    for pixie in shipped:
        handle, access, thinking = rows[pixie.name]
        assert pixie.soul == souls[pixie.name]
        assert (pixie.slug, pixie.project_access, pixie.effort) == (
            handle,
            ACCESS[access],
            THINKING[thinking],
        )


async def test_a_recommended_pixie_is_added_with_its_soul_and_settings(api: Api) -> None:
    listed = await api.http.get("/api/pixies/recommended")
    added = await api.http.post("/api/pixies/recommended/checker")
    again = await api.http.post("/api/pixies/recommended/checker")
    unknown = await api.http.post("/api/pixies/recommended/security-audit")

    pixie = added.json()
    soul = await api.http.get(f"/api/pixies/{pixie['id']}/files/soul")
    assert [p["slug"] for p in listed.json()][:3] == ["designer", "reviewer", "checker"]
    assert added.status_code == 201
    assert (pixie["name"], pixie["slug"], pixie["effort"]) == ("Checker", "checker", "xhigh")
    # Never Bypass unseen: the user's own mode for new pixies (D208).
    assert pixie["permission_mode"] == "default"
    assert soul.json()["text"].startswith("You are Checker. Your one job:")
    assert again.status_code == 409
    assert unknown.status_code == 404


async def test_a_description_gives_a_draft_and_creates_nothing(api: Api) -> None:
    answer = {
        "name": "PR Watch",
        "soul": "You are PR Watch. Your one job: list the pull requests waiting on the user.",
        "project_access": "read",
        "effort": "low",
    }
    api.provider.script(reply(f"Here it is:\n```json\n{json.dumps(answer)}\n```"))
    await api.http.post("/api/pixies", json={"name": "PR Watch"})

    drafted = await api.http.post(
        "/api/pixies/draft", json={"description": "Tell me which pull requests wait on me"}
    )

    draft = drafted.json()
    (run,) = api.provider.runs
    assert drafted.status_code == 200
    # The handle in use is not offered again.
    assert (draft["name"], draft["slug"]) == ("PR Watch", "pr-watch-2")
    assert (draft["project_access"], draft["effort"]) == ("read", "low")
    assert draft["soul"] == answer["soul"]
    assert "Tell me which pull requests wait on me" in run.inputs[0].text
    assert (run.spec.model, run.spec.bare, run.spec.keep_history) == ("haiku", True, False)
    assert run.spec.cwd == api.ctx.paths.drafts_dir
    assert [p["name"] for p in (await api.http.get("/api/pixies")).json()] == ["PR Watch"]


async def test_an_unreadable_draft_is_an_error_not_a_pixie(api: Api) -> None:
    api.provider.script(reply("Sure! I would call it PR Watch."))

    drafted = await api.http.post("/api/pixies/draft", json={"description": "pull requests"})

    assert drafted.status_code == 502
    assert (await api.http.get("/api/pixies")).json() == []


def create_tool(run: FakeRun) -> AgentTool:
    (tool,) = [t for t in run.spec.nest_tools if t.name == "create_pixie"]
    return tool


async def called(tool: AgentTool, args: dict[str, Any]) -> str | ToolResult:
    return await tool.handler(args)


@pytest.mark.parametrize(("behavior", "made"), [("allow", True), ("deny", False)])
async def test_a_chat_makes_a_pixie_only_when_the_user_says_yes(
    api: Api, behavior: str, made: bool
) -> None:
    api.provider.script(reply("ok"))
    session = await create(api)
    await reach(api, str(session["id"]), "idle")
    tool = create_tool(api.provider.runs[0])

    args = {"name": "Release notes", "soul": "You are Release notes.", "effort": "low"}
    call = asyncio.create_task(called(tool, args))
    item = await pending(api)
    payload = item["payload"]
    await api.http.post(f"/api/approvals/{item['id']}/resolve", json={"behavior": behavior})
    if made:
        assert await call == "Created Release notes. Any chat calls it with @release-notes."
    else:
        with pytest.raises(ToolRefusedError, match="chose not to create"):
            await call

    pixies = (await api.http.get("/api/pixies")).json()
    assert payload["user_only"] is True
    assert payload["always"] is False
    assert payload["pixie"]["slug"] == "release-notes"
    # The card shows what the user's defaults fill in, before anything exists.
    assert payload["pixie"]["project_access"] == "edit"
    assert [(p["slug"], p["effort"]) for p in pixies] == (
        [("release-notes", "low")] if made else []
    )


async def test_the_card_says_in_words_what_the_pixie_may_do(api: Api) -> None:
    """The phone and the Mac's Activity panel show the card's text only: a pixie that runs
    everything without asking was once approved there by its name alone."""
    api.provider.script(reply("ok"))
    session = await create(api)
    await reach(api, str(session["id"]), "idle")
    tool = create_tool(api.provider.runs[0])

    args = {
        "name": "Sweeper",
        "soul": "You are Sweeper. Delete what looks unused.",
        "permission_mode": "bypassPermissions",
        "effort": "high",
    }
    call = asyncio.create_task(called(tool, args))
    item = await pending(api)
    await api.http.post(f"/api/approvals/{item['id']}/resolve", json={"behavior": "deny"})
    with pytest.raises(ToolRefusedError):
        await call

    assert item["payload"]["reason"] == (
        "Project files: Edit\n"
        "Thinking: High\n"
        "Permissions: Bypass (runs everything without asking)\n"
        "\n"
        "You are Sweeper. Delete what looks unused."
    )
