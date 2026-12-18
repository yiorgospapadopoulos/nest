"""Claude Code's suggested next message (B179): with `--prompt-suggestions` it sends a
`prompt_suggestion` message after a turn, which the Agent SDK's parser drops as unknown
(0.2.189 to 0.2.199). This client passes it on as a `PromptSuggestion`.
"""

from collections.abc import AsyncIterator
from dataclasses import dataclass

from claude_agent_sdk import ClaudeSDKClient, CLIConnectionError, Message
from claude_agent_sdk._internal.message_parser import (  # pyright: ignore[reportPrivateUsage]
    parse_message,
)

PROMPT_SUGGESTION = "prompt_suggestion"


@dataclass(frozen=True)
class PromptSuggestion:
    text: str


def suggestion_of(data: dict[str, object]) -> PromptSuggestion | None:
    """The suggestion a raw stream message carries, if it is one with text."""
    if data.get("type") != PROMPT_SUGGESTION:
        return None
    text = data.get("suggestion")
    return PromptSuggestion(text) if isinstance(text, str) and text.strip() else None


class SuggestingClient(ClaudeSDKClient):
    """The SDK client, with Claude Code's suggestions passed on."""

    async def receive_messages(  # pyright: ignore[reportIncompatibleMethodOverride]
        self,
    ) -> AsyncIterator[Message | PromptSuggestion]:
        if not self._query:
            msg = "Not connected. Call connect() first."
            raise CLIConnectionError(msg)
        async for data in self._query.receive_messages():
            suggestion = suggestion_of(data)
            if suggestion is not None:
                yield suggestion
                continue
            message = parse_message(data)
            if message is not None:
                yield message
