"""The subagents a project chat's run can call, and the teams a message can call (B40)."""

import hashlib
import json
import re
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from functools import cached_property
from typing import Protocol

from pydantic import JsonValue

from nestd.providers.base import (
    AgentTask,
    AgentTool,
    CallRules,
    MessageBlock,
    Subagent,
    TokenUsage,
)
from nestd.sessions.models import NewSession, Session


def mention(name: str) -> re.Pattern[str]:
    """`@name` as a whole token: after the start or a space, before the end, a space or
    punctuation.
    """
    return re.compile(rf"(?<!\S)@{re.escape(name)}(?![\w-])")


@dataclass(frozen=True)
class TeamCall:
    """A team the user can call with `@handle`: the instruction appended to the message
    the agent gets when they do. The chat shows only what the user typed.
    """

    handle: str
    instruction: str

    @cached_property
    def mention(self) -> re.Pattern[str]:
        return mention(self.handle)


@dataclass(frozen=True)
class OfferedPixie:
    """A pixie a project chat's run offers as the subagent `slug` (B46); `team_handle` is
    set when it is in a team the chat can call, which is then the only way to call it, and
    `leader` when it leads that team (B70).
    """

    id: str
    slug: str
    name: str
    team_id: str | None = None
    team_handle: str | None = None
    leader: bool = False


@dataclass(frozen=True)
class ChatAgents:
    subagents: Mapping[str, Subagent] = field(default_factory=dict[str, Subagent])
    teams: tuple[TeamCall, ...] = ()
    # The pixies among the subagents, by slug; only a project chat's (B46).
    pixies: Mapping[str, OfferedPixie] = field(default_factory=dict[str, OfferedPixie])
    # Which agents may call which of the pixies (B70).
    rules: CallRules | None = None
    # The pixies among the subagents the run calls with the call_pixie tool, by slug, to
    # their ids: each runs as its own session, since it or the run is on an engine that
    # takes no Nest-defined subagents (Codex, B91). The rest are the engine's subagents.
    tool_calls: Mapping[str, str] = field(default_factory=dict[str, str])

    @cached_property
    def fingerprint(self) -> str:
        """Changes with any definition: a run opened with another set needs a new one."""
        data = {
            "subagents": {name: asdict(sub) for name, sub in sorted(self.subagents.items())},
            "teams": [asdict(team) for team in self.teams],
            "rules": None if self.rules is None else _rules(self.rules),
            "tool_calls": dict(sorted(self.tool_calls.items())),
        }
        return _digest(data)

    @cached_property
    def engine_subagents(self) -> Mapping[str, Subagent]:
        """The subagents the run's engine runs itself: all but the called ones."""
        return {name: sub for name, sub in self.subagents.items() if name not in self.tool_calls}

    def pixie_fingerprint(self, slug: str) -> str:
        """Changes with the pixie's definition: its soul, memory or settings (B46)."""
        return _digest(asdict(self.subagents[slug]))

    def message(self, text: str) -> str:
        """`text` as the agent gets it: each team it mentions adds its instruction once."""
        return text + "".join(
            team.instruction for team in self.teams if team.mention.search(text) is not None
        )

    def member_call(self, text: str) -> str | None:
        """Why `text` cannot be sent: it calls a pixie of a team on its own (B46)."""
        for pixie in self.pixies.values():
            if pixie.team_handle is not None and mention(pixie.slug).search(text) is not None:
                return f"{pixie.name} is in @{pixie.team_handle}; call the team or a solo copy"
        return None

    def mentioned_pixies(self, text: str) -> list[OfferedPixie]:
        """The solo pixies `text` calls with `@slug`."""
        return [
            pixie
            for pixie in self.pixies.values()
            if pixie.team_handle is None and mention(pixie.slug).search(text) is not None
        ]

    def team_members(self, text: str) -> list[OfferedPixie]:
        """The pixies of the teams `text` calls with `@handle`."""
        called = {team.handle for team in self.teams if team.mention.search(text) is not None}
        return [pixie for pixie in self.pixies.values() if pixie.team_handle in called]


def _rules(rules: CallRules) -> dict[str, object]:
    return {
        "pixies": sorted(rules.pixies),
        "main": sorted(rules.main),
        "leaders": {slug: sorted(members) for slug, members in rules.leaders.items()},
    }


def _digest(data: object) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


NO_AGENTS = ChatAgents()

type ChatAgentsSource = Callable[[NewSession], Awaitable[ChatAgents]]
"""The pixies a project chat can call with `@slug`, as Claude Code subagents, and the
teams it can call with `@handle` (B40); in a pixie's own chat, every other pixie (B41).
A chat not created yet is asked for with what it will be.
"""


type CallToolsSource = Callable[[Session, "ChatAgents"], tuple[AgentTool, ...]]
"""The tools a run calls its `ChatAgents.tool_calls` pixies with (B91): none when it has
none to call. The session is the calling chat.
"""


@dataclass(frozen=True)
class CallOrigin:
    """The pixie call an approval comes from, by tool use id as the chat's group lists
    its calls (B114): `call` the group's slot (a team member's leader call), `agent` the
    innermost call (the member's own).
    """

    call: str
    agent: str


class PixieCalls(Protocol):
    """Follows the pixies a project chat's run calls (B46), with the run's `agents`."""

    async def note(self, session_id: str, agents: ChatAgents, text: str) -> str:
        """What the agent gets after `text` besides the team instructions: how to continue
        the pixies it calls again.
        """
        ...

    async def message(
        self,
        session_id: str,
        agents: ChatAgents,
        blocks: list[MessageBlock],
        parent_tool_use_id: str | None,
    ) -> None:
        """An agent's message, with its tool calls and results: the main agent's, or with
        `parent_tool_use_id` a subagent's, such as a team's leader calling its members.
        """
        ...

    async def task(self, session_id: str, agents: ChatAgents, update: AgentTask) -> None: ...

    async def origin(self, session_id: str, agent_ids: Sequence[str]) -> CallOrigin | None:
        """The chat's running pixie call whose agent is the first of `agent_ids` it has
        (engine subagent ids and called sessions, innermost first); None when none is.
        """
        ...


class CallBridge(Protocol):
    """The calls made with Nest's call_pixie tool (B112): each called pixie's session works
    as a subagent of its caller, its work shown under the call.
    """

    async def message(
        self, session_id: str, blocks: list[MessageBlock], parent_tool_use_id: str | None
    ) -> None:
        """Any run's message: its call_pixie calls, and a called session's work."""
        ...

    async def relay(self, session_id: str, event_type: str, payload: dict[str, JsonValue]) -> None:
        """Another event of a run, such as its text as written or its plan."""
        ...

    async def turn_tokens(
        self,
        session_id: str,
        tokens: TokenUsage,
        model: str | None = None,
        account_id: str | None = None,
    ) -> bool:
        """Whether a called session's turn counts as its caller's subagent usage."""
        ...

    async def stop(self, session_id: str, task_id: str) -> bool:
        """Stop the session's call by its tool call or called session id, if it has one."""
        ...

    async def released(self, session_id: str) -> None:
        """The session was archived: its calls end with its run."""
        ...

    def calling(self, session_id: str) -> bool:
        """Whether a pixie the session called is still working."""
        ...
