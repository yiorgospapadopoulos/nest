"""Antigravity's plan windows, read with its own `/usage` command (B177.0.2)."""

from datetime import UTC, datetime
from pathlib import Path

from pydantic import JsonValue

from nestd.providers.acp_process import AcpLaunch
from nestd.providers.acp_rpc import JsonObject
from nestd.providers.acp_usage import antigravity_usage, ask_command
from nestd.storage.db import Database
from nestd.usage.store import UsageStore
from tests.acp_support import FakeAgent, Step
from tests.fakes import FakeClock

# As the engine prints it: token counts first, then a line per model group and its limits.
REPLY = """### Session Usage
- **Session total:** data not available yet

### Quota Limits
- **Gemini Models**
  *(Models within this group: Pro, Flash)*
  - **Weekly Limit Remaining:** 70% remaining (resets Dec 14, 2026, 14:40 UTC)
  - **Five Hour Limit Remaining:** 0% remaining (resets Dec 08, 2026, 13:44 UTC)
- **Claude and GPT models**
  - **Weekly Limit Remaining:** 40% remaining (resets Oct 03, 2026, 09:00 UTC)
  - **Five Hour Limit Remaining:** 100% remaining
  - **Extra Credits:** 120 units remaining
"""


async def test_each_group_is_kept_and_the_chip_gets_the_tightest(
    db: Database, clock: FakeClock
) -> None:
    info = antigravity_usage(REPLY)
    assert info is not None
    store = UsageStore(db, clock)

    await store.update_limits(info)

    chip = await store.engine_limits("antigravity")
    assert [(w.label, round(w.utilization, 2)) for w in chip.windows] == [
        ("5 hour", 1.0),
        ("Weekly", 0.6),
    ]
    assert chip.windows[1].resets_at == datetime(2026, 10, 3, 9, tzinfo=UTC)
    listed = await store.windows("antigravity-main")
    assert [(w.label, round(w.utilization, 2)) for w in listed] == [
        ("5 hour", 1.0),
        ("Claude and GPT models 5 hour", 0.0),
        ("Gemini Models 5 hour", 1.0),
        ("Weekly", 0.6),
        ("Claude and GPT models weekly", 0.6),
        ("Gemini Models weekly", 0.3),
    ]


def test_a_login_without_quotas_reports_nothing() -> None:
    reply = "### Quota Limits\n- Not applicable for current authentication method.\n"

    assert antigravity_usage(reply) is None


def engine(commands: list[str]) -> FakeAgent:
    """Antigravity listing `commands` once its session opens, answering `/usage`."""
    agent = FakeAgent()
    agent.answer_with("initialize", {"protocolVersion": 1})
    listed: list[JsonValue] = [{"name": name, "description": ""} for name in commands]
    known: JsonObject = {"sessionUpdate": "available_commands_update", "availableCommands": listed}
    agent.script(
        "session/new",
        [Step("answer", {"result": {"sessionId": "s1"}}), Step("push", update(known))],
    )
    chunk: JsonObject = {
        "sessionUpdate": "agent_message_chunk",
        "content": {"type": "text", "text": REPLY},
    }
    agent.script(
        "session/prompt",
        [Step("push", update(chunk)), Step("answer", {"result": {"stopReason": "end_turn"}})],
    )
    return agent


def update(fields: JsonObject) -> JsonObject:
    return {
        "jsonrpc": "2.0",
        "method": "session/update",
        "params": {"sessionId": "s1", "update": fields},
    }


async def test_the_command_is_sent_only_when_the_engine_lists_it(tmp_path: Path) -> None:
    launch = AcpLaunch(("agy_acp_server.par",), {})
    listing = engine(["usage", "compact"])
    silent = engine(["compact"])

    assert await ask_command(launch, tmp_path, "usage", listing) == REPLY
    assert listing.requests("session/prompt")[0]["prompt"] == [{"type": "text", "text": "/usage"}]
    # As a plain prompt it would be a model turn.
    assert await ask_command(launch, tmp_path, "usage", silent) is None
    assert "session/prompt" not in silent.methods()
