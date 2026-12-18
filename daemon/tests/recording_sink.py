from pathlib import Path

from nestd.config.models import PermissionMode
from nestd.providers.base import (
    AgentTask,
    CommandCatalog,
    EngineDetails,
    HookOutput,
    LimitHit,
    McpServer,
    MessageBlock,
    NoticeKind,
    PlanStep,
    ResultInfo,
    TokenUsage,
    UsageInfo,
)


class RecordingSink:
    def __init__(self) -> None:
        self.calls: list[tuple[str, object]] = []

    async def message(self, blocks: list[MessageBlock], parent_tool_use_id: str | None) -> None:
        self.calls.append(("message", (blocks, parent_tool_use_id)))

    async def text_delta(self, text: str) -> None:
        self.calls.append(("text_delta", text))

    async def thinking(self, active: bool) -> None:
        self.calls.append(("thinking", active))

    async def thinking_delta(self, text: str, parent_tool_use_id: str | None) -> None:
        self.calls.append(("thinking_delta", (text, parent_tool_use_id)))

    async def subagent_delta(self, text: str, parent_tool_use_id: str) -> None:
        self.calls.append(("subagent_delta", (text, parent_tool_use_id)))

    async def hook(self, output: HookOutput) -> None:
        self.calls.append(("hook", output))

    async def result(self, info: ResultInfo) -> None:
        self.calls.append(("result", info))

    async def usage(self, info: UsageInfo) -> None:
        self.calls.append(("usage", info))

    async def suggestion(self, text: str) -> None:
        self.calls.append(("suggestion", text))

    async def subagent_usage(
        self, message_id: str, tokens: TokenUsage, model: str | None = None
    ) -> None:
        self.calls.append(("subagent_usage", (message_id, tokens, model)))

    async def limit_hit(self, hit: LimitHit) -> None:
        self.calls.append(("limit_hit", hit))

    async def provider_session_id(self, session_id: str) -> None:
        self.calls.append(("provider_session_id", session_id))

    async def background_tasks(self, running: int) -> None:
        self.calls.append(("background_tasks", running))

    async def task(self, update: AgentTask) -> None:
        self.calls.append(("task", update))

    async def plan(self, steps: list[PlanStep], parent_tool_use_id: str | None) -> None:
        self.calls.append(("plan", (steps, parent_tool_use_id)))

    async def connectors(self, servers: list[McpServer]) -> None:
        self.calls.append(("connectors", servers))

    async def commands(self, catalog: CommandCatalog) -> None:
        self.calls.append(("commands", catalog))

    async def engine_details(self, details: EngineDetails) -> None:
        self.calls.append(("engine_details", details))

    async def stopped(self, error: str) -> None:
        self.calls.append(("stopped", error))

    async def notice(self, kind: NoticeKind, text: str) -> None:
        self.calls.append(("notice", (kind, text)))

    async def permission_mode(self, mode: PermissionMode) -> None:
        self.calls.append(("permission_mode", mode))

    async def checkpoint(self, checkpoint_id: str) -> None:
        self.calls.append(("checkpoint", checkpoint_id))

    async def folder_changed(self, folder: Path, *, removed: bool) -> None:
        self.calls.append(("folder_changed", (folder, removed)))

    async def message_taken(self, message_id: str, checkpoint_id: str) -> None:
        self.calls.append(("message_taken", (message_id, checkpoint_id)))
