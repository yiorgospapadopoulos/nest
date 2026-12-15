"""The card a chat's start_chat call shows the user (B177.8.1): every chat it would start,
and nothing starts unless the user presses Start. No rule, mode, Autopilot or pixie answers
it, and it never offers Always allow.
"""

from dataclasses import dataclass

from pydantic import JsonValue

from nestd.config.models import Effort, PermissionMode

START_CHAT_TOOL = "start_chat"
_EFFORT: dict[Effort, str] = {
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "xhigh": "Extra high",
    "max": "Max",
}
# The words of the composer's mode menu, for the card's text.
_MODES: dict[PermissionMode, str] = {
    "default": "Ask",
    "acceptEdits": "Accept edits",
    "plan": "Plan",
    "bypassPermissions": "Bypass",
    "auto": "Auto",
}


@dataclass(frozen=True)
class Proposed:
    """One chat a start_chat call would start, with its defaults filled in."""

    title: str
    prompt: str
    project: str
    engine: str
    model: str | None
    effort: Effort | None
    permission_mode: PermissionMode
    worktree: bool
    branch: str | None

    def shown(self) -> dict[str, JsonValue]:
        return {
            "title": self.title,
            "prompt": self.prompt,
            "project": self.project,
            "engine": self.engine,
            "model": self.model,
            "effort": self.effort,
            "permission_mode": self.permission_mode,
            "worktree": self.worktree,
            "branch": self.branch,
        }


def question(chats: list[Proposed]) -> str:
    if len(chats) == 1:
        return f'Start the chat "{chats[0].title}"?'
    return f"Start {len(chats)} chats?"


def payload(chats: list[Proposed]) -> dict[str, JsonValue]:
    """A permission card with the chats as text too: the phone and the Mac's Activity panel
    show a permission card's text, and nobody should start chats whose whole task they have
    not seen.
    """
    title = question(chats)
    return {
        "tool": START_CHAT_TOOL,
        "input": {"chats": len(chats)},
        "title": title,
        "reason": "\n\n".join(_described(index, chat) for index, chat in enumerate(chats, 1)),
        "always_rule": None,
        "always": False,
        "chats": [chat.shown() for chat in chats],
    }


def _described(index: int, chat: Proposed) -> str:
    model = chat.engine if chat.model is None else f"{chat.engine}, {chat.model}"
    place = "Project folder"
    if chat.worktree:
        place = "Own worktree" if chat.branch is None else f"Own worktree on {chat.branch}"
    details = [chat.project, model, place, _MODES[chat.permission_mode]]
    if chat.effort is not None:
        details.append(f"Thinking: {_EFFORT[chat.effort]}")
    return f"{index}. {chat.title}\n{', '.join(details)}\n{chat.prompt.strip()}"
