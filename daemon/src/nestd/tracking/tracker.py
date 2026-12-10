"""One session's task list, agents and latest summary, built by applying its events."""

from pydantic import TypeAdapter

from nestd.events import types
from nestd.events.models import Event
from nestd.providers.base import (
    AgentTask,
    MessageBlock,
    PlanStep,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
)
from nestd.tracking.agents import AgentBoard, Change
from nestd.tracking.tasks import TaskList

_BLOCKS = TypeAdapter(list[MessageBlock])
_STEPS = TypeAdapter(list[PlanStep])
# The events a tracker follows; `apply` passes over any other.
TRACKED = frozenset(
    {
        types.SESSION_CREATED,
        types.SESSION_WORKSPACE,
        types.SESSION_USER_MESSAGE,
        types.SESSION_AGENT_TASK,
        types.SESSION_PLAN,
        types.SESSION_AGENT_PAUSED,
        types.SESSION_STATE,
        types.SESSION_MESSAGE,
    }
)


class SessionTracker:
    def __init__(self) -> None:
        self.tasks = TaskList()
        self.agents = AgentBoard()
        # The main agent's latest text, used as the summary of its work.
        self.summary: str | None = None
        self.last_event_id = 0
        # Restored from the last published snapshots, not from every event (`restore.py`);
        # the task list then has in it what came up to the event `tasks_through`.
        self.restored = False
        self.tasks_through = 0
        # The task list is not the one last published, as building a tracker is quiet.
        self.tasks_unpublished = False

    def apply(self, event: Event, blocks: list[MessageBlock] | None = None) -> tuple[bool, Change]:
        """Apply one persisted event; whether the tasks changed, and how the agents did.
        `blocks` are a message's own, when they are still at hand."""
        self.last_event_id = max(self.last_event_id, event.id or 0)
        listed = (event.id or 0) <= self.tasks_through
        payload = event.payload
        match event.type:
            case types.SESSION_CREATED:
                session = payload["session"]
                cwd = session.get("cwd") if isinstance(session, dict) else None
                self.agents.root = cwd if isinstance(cwd, str) else None
                self.agents.started(event.ts)
            case types.SESSION_WORKSPACE:
                self.agents.root = str(payload["path"])
            case types.SESSION_USER_MESSAGE:
                # Messages to keep going on the same work, from Autopilot or after a restart
                # (B177.1), are not the user's: the list stays.
                if payload.get("origin") in ("autopilot", "restart_resume"):
                    return False, Change.NONE
                return not listed and self.tasks.clear(), Change.NONE
            case types.SESSION_AGENT_TASK:
                return False, self.agents.task(AgentTask.model_validate(payload), event.ts)
            case types.SESSION_PLAN:
                steps = _STEPS.validate_python(payload["steps"])
                parent = payload.get("parent_tool_use_id")
                if isinstance(parent, str):
                    return False, self.agents.plan(parent, steps)
                return not listed and self.tasks.replace(steps), Change.NONE
            case types.SESSION_AGENT_PAUSED:
                paused = payload.get("paused") is True
                return False, self.agents.paused(str(payload["tool_use_id"]), paused)
            case types.SESSION_STATE:
                return False, self.agents.state(str(payload["state"]), event.ts)
            case types.SESSION_MESSAGE:
                parent = payload.get("parent_tool_use_id")
                return self._message(
                    _BLOCKS.validate_python(payload["blocks"]) if blocks is None else blocks,
                    parent if isinstance(parent, str) else None,
                    event,
                    listed,
                )
            case _:
                pass
        return False, Change.NONE

    def _message(
        self, blocks: list[MessageBlock], parent: str | None, event: Event, listed: bool
    ) -> tuple[bool, Change]:
        tasks_changed = False
        if parent is None:
            for block in blocks:
                if isinstance(block, ToolUseBlock):
                    self.tasks.tool_use(block)
                elif isinstance(block, ToolResultBlock) and listed:
                    self.tasks.settled(block.tool_use_id)
                elif isinstance(block, ToolResultBlock):
                    tasks_changed = self.tasks.tool_result(block) or tasks_changed
                elif isinstance(block, TextBlock) and block.text.strip():
                    self.summary = block.text
        return tasks_changed, self.agents.message(blocks, parent, event.ts)
