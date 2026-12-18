"""B179: Codex's prediction of the user's next message reaches the chat."""

from pathlib import Path

from nestd.providers.base import UserInput
from nestd.providers.codex_rpc import JsonObject
from tests.async_support import until
from tests.codex_support import FakeAppServer, note, turn_completed
from tests.recording_sink import RecordingSink
from tests.test_codex_provider import Handler, provider, spec


def predicted(result: JsonObject) -> JsonObject:
    return note(
        "thread/prediction/updated", threadId="thread-1", sourceTurnId="turn-1", result=result
    )


def _split(message: JsonObject) -> tuple[str, JsonObject]:
    """A notification as `FakeAppServer.notify` takes it."""
    params = message["params"]
    assert isinstance(params, dict)
    return str(message["method"]), params


async def test_codex_is_asked_after_a_turn_and_its_guess_goes_to_the_chat(tmp_path: Path) -> None:
    server = FakeAppServer()
    sink = RecordingSink()
    run = await provider(tmp_path, server).open(
        spec(tmp_path, suggest_replies=True), Handler(), sink
    )
    server.script(
        note("turn/started", threadId="thread-1", turn={"id": "turn-1"}), turn_completed()
    )

    await run.send(UserInput("Shall I?"))
    await until(lambda: bool(server.requests("thread/prediction/request")))
    server.notify(*_split(predicted({"type": "failed"})))
    server.notify(*_split(predicted({"type": "completed", "text": " Yes, go ahead "})))
    await until(lambda: ("suggestion", "Yes, go ahead") in sink.calls)
    await run.close()

    assert server.requests("thread/prediction/request") == [
        {"threadId": "thread-1", "sourceTurnId": "turn-1"}
    ]
    assert [value for kind, value in sink.calls if kind == "suggestion"] == ["Yes, go ahead"]


async def test_a_codex_without_predictions_leaves_the_chat_as_it_was(tmp_path: Path) -> None:
    server = FakeAppServer()
    server.errors["thread/prediction/request"] = (-32601, "unknown method")
    sink = RecordingSink()
    run = await provider(tmp_path, server).open(
        spec(tmp_path, suggest_replies=True), Handler(), sink
    )
    server.script(
        note("turn/started", threadId="thread-1", turn={"id": "turn-1"}), turn_completed()
    )

    await run.send(UserInput("Shall I?"))
    await until(lambda: bool(server.requests("thread/prediction/request")))
    await run.close()

    assert not any(kind in ("suggestion", "stopped") for kind, _ in sink.calls)


async def test_a_run_nobody_types_in_never_asks_codex(tmp_path: Path) -> None:
    server = FakeAppServer()
    sink = RecordingSink()
    run = await provider(tmp_path, server).open(spec(tmp_path), Handler(), sink)
    server.script(
        note("turn/started", threadId="thread-1", turn={"id": "turn-1"}), turn_completed()
    )

    await run.send(UserInput("Check it"))
    await until(lambda: any(kind == "result" for kind, _ in sink.calls))
    await run.close()

    assert server.requests("thread/prediction/request") == []
