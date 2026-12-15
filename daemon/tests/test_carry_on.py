"""Chats cut off by a restart, a crash or an update carry on by themselves (B177.1)."""

from datetime import timedelta
from pathlib import Path
from typing import Any

from nestd.events import types
from nestd.sessions.carry_on import GAVE_UP_TEXT, RESUME_TEXT
from tests.api_client import Api, running_api
from tests.async_support import until
from tests.fake_provider import ask, hang, reply, until_interrupted
from tests.fakes import FakeClock, FakeSecretStore
from tests.git_support import init_repo
from tests.habit_support import make_habit, make_pixie, runs


async def start_chat(api: Api, tmp_path: Path) -> str:
    """A chat in the middle of a turn that never ends on its own."""
    await api.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
    api.provider.script(hang())
    created = await api.http.post("/api/sessions", json={"repo": "repo", "prompt": "build it"})
    session_id = str(created.json()["id"])
    await until(lambda: bool(api.provider.runs) and bool(api.provider.runs[0].inputs))
    return session_id


async def events(api: Api, session_id: str) -> list[dict[str, Any]]:
    return (await api.http.get(f"/api/sessions/{session_id}/events")).json()


async def state_of(api: Api, session_id: str) -> str:
    return (await api.http.get(f"/api/sessions/{session_id}")).json()["state"]


async def reach(api: Api, session_id: str, state: str) -> None:
    async def reached() -> bool:
        states = [
            e["payload"]["state"]
            for e in await events(api, session_id)
            if e["type"] == types.SESSION_STATE
        ]
        return bool(states) and states[-1] == state

    await until(reached)


async def notes(api: Api, session_id: str) -> list[str]:
    return [
        str(e["payload"]["text"])
        for e in await events(api, session_id)
        if e["type"] == types.SESSION_USER_MESSAGE
        and e["payload"].get("origin") == "restart_resume"
    ]


async def test_a_chat_cut_off_by_a_restart_carries_on_by_itself(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        session_id = await start_chat(first, tmp_path)

    async with running_api(tmp_path, clock, secrets, script=[reply("done")]) as second:
        await reach(second, session_id, "idle")
        (run,) = second.provider.runs

        assert [i.text for i in run.inputs] == [RESUME_TEXT]
        assert await notes(second, session_id) == [RESUME_TEXT]


async def test_a_chat_cut_off_more_than_a_day_ago_waits_for_the_user(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        session_id = await start_chat(first, tmp_path)
    clock.advance(timedelta(hours=25))

    async with running_api(tmp_path, clock, secrets) as second:
        assert await state_of(second, session_id) == "interrupted"
        assert second.provider.runs == []


async def test_a_chat_the_user_stopped_does_not_carry_on(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        await first.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        first.provider.script(until_interrupted())
        created = await first.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(first, session_id, "running")
        await first.http.post(f"/api/sessions/{session_id}/interrupt")
        await reach(first, session_id, "interrupted")

    async with running_api(tmp_path, clock, secrets) as second:
        assert await state_of(second, session_id) == "interrupted"
        assert second.provider.runs == []


async def test_a_chat_stopped_just_before_the_restart_does_not_carry_on(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    """The daemon stops before the engine has ended the turn the user stopped."""
    async with running_api(tmp_path, clock, secrets) as first:
        session_id = await start_chat(first, tmp_path)
        await first.http.post(f"/api/sessions/{session_id}/interrupt")

    async with running_api(tmp_path, clock, secrets) as second:
        assert await state_of(second, session_id) == "interrupted"
        assert second.provider.runs == []


async def test_a_chat_waiting_on_a_permission_shows_it_again_and_the_answer_resumes_it(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        await first.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        first.provider.script(ask("Bash", hang()))
        created = await first.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(first, session_id, "waiting")

    async with running_api(tmp_path, clock, secrets) as second:
        waiting = await state_of(second, session_id)
        (card,) = (await second.http.get("/api/approvals", params={"status": "pending"})).json()
        no_run_yet = second.provider.runs == []
        second.provider.script(reply("done"))
        answered = await second.http.post(
            f"/api/approvals/{card['id']}/resolve", json={"behavior": "allow"}
        )
        await reach(second, session_id, "idle")
        (run,) = second.provider.runs

    assert waiting == "waiting"
    assert no_run_yet
    assert (card["kind"], card["payload"]["tool"], card["payload"]["restored"]) == (
        "permission",
        "Bash",
        True,
    )
    assert answered.status_code == 200
    assert run.inputs[0].text == (
        "Nest restarted while you waited for permission to use Bash. "
        "The user allowed it, so try it again."
    )


async def test_a_card_a_pixie_answers_resumes_the_chat_and_the_retry_is_allowed(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        await first.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        first.provider.script(ask("Bash", hang()))
        created = await first.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(first, session_id, "waiting")

    async with running_api(tmp_path, clock, secrets) as second:
        (card,) = await second.ctx.approvals.blocking(session_id)
        second.provider.script(ask("Bash", reply("done")))
        # As a pixie's answer tool does: straight to the queue, not through the route.
        await second.ctx.approvals.resolve(
            card.id, {"behavior": "allow", "message": None, "always": False}
        )
        await reach(second, session_id, "idle")
        (run,) = second.provider.runs
        pending = await second.ctx.approvals.blocking(session_id)

    assert [d.behavior for d in run.decisions] == ["allow"]
    assert pending == []


async def test_an_allow_the_resumed_turn_did_not_use_is_asked_again_later(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        await first.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        first.provider.script(ask("Bash", hang()))
        created = await first.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(first, session_id, "waiting")

    async with running_api(tmp_path, clock, secrets) as second:
        (card,) = await second.ctx.approvals.blocking(session_id)
        # The resumed turn ends without trying the command again.
        second.provider.script(reply("done"), ask("Bash", reply("ok")))
        await second.http.post(f"/api/approvals/{card.id}/resolve", json={"behavior": "allow"})
        await reach(second, session_id, "idle")
        await second.http.post(f"/api/sessions/{session_id}/messages", json={"text": "now run it"})
        await reach(second, session_id, "waiting")
        (asked,) = await second.ctx.approvals.blocking(session_id)

    assert asked.id != card.id
    assert asked.payload["tool"] == "Bash"


async def test_a_habit_run_cut_off_by_a_restart_carries_on_with_its_minutes_counted_again(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        pixie = await make_pixie(first.ctx)
        habit = await make_habit(first.ctx, pixie.id, max_minutes=20)
        first.provider.script(hang())
        await first.ctx.habits.run_now(pixie.id, habit.id)
        await first.ctx.habit_scheduler.tick()
        await until(lambda: bool(first.provider.runs) and bool(first.provider.runs[0].inputs))
    # Longer down than the habit's minutes.
    clock.advance(timedelta(hours=1))

    async with running_api(tmp_path, clock, secrets, script=[hang()]) as second:
        scheduler = second.ctx.habit_scheduler
        await scheduler.recover()
        await until(lambda: bool(second.provider.runs) and bool(second.provider.runs[0].inputs))
        await scheduler.tick()
        (run,) = await runs(second.ctx, habit)
        going_on = scheduler.current_run is not None

    assert going_on
    assert run.outcome == "running"


async def test_a_message_instead_of_the_answer_replaces_the_card(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        await first.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        first.provider.script(ask("Bash", hang()))
        created = await first.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(first, session_id, "waiting")

    async with running_api(tmp_path, clock, secrets, script=[reply("ok")]) as second:
        await second.http.post(
            f"/api/sessions/{session_id}/messages", json={"text": "do it another way"}
        )
        await reach(second, session_id, "idle")
        pending = (await second.http.get("/api/approvals", params={"status": "pending"})).json()

    assert pending == []


async def test_stop_ends_the_wait_of_a_chat_a_restart_left_waiting(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        await first.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        first.provider.script(ask("Bash", hang()))
        created = await first.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(first, session_id, "waiting")

    async with running_api(tmp_path, clock, secrets) as second:
        stopped = await second.http.post(f"/api/sessions/{session_id}/interrupt")
        state = await state_of(second, session_id)
        pending = (await second.http.get("/api/approvals", params={"status": "pending"})).json()

    assert stopped.status_code == 202
    assert state == "interrupted"
    assert pending == []


async def test_a_chat_cut_off_again_three_times_in_a_row_waits_with_the_reason(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        session_id = await start_chat(first, tmp_path)
    for _ in range(3):
        async with running_api(tmp_path, clock, secrets, script=[hang()]) as again:
            await until(lambda: bool(again.provider.runs) and bool(again.provider.runs[0].inputs))

    async with running_api(tmp_path, clock, secrets) as last:
        state = await state_of(last, session_id)
        runs = list(last.provider.runs)
        shown = [
            e["payload"]["text"]
            for e in await events(last, session_id)
            if e["type"] == types.SESSION_NOTICE
        ]
    # The next start leaves it alone too, without saying it again.
    async with running_api(tmp_path, clock, secrets) as after:
        runs_after = list(after.provider.runs)
        shown_after = [
            e for e in await events(after, session_id) if e["type"] == types.SESSION_NOTICE
        ]

    assert state == "interrupted"
    assert runs == runs_after == []
    assert shown == [GAVE_UP_TEXT.format(tries=3)]
    assert len(shown_after) == 1


async def test_a_turn_that_ends_normally_starts_the_count_again(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        session_id = await start_chat(first, tmp_path)
    for _ in range(2):
        async with running_api(tmp_path, clock, secrets, script=[hang()]) as again:
            await until(lambda: bool(again.provider.runs) and bool(again.provider.runs[0].inputs))
    # The third carries on and finishes, then the next turn is cut off again.
    async with running_api(tmp_path, clock, secrets, script=[reply("done"), hang()]) as third:
        await reach(third, session_id, "idle")
        await third.http.post(f"/api/sessions/{session_id}/messages", json={"text": "next"})
        await until(lambda: len(third.provider.runs[0].inputs) == 2)

    async with running_api(tmp_path, clock, secrets, script=[reply("done")]) as last:
        await reach(last, session_id, "idle")
        assert [i.text for i in last.provider.runs[0].inputs] == [RESUME_TEXT]


async def test_the_computer_stays_awake_while_a_chat_works(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    async with running_api(tmp_path, clock, secrets) as api:
        await api.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        api.provider.script(hang())
        created = await api.http.post("/api/sessions", json={"repo": "repo", "prompt": "x"})
        session_id = str(created.json()["id"])
        await reach(api, session_id, "running")
        await until(lambda: api.ctx.awake.holding)
        working = api.ctx.awake.holding
        await api.http.post(f"/api/sessions/{session_id}/interrupt")
        await reach(api, session_id, "interrupted")
        await until(lambda: not api.ctx.awake.holding)
        after = api.ctx.awake.holding

        limits = (await api.http.get("/api/limits/settings")).json()
        await api.http.put("/api/limits/settings", json={**limits, "keep_awake": False})
        api.provider.script(hang())
        await api.http.post(f"/api/sessions/{session_id}/messages", json={"text": "more"})
        await reach(api, session_id, "running")
        switched_off = api.ctx.awake.holding

    assert (working, after, switched_off) == (True, False, False)
