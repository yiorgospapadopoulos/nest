"""B179: Claude Code's suggested next message reaches the chat."""

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from claude_agent_sdk import AssistantMessage, TextBlock

from nestd.providers.base import PermissionDecision, SessionSpec
from nestd.providers.claude import build_options
from nestd.providers.claude_suggestions import PromptSuggestion, SuggestingClient
from tests.async_support import until
from tests.test_claude_provider import RESULT, Opened, ScriptedHandler


class RawStream:
    """The SDK's query, giving the CLI's stream messages as they were read."""

    def __init__(self, *messages: dict[str, Any]) -> None:
        self.messages = messages

    async def receive_messages(self) -> AsyncIterator[dict[str, Any]]:
        for message in self.messages:
            yield message


async def test_the_client_passes_claude_codes_suggestion_on() -> None:
    client = SuggestingClient()
    client._query = RawStream(  # pyright: ignore[reportPrivateUsage, reportAttributeAccessIssue]
        {"type": "assistant", "message": {"content": [], "model": "m"}},
        {
            "type": "prompt_suggestion",
            "suggestion": "Run the tests",
            "uuid": "u",
            "session_id": "s",
        },
        {"type": "prompt_suggestion", "suggestion": "  ", "uuid": "u", "session_id": "s"},
        {"type": "something_newer"},
    )

    received = [message async for message in client.receive_messages()]

    assert len(received) == 2
    assert isinstance(received[0], AssistantMessage)
    assert received[1] == PromptSuggestion("Run the tests")


async def test_a_suggestion_after_the_turn_goes_to_the_chat(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default", suggest_replies=True))

    client.push(
        AssistantMessage(content=[TextBlock("Shall I?")], model="m"),
        RESULT,
        PromptSuggestion("Yes"),
    )
    await until(lambda: ("suggestion", "Yes") in opened.sink.calls)
    await run.close()

    names = [name for name, _ in opened.sink.calls]
    assert names.index("result") < names.index("suggestion")


def test_claude_code_is_asked_for_suggestions_only_where_someone_types(tmp_path: Path) -> None:
    handler = ScriptedHandler(PermissionDecision("allow"))
    typed = build_options(SessionSpec(tmp_path, None, suggest_replies=True), handler)
    alone = build_options(SessionSpec(tmp_path, None), handler)

    assert typed.extra_args["prompt-suggestions"] == "true"
    assert "prompt-suggestions" not in alone.extra_args

