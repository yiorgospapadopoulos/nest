import asyncio
import json
import logging
import os
from dataclasses import replace
from pathlib import Path
from typing import Any, cast

import pytest
from claude_agent_sdk import (
    AgentDefinition,
    AssistantMessage,
    ClaudeAgentOptions,
    PermissionResultAllow,
    PermissionResultDeny,
    PermissionUpdate,
    ProcessError,
    ResultMessage,
    SystemMessage,
    TaskNotificationMessage,
    TaskStartedMessage,
    TaskUpdatedMessage,
    TextBlock,
    ToolPermissionContext,
)
from claude_agent_sdk._internal.transport.subprocess_cli import SubprocessCLITransport
from pydantic import JsonValue

from nestd.logging_setup import ENGINE_STDERR_LOGGER
from nestd.providers.base import (
    AccountInfo,
    AgentTask,
    AgentTool,
    CallRules,
    CommandCatalog,
    ContextUsage,
    EngineDetails,
    FileInput,
    ImageInput,
    McpServer,
    ModelOption,
    PermissionDecision,
    PermissionRequest,
    PlanDecision,
    PlanRequest,
    QuestionAnswer,
    QuestionRequest,
    RunAccount,
    SessionSpec,
    SlashCommand,
    Subagent,
    UserInput,
)
from nestd.providers.claude import ClaudeProvider, ClaudeRun, build_options
from nestd.providers.claude_questions import QUESTION_TIMEOUT_SECONDS
from nestd.providers.git_guard import (
    GIT_WORKTREE_RULES,
    GIT_WRITE_RULES,
    block_git_writes,
    block_subagent_git_writes,
    block_worktree_removal,
)
from nestd.providers.push_block import NO_PUSH_ENV, helpers
from tests.async_support import until
from tests.fake_sdk import FakeSdkClient
from tests.recording_sink import RecordingSink

RESULT = ResultMessage(
    subtype="success",
    duration_ms=1,
    duration_api_ms=1,
    is_error=False,
    num_turns=1,
    session_id="sdk-1",
)


NOT_APPROVED = PlanDecision(approved=False)


class ScriptedHandler:
    def __init__(self, decision: PermissionDecision, plan: PlanDecision = NOT_APPROVED) -> None:
        self.decision = decision
        self.plan = plan
        self.requests: list[PermissionRequest] = []
        self.plans: list[PlanRequest] = []
        self.questions: list[QuestionRequest] = []

    async def decide(self, request: PermissionRequest) -> PermissionDecision:
        self.requests.append(request)
        return self.decision

    async def ask(self, request: QuestionRequest) -> QuestionAnswer:
        self.questions.append(request)
        return QuestionAnswer({"Which?": "A"})

    async def review_plan(self, request: PlanRequest) -> PlanDecision:
        self.plans.append(request)
        return self.plan


class Opened:
    def __init__(self, tmp_path: Path) -> None:
        self.clients: list[FakeSdkClient] = []
        self.provider = ClaudeProvider(self.factory)
        self.sink = RecordingSink()

    def factory(self, options: ClaudeAgentOptions) -> FakeSdkClient:
        client = FakeSdkClient(options)
        self.clients.append(client)
        return client

    async def open(
        self, spec: SessionSpec, handler: ScriptedHandler | None = None
    ) -> tuple[ClaudeRun, FakeSdkClient]:
        run = await self.provider.open(
            spec, handler or ScriptedHandler(PermissionDecision("allow")), self.sink
        )
        return run, self.clients[-1]


def test_provider_name(tmp_path: Path) -> None:
    assert ClaudeProvider().name == "claude"


async def test_open_connects_with_the_full_option_set(tmp_path: Path) -> None:
    """A guarded run (a pixie's, D072): git writes are blocked and git and gh have no
    credentials (D013).
    """
    opened = Opened(tmp_path)
    spec = SessionSpec(
        cwd=tmp_path / "wt",
        permission_mode="acceptEdits",
        model="claude-sonnet-5",
        effort="high",
        resume_id="sdk-0",
        extra_dirs=(tmp_path / "a1", tmp_path / "a2"),
        system_prompt_append="Do not commit.",
        guard_git=True,
    )

    _, client = await opened.open(spec)

    options = client.options
    assert client.connected is True
    assert options.cwd == tmp_path / "wt"
    assert options.model == "claude-sonnet-5"
    assert options.effort == "high"
    assert options.permission_mode == "acceptEdits"
    assert options.resume == "sdk-0"
    assert options.add_dirs == [tmp_path / "a1", tmp_path / "a2"]
    assert options.system_prompt == {
        "type": "preset",
        "preset": "claude_code",
        "append": "Do not commit.",
    }
    assert options.setting_sources == ["user", "project", "local"]
    assert options.include_partial_messages is True
    # As Claude Code shows them (B59): hooks' messages, subagents' text and thinking text.
    assert options.include_hook_events is True
    assert options.forward_subagent_text is True
    assert options.extra_args["thinking-display"] == "summarized"
    # Bypass is never offered to a run that did not start in it (D046).
    assert "allow-dangerously-skip-permissions" not in options.extra_args
    assert options.disallowed_tools == list(GIT_WRITE_RULES)
    assert options.hooks is not None
    git_matcher, question_matcher = options.hooks["PreToolUse"]
    # Every tool, so MCP and other shell tools are checked too (D049).
    assert git_matcher.matcher == "*"
    assert git_matcher.hooks == [block_git_writes]
    assert question_matcher.matcher == "AskUserQuestion"
    assert question_matcher.timeout == QUESTION_TIMEOUT_SECONDS
    # The run's own programs get Nest's gh first (D160).
    assert options.env.pop("PATH") == f"{helpers()}{os.pathsep}{os.environ['PATH']}"
    assert options.env == {
        **NO_PUSH_ENV,
        # As the Claude app runs Claude Code (D047): answer without waiting for slow MCP
        # servers, connect them in batches, and keep old tool results in context.
        "MCP_CONNECTION_NONBLOCKING": "true",
        "MCP_SERVER_CONNECTION_BATCH_SIZE": "8",
        "DISABLE_MICROCOMPACT": "1",
        # Headless runs otherwise leave out the task list tools (B47).
        "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1",
    }


async def test_a_normal_chat_uses_git_and_gh_as_in_the_terminal(tmp_path: Path) -> None:
    """B58: Claude commits when asked, and pushes or opens a pull request when the user
    says so, with the user's own git and gh login: nothing on the chat itself.
    """
    spec = SessionSpec(cwd=tmp_path, permission_mode="default", guard_git=False)

    _, client = await Opened(tmp_path).open(spec)

    options = client.options
    assert options.disallowed_tools == []
    assert options.hooks is not None
    assert all(block_git_writes not in m.hooks for m in options.hooks["PreToolUse"])
    assert options.env == {
        "MCP_CONNECTION_NONBLOCKING": "true",
        "MCP_SERVER_CONNECTION_BATCH_SIZE": "8",
        "DISABLE_MICROCOMPACT": "1",
        "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1",
    }


def test_a_chosen_size_to_compact_at_reaches_claude_codes_own_setting(tmp_path: Path) -> None:
    """B146: Claude Code's variable, which wins over the user's `autoCompactWindow`; with no
    size the run passes none (above), so the user's own setting applies.
    """
    options = build_options(
        SessionSpec(cwd=tmp_path, permission_mode="default", compact_at=400_000),
        ScriptedHandler(PermissionDecision("allow")),
    )

    assert options.env is not None
    assert options.env["CLAUDE_CODE_AUTO_COMPACT_WINDOW"] == "400000"


def test_the_sandbox_switch_turns_on_claude_codes_own_sandbox(tmp_path: Path) -> None:
    """B177.2: Claude Code's own sandbox, auto-allowing what runs in it (since 2.1.325 it
    asks first otherwise, so an unattended run would wait); off passes nothing, so the
    user's own settings decide.
    """
    handler = ScriptedHandler(PermissionDecision("allow"))
    on = build_options(SessionSpec(cwd=tmp_path, permission_mode="default", sandbox=True), handler)
    off = build_options(SessionSpec(cwd=tmp_path, permission_mode="default"), handler)

    assert on.sandbox == {"enabled": True, "autoAllowBashIfSandboxed": True}
    assert off.sandbox is None


def test_a_bare_run_has_no_tools_and_none_of_the_users_setup(tmp_path: Path) -> None:
    """B149: a review guide reads a diff an agent wrote; with no tools, settings, MCP
    servers or plugins, nothing written in it can act, whatever the user's allow rules.
    """
    options = build_options(
        SessionSpec(cwd=tmp_path, permission_mode="default", keep_history=False, bare=True),
        ScriptedHandler(PermissionDecision("allow")),
    )

    assert options.tools == []
    assert options.allowed_tools == []
    assert options.setting_sources == []
    assert options.strict_mcp_config is True
    assert options.mcp_servers == {}
    assert options.max_turns == 1


def test_a_run_on_an_added_account_points_claude_code_at_its_profile(tmp_path: Path) -> None:
    """B98: the account's CLAUDE_CONFIG_DIR wins over the shell's."""
    account = RunAccount("0123456789ab", {"CLAUDE_CONFIG_DIR": str(tmp_path / "profile")})
    options = build_options(
        SessionSpec(cwd=tmp_path, permission_mode="default", account=account),
        ScriptedHandler(PermissionDecision("allow")),
        shell_env={"CLAUDE_CONFIG_DIR": "/elsewhere", "HOME": "/Users/me"},
    )

    assert options.env is not None
    assert options.env["CLAUDE_CONFIG_DIR"] == str(tmp_path / "profile")
    assert options.env["HOME"] == "/Users/me"


def test_a_run_without_history_leaves_no_claude_code_transcript(tmp_path: Path) -> None:
    """B115: the performance check's tiny turns stay out of Claude Code's chat history."""
    handler = ScriptedHandler(PermissionDecision("allow"))
    kept = build_options(SessionSpec(cwd=tmp_path, permission_mode=None), handler)
    once = build_options(
        SessionSpec(cwd=tmp_path, permission_mode=None, keep_history=False), handler
    )

    assert "no-session-persistence" not in kept.extra_args
    assert "no-session-persistence" in once.extra_args


def test_a_runs_folder_ports_reach_claude_code_over_the_shells(tmp_path: Path) -> None:
    """B108: what the agent starts gets the folder's ports too."""
    options = build_options(
        SessionSpec(
            cwd=tmp_path,
            permission_mode="default",
            env={"NEST_PORT": "41020", "NEST_PORT_1": "41021"},
        ),
        ScriptedHandler(PermissionDecision("allow")),
        shell_env={"NEST_PORT": "1", "HOME": "/Users/me"},
    )

    assert options.env is not None
    assert (options.env["NEST_PORT"], options.env["NEST_PORT_1"]) == ("41020", "41021")
    assert options.env["HOME"] == "/Users/me"


def test_a_run_is_guarded_unless_it_says_otherwise(tmp_path: Path) -> None:
    options = build_options(
        SessionSpec(cwd=tmp_path, permission_mode="default"),
        ScriptedHandler(PermissionDecision("allow")),
    )

    assert options.disallowed_tools == list(GIT_WRITE_RULES)
    assert options.env is not None
    assert options.env["GIT_CONFIG_COUNT"] == NO_PUSH_ENV["GIT_CONFIG_COUNT"]


def test_a_guarded_run_keeps_the_users_login(tmp_path: Path) -> None:
    """D160: `gh`, private fetch and pull work in pixie runs; only pushing is blocked."""
    options = build_options(
        SessionSpec(cwd=tmp_path, permission_mode="default"),
        ScriptedHandler(PermissionDecision("allow")),
        shell_env={"GH_TOKEN": "mine", "GITHUB_TOKEN": "mine", "GH_CONFIG_DIR": "/mine"},
    )

    assert options.env is not None
    assert {name: options.env[name] for name in ("GH_TOKEN", "GITHUB_TOKEN", "GH_CONFIG_DIR")} == {
        "GH_TOKEN": "mine",
        "GITHUB_TOKEN": "mine",
        "GH_CONFIG_DIR": "/mine",
    }
    assert "GIT_ASKPASS" not in options.env


def _git_hooks(options: ClaudeAgentOptions) -> list[object]:
    assert options.hooks is not None
    return [
        hook
        for matcher in options.hooks["PreToolUse"]
        if matcher.matcher == "*"
        for hook in matcher.hooks
    ]


def test_a_normal_chat_blocks_only_its_subagents_while_agents_cannot_push(tmp_path: Path) -> None:
    spec = SessionSpec(cwd=tmp_path, permission_mode="default", guard_git=False)

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))

    assert _git_hooks(options) == [block_subagent_git_writes]
    assert options.disallowed_tools == []
    assert options.env is not None
    assert "GIT_CONFIG_COUNT" not in options.env


def test_with_agents_allowed_to_push_a_run_has_no_git_guard(tmp_path: Path) -> None:
    spec = SessionSpec(
        cwd=tmp_path, permission_mode="default", guard_git=False, guard_subagents=False
    )

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))

    assert _git_hooks(options) == []
    assert options.disallowed_tools == []
    assert options.env is not None
    assert "GIT_CONFIG_COUNT" not in options.env


def test_autopilot_keeps_its_worktree_block_when_agents_may_push(tmp_path: Path) -> None:
    spec = SessionSpec(
        cwd=tmp_path,
        permission_mode="default",
        guard_git=False,
        guard_subagents=False,
        guard_worktrees=True,
    )

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))

    assert _git_hooks(options) == [block_worktree_removal]
    assert options.disallowed_tools == list(GIT_WORKTREE_RULES)


async def test_a_stream_message_over_a_megabyte_reaches_the_reader(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PL-14: an image read comes back as one long line; the SDK's 1 MB default ends the run."""
    big = json.dumps({"type": "user", "data": "x" * (3 * 1024 * 1024)})
    line = tmp_path / "line.json"
    line.write_text(big + "\n", encoding="utf-8")
    cli = tmp_path / "claude"
    cli.write_text(f'#!/bin/sh\ncat "{line}"\n', encoding="utf-8")
    cli.chmod(0o755)
    monkeypatch.setenv("CLAUDE_AGENT_SDK_SKIP_VERSION_CHECK", "1")
    spec = SessionSpec(cwd=tmp_path, permission_mode="default")
    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))
    transport = SubprocessCLITransport("", replace(options, cli_path=cli))

    await transport.connect()
    try:
        received = [message async for message in transport.read_messages()]
    finally:
        await transport.close()

    assert options.max_buffer_size == 64 * 1024 * 1024
    assert [len(message["data"]) for message in received] == [3 * 1024 * 1024]


async def test_minimal_spec_uses_the_plain_preset(tmp_path: Path) -> None:
    _, client = await Opened(tmp_path).open(SessionSpec(cwd=tmp_path, permission_mode="default"))

    assert client.options.system_prompt == {"type": "preset", "preset": "claude_code"}
    assert client.options.resume is None
    assert client.options.model is None
    assert client.options.effort is None
    assert client.options.add_dirs == []


async def test_permission_callback_is_bridged_to_the_handler(tmp_path: Path) -> None:
    allow = ScriptedHandler(PermissionDecision("allow"))
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"), allow)
    assert client.options.can_use_tool is not None
    context = ToolPermissionContext(tool_use_id="t1", title="Claude wants to run ls")

    result = await client.options.can_use_tool("Bash", {"command": "ls"}, context)

    assert isinstance(result, PermissionResultAllow)
    assert allow.requests == [
        PermissionRequest(
            "Bash", {"command": "ls"}, "Claude wants to run ls", always_rule="Bash(ls)"
        )
    ]


@pytest.mark.parametrize(
    ("context", "reason"),
    [
        (ToolPermissionContext(decision_reason="A hook asks", blocked_path="/x"), "A hook asks"),
        (ToolPermissionContext(blocked_path="/Users/me/secrets"), "/Users/me/secrets"),
        (ToolPermissionContext(), None),
    ],
)
async def test_permission_requests_carry_the_engines_reason(
    tmp_path: Path, context: ToolPermissionContext, reason: str | None
) -> None:
    """BUG-44: why Claude Code asks, shown under the prompt."""
    allow = ScriptedHandler(PermissionDecision("allow"))
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"), allow)
    assert client.options.can_use_tool is not None

    await client.options.can_use_tool("Read", {"file_path": "/x"}, context)

    assert allow.requests == [
        PermissionRequest("Read", {"file_path": "/x"}, None, reason, "Read(/x)")
    ]


async def test_a_crash_says_what_the_agent_wrote_to_stderr(tmp_path: Path) -> None:
    """BUG-42: instead of the SDK's "Check stderr output for details"."""
    opened = Opened(tmp_path)
    _, client = await opened.open(SessionSpec(tmp_path, "default"))
    assert client.options.stderr is not None
    noise = [f"noise {n:02} " + "." * 30 for n in range(30)]
    for line in ("Debug: starting", "", "  ", *noise):
        client.options.stderr(line)
    client.options.stderr("Error: Invalid API key \u00b7 Please run /login\n")

    client.push(
        ProcessError(
            "Command failed with exit code 1",
            exit_code=1,
            stderr="Check stderr output for details",
        )
    )
    await until(lambda: bool(opened.sink.calls))

    ((name, message),) = opened.sink.calls
    assert name == "stopped"
    assert isinstance(message, str)
    assert message.startswith("Command failed with exit code 1 (exit code: 1)\nError output: ")
    tail = message.split("Error output: ")[1]
    assert tail.endswith(f"{noise[-1]}\nError: Invalid API key \u00b7 Please run /login")
    assert "Check stderr" not in message
    # Whole lines, as many as fit.
    assert tail.startswith("noise ")
    assert 300 - 41 < len(tail) <= 300


async def test_every_stderr_line_is_logged_without_credentials(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """BUG-82: not only a crash's tail; the daemon log shows what Claude Code warned about."""
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"))
    assert client.options.stderr is not None

    with caplog.at_level(logging.DEBUG, ENGINE_STDERR_LOGGER):
        client.options.stderr("[WARN] hook failed\n")
        client.options.stderr("   ")
        client.options.stderr("fetch https://me:ghp_secret@github.com/me/repo.git failed")

    records = [r for r in caplog.records if r.name == ENGINE_STDERR_LOGGER]
    assert [(r.levelno, r.getMessage()) for r in records] == [
        (logging.DEBUG, f"Claude Code in {tmp_path}: [WARN] hook failed"),
        (
            logging.DEBUG,
            f"Claude Code in {tmp_path}: fetch https://github.com/me/repo.git failed",
        ),
    ]


async def test_a_long_stderr_line_is_cut_to_its_end(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    _, client = await opened.open(SessionSpec(tmp_path, "default"))
    assert client.options.stderr is not None
    client.options.stderr("x" * 400)

    client.push(
        ProcessError(
            "Command failed with exit code 1",
            exit_code=1,
            stderr="Check stderr output for details",
        )
    )
    await until(lambda: bool(opened.sink.calls))

    ((_, message),) = opened.sink.calls
    assert message == (
        "Command failed with exit code 1 (exit code: 1)\nError output: ..." + "x" * 297
    )


async def test_questions_are_answered_by_the_hook_and_never_prompt(tmp_path: Path) -> None:
    handler = ScriptedHandler(PermissionDecision("deny"))
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "bypassPermissions"), handler)
    assert client.options.can_use_tool is not None
    assert client.options.hooks is not None
    hook = client.options.hooks["PreToolUse"][1].hooks[0]
    tool_input = {"questions": [{"question": "Which?", "options": [{"label": "A"}]}]}

    await hook(
        {
            "hook_event_name": "PreToolUse",
            "session_id": "sdk-1",
            "transcript_path": "/t",
            "cwd": str(tmp_path),
            "tool_name": "AskUserQuestion",
            "tool_input": tool_input,
            "tool_use_id": "toolu_q",
        },
        "toolu_q",
        {"signal": None},
    )
    result = await client.options.can_use_tool(
        "AskUserQuestion", tool_input, ToolPermissionContext(tool_use_id="toolu_q")
    )

    assert result == PermissionResultAllow(updated_input={**tool_input, "answers": {"Which?": "A"}})
    assert handler.requests == []


async def test_a_subagents_requests_name_it(tmp_path: Path) -> None:
    """B114: an approval raised inside a subagent (a pixie call) names its agent id."""
    handler = ScriptedHandler(PermissionDecision("allow"), PlanDecision(approved=True))
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"), handler)
    assert client.options.can_use_tool is not None
    assert client.options.hooks is not None
    hook = client.options.hooks["PreToolUse"][1].hooks[0]
    inside = ToolPermissionContext(tool_use_id="t1", agent_id="ag-scribe")

    await client.options.can_use_tool("Bash", {"command": "ls"}, inside)
    await client.options.can_use_tool("ExitPlanMode", {"plan": "P"}, inside)
    await client.options.can_use_tool("Bash", {"command": "pwd"}, ToolPermissionContext())
    await hook(
        {
            "hook_event_name": "PreToolUse",
            "session_id": "sdk-1",
            "transcript_path": "/t",
            "cwd": str(tmp_path),
            "tool_name": "AskUserQuestion",
            "tool_input": {"questions": [{"question": "Which?", "options": []}]},
            "tool_use_id": "toolu_q",
            "agent_id": "ag-scribe",
        },
        "toolu_q",
        {"signal": None},
    )

    assert [r.agent_id for r in handler.requests] == ["ag-scribe", None]
    assert [p.agent_id for p in handler.plans] == ["ag-scribe"]
    assert [q.agent_id for q in handler.questions] == ["ag-scribe"]


@pytest.mark.parametrize(
    ("decision", "message"),
    [
        (PermissionDecision("deny", "not now"), "not now"),
        (PermissionDecision("deny"), "The user denied this action."),
    ],
)
async def test_denials_carry_a_message_to_the_agent(
    tmp_path: Path, decision: PermissionDecision, message: str
) -> None:
    _, client = await Opened(tmp_path).open(
        SessionSpec(tmp_path, "default"), ScriptedHandler(decision)
    )
    assert client.options.can_use_tool is not None

    result = await client.options.can_use_tool("Edit", {}, ToolPermissionContext())

    assert result == PermissionResultDeny(message=message)


async def test_send_submits_one_user_message_with_images_and_files(tmp_path: Path) -> None:
    run, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"))
    user_input = UserInput(
        text="Look at these",
        images=(ImageInput("image/png", "aGVsbG8="),),
        files=(
            FileInput(Path("/data/a/notes.pdf"), "application/pdf"),
            FileInput(Path("/data/b/log.txt"), "text/plain"),
            FileInput(Path("/data/c/demo.mov"), "video/quicktime"),
        ),
    )

    await run.send(user_input)
    await run.close()

    assert client.prompts == [
        {
            "type": "user",
            "message": {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {"type": "base64", "media_type": "image/png", "data": "aGVsbG8="},
                    },
                    {
                        "type": "text",
                        "text": "Look at these\n\nAttached files:\n- /data/a/notes.pdf\n"
                        "- /data/b/log.txt\n- /data/c/demo.mov (a video, which you cannot watch)",
                    },
                ],
            },
            "parent_tool_use_id": None,
        }
    ]


async def test_send_with_text_only(tmp_path: Path) -> None:
    run, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"))

    await run.send(UserInput(text="hi"))
    await run.close()

    assert client.prompts[0]["message"]["content"] == [{"type": "text", "text": "hi"}]


async def test_one_reader_reports_every_turn_including_unsolicited_ones(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))
    await run.send(UserInput(text="start a background sleep"))

    client.push(
        SystemMessage(subtype="init", data={"session_id": "sdk-1"}),
        AssistantMessage(content=[TextBlock("started")], model="m"),
        RESULT,
        # Later, with no user message: the background task finished.
        AssistantMessage(content=[TextBlock("the sleep finished")], model="m"),
        RESULT,
    )
    await until(lambda: len(opened.sink.calls) == 8)
    await run.close()

    assert [name for name, _ in opened.sink.calls] == [
        "provider_session_id",
        "connectors",
        "message",
        "provider_session_id",
        "result",
        "message",
        "provider_session_id",
        "result",
    ]
    assert len(client.prompts) == 1


@pytest.mark.parametrize(
    ("ending", "error"),
    [(None, "the agent process ended"), (ProcessError("boom", exit_code=1), "boom")],
)
async def test_an_ended_stream_closes_the_run_and_reports_it(
    tmp_path: Path, ending: Exception | None, error: str
) -> None:
    opened = Opened(tmp_path)
    _, client = await opened.open(SessionSpec(tmp_path, "default"))

    client.push(ending)
    await until(lambda: bool(opened.sink.calls))

    ((name, message),) = opened.sink.calls
    assert name == "stopped"
    assert error in str(message)
    assert client.disconnects == 1


async def test_background_tasks_are_counted(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))

    client.push(
        task_started("t1"),
        task_started("t2"),
        task_started("t2"),
        TaskNotificationMessage(
            subtype="task_notification",
            data={},
            task_id="t1",
            status="completed",
            output_file="/o",
            summary="done",
            uuid="u",
            session_id="sdk-1",
        ),
        TaskUpdatedMessage(
            subtype="task_updated", data={}, task_id="t2", patch={}, status="running"
        ),
        TaskUpdatedMessage(
            subtype="task_updated", data={}, task_id="t9", patch={}, status="killed"
        ),
        TaskUpdatedMessage(
            subtype="task_updated", data={}, task_id="t2", patch={}, status="killed"
        ),
    )

    def counts() -> list[tuple[str, object]]:
        return [call for call in opened.sink.calls if call[0] == "background_tasks"]

    await until(lambda: len(counts()) == 4)
    await run.close()

    assert counts() == [
        ("background_tasks", 1),
        ("background_tasks", 2),
        ("background_tasks", 1),
        ("background_tasks", 0),
    ]


def task_started(
    task_id: str,
    tool_use_id: str | None = None,
    task_type: str | None = None,
    background: bool | None = None,
) -> TaskStartedMessage:
    return TaskStartedMessage(
        subtype="task_started",
        data={} if background is None else {"is_backgrounded": background},
        task_id=task_id,
        description="sleep 40",
        uuid="u",
        session_id="sdk-1",
        tool_use_id=tool_use_id,
        task_type=task_type,
    )


def task_updated(task_id: str, **patch: object) -> TaskUpdatedMessage:
    status = patch.get("status")
    return TaskUpdatedMessage(
        subtype="task_updated",
        data={},
        task_id=task_id,
        patch=dict(patch),
        status=status if isinstance(status, str) else None,  # pyright: ignore[reportArgumentType]
    )


def task_done(task_id: str, status: str, tool_use_id: str | None = None) -> TaskNotificationMessage:
    return TaskNotificationMessage(
        subtype="task_notification",
        data={},
        task_id=task_id,
        status=status,  # pyright: ignore[reportArgumentType]
        output_file="/o",
        summary="done",
        uuid="u",
        session_id="sdk-1",
        tool_use_id=tool_use_id,
    )


def tasks_reported(sink: RecordingSink) -> list[object]:
    return [value for name, value in sink.calls if name == "task"]


async def test_task_lifecycles_are_reported(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))

    client.push(
        task_started("t1", "toolu_1", "local_agent", background=True),
        task_started("t2", "toolu_2", "local_bash", background=False),
        task_started("t3"),
        task_updated("t2", is_backgrounded=True),
        task_updated("t2", status="running", end_time=3),
        task_updated("t3", is_backgrounded=True, status="failed"),
        task_updated("t2", status="killed"),
        task_done("t1", "completed", "toolu_1"),
        task_done("t9", "stopped"),
    )
    await until(lambda: len(tasks_reported(opened.sink)) == 9)
    await run.close()

    assert tasks_reported(opened.sink) == [
        AgentTask(
            task_id="t1",
            phase="started",
            tool_use_id="toolu_1",
            task_type="local_agent",
            description="sleep 40",
            background=True,
        ),
        AgentTask(
            task_id="t2",
            phase="started",
            tool_use_id="toolu_2",
            task_type="local_bash",
            description="sleep 40",
        ),
        AgentTask(task_id="t3", phase="started", description="sleep 40"),
        AgentTask(task_id="t2", phase="backgrounded"),
        AgentTask(task_id="t3", phase="backgrounded"),
        AgentTask(task_id="t3", phase="finished", status="failed"),
        AgentTask(task_id="t2", phase="finished", status="stopped"),
        # A notification carries the report (B46).
        AgentTask(
            task_id="t1",
            phase="finished",
            tool_use_id="toolu_1",
            status="completed",
            summary="done",
        ),
        AgentTask(task_id="t9", phase="finished", status="stopped", summary="done"),
    ]
    finished = tasks_reported(opened.sink)[7]
    assert isinstance(finished, AgentTask)
    assert finished.model_dump(mode="json")["summary"] == "done"
    # Left out of the event when there is none.
    assert "summary" not in AgentTask(task_id="t2", phase="backgrounded").model_dump(mode="json")


async def test_a_subagent_that_ends_while_its_own_tasks_run_is_waiting(tmp_path: Path) -> None:
    """Claude Code reports a background subagent completed each time it stops; while
    tasks it started still run, it resumes when they end and reports again.
    """
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))
    gate = task_started("b1", "toolu_2", "local_bash", background=True)
    gate.data["parent_task_id"] = "a1"

    client.push(
        task_started("a1", "toolu_1", "local_agent", background=True),
        gate,
        task_updated("a1", status="completed"),
        task_done("a1", "completed", "toolu_1"),
        task_done("b1", "completed", "toolu_2"),
        task_started("a1", "toolu_1", "local_agent", background=True),
        task_done("a1", "completed", "toolu_1"),
    )
    await until(lambda: len(tasks_reported(opened.sink)) == 7)
    await run.close()

    ends = [
        (task.task_id, task.waiting)
        for task in tasks_reported(opened.sink)
        if isinstance(task, AgentTask) and task.phase == "finished"
    ]
    assert ends == [("a1", True), ("a1", True), ("b1", False), ("a1", False)]


async def test_one_running_task_can_be_stopped(tmp_path: Path) -> None:
    """B59: a background task or subagent stops without stopping the turn."""
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))
    client.push(
        task_started("t1"),
        task_started("t2"),
        task_done("t2", "completed"),
        task_started("t3", "toolu_3"),
    )
    await until(lambda: len(tasks_reported(opened.sink)) == 4)

    stopped = await run.stop_task("t1")
    # The Agent or Bash call that started it names it too, as the session's rows do.
    by_call = await run.stop_task("toolu_3")
    finished = await run.stop_task("t2")
    unknown = await run.stop_task("t9")
    await run.close()

    assert (stopped, by_call, finished, unknown) == (True, True, False, False)
    assert client.calls == [("stop_task", "t1"), ("stop_task", "t3")]


async def test_tasks_still_running_when_the_run_closes_are_stopped(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))
    client.push(task_started("t1"), task_started("t2"), task_done("t1", "completed"))
    await until(lambda: len(tasks_reported(opened.sink)) == 3)

    await run.close()

    assert tasks_reported(opened.sink)[3:] == [
        AgentTask(task_id="t2", phase="finished", status="stopped")
    ]


async def test_tasks_still_running_when_the_agent_process_ends_are_stopped(
    tmp_path: Path,
) -> None:
    opened = Opened(tmp_path)
    _, client = await opened.open(SessionSpec(tmp_path, "default"))

    client.push(task_started("t1"), None)
    await until(lambda: ("stopped", "the agent process ended") in opened.sink.calls)

    assert [name for name, _ in opened.sink.calls] == [
        "background_tasks",
        "task",
        "task",
        "stopped",
    ]
    assert tasks_reported(opened.sink)[1] == AgentTask(
        task_id="t1", phase="finished", status="stopped"
    )


async def test_controls_are_forwarded_and_close_stops_the_reader(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))

    await run.interrupt()
    await run.set_model("claude-opus-5")
    await run.set_model(None)
    await run.set_permission_mode("plan")
    await run.close()
    client.push(AssistantMessage(content=[TextBlock("too late")], model="m"))
    await asyncio.sleep(0.01)

    assert client.calls == [
        ("interrupt", None),
        ("set_model", "claude-opus-5"),
        ("set_model", None),
        ("set_permission_mode", "plan"),
    ]
    assert client.disconnects == 1
    assert opened.sink.calls == []


async def test_connector_statuses_come_from_the_live_mcp_status(tmp_path: Path) -> None:
    opened = Opened(tmp_path)
    run, client = await opened.open(SessionSpec(tmp_path, "default"))
    client.mcp_status = {
        "mcpServers": [
            {
                "name": "claude.ai Gmail",
                "status": "connected",
                "serverInfo": {"name": "gmail", "version": "1"},
                "tools": [{"name": "search"}],
            },
            {"name": "local-db", "status": "failed", "error": "spawn ENOENT"},
        ]
    }

    statuses = await run.connector_statuses()
    await run.close()

    assert statuses == [
        McpServer("claude.ai Gmail", "connected"),
        McpServer("local-db", "failed", "spawn ENOENT"),
    ]


@pytest.mark.parametrize(
    ("plan", "result"),
    [
        (
            PlanDecision(approved=True, mode="acceptEdits"),
            PermissionResultAllow(
                updated_permissions=[
                    PermissionUpdate(type="setMode", mode="acceptEdits", destination="session")
                ]
            ),
        ),
        (PlanDecision(approved=True), PermissionResultAllow()),
        (
            PlanDecision(approved=False, message="Keep planning: add tests"),
            PermissionResultDeny(message="Keep planning: add tests"),
        ),
        (PlanDecision(approved=False), PermissionResultDeny(message="Keep planning.")),
    ],
)
async def test_plans_go_to_the_handler_as_plans(
    tmp_path: Path, plan: PlanDecision, result: object
) -> None:
    handler = ScriptedHandler(PermissionDecision("deny"), plan)
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "plan"), handler)
    assert client.options.can_use_tool is not None

    decided = await client.options.can_use_tool(
        "ExitPlanMode", {"plan": "# Plan\n1. Do it"}, ToolPermissionContext(tool_use_id="t9")
    )

    assert decided == result
    assert handler.plans == [PlanRequest("# Plan\n1. Do it", "t9")]
    assert handler.requests == []


async def test_a_plan_without_text_is_still_a_plan(tmp_path: Path) -> None:
    handler = ScriptedHandler(PermissionDecision("deny"))
    _, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "plan"), handler)
    assert client.options.can_use_tool is not None

    await client.options.can_use_tool("ExitPlanMode", {"plan": 3}, ToolPermissionContext())

    assert handler.plans == [PlanRequest("", None)]


class StuckSink(RecordingSink):
    """Storing the command list takes a while, as the database writes can."""

    def __init__(self) -> None:
        super().__init__()
        self.inside = asyncio.Event()

    async def commands(self, catalog: CommandCatalog) -> None:
        self.inside.set()
        await asyncio.Event().wait()


class FailingSink(RecordingSink):
    async def commands(self, catalog: CommandCatalog) -> None:
        raise OSError("disk full")


async def test_a_run_whose_opening_is_cancelled_after_connecting_is_disconnected(
    tmp_path: Path,
) -> None:
    """BUG-15: otherwise the CLI process is left running, unowned."""
    opened = Opened(tmp_path)

    def described(options: ClaudeAgentOptions) -> FakeSdkClient:
        client = opened.factory(options)
        client.server_info = {"commands": [{"name": "review"}]}
        return client

    opened.provider = ClaudeProvider(described)
    sink = StuckSink()
    spec = SessionSpec(tmp_path, "default")
    opening = asyncio.create_task(
        opened.provider.open(spec, ScriptedHandler(PermissionDecision("allow")), sink)
    )
    await asyncio.wait_for(sink.inside.wait(), 5)
    opening.cancel()
    await asyncio.gather(opening, return_exceptions=True)

    with pytest.raises(OSError, match="disk full"):
        await opened.provider.open(
            spec, ScriptedHandler(PermissionDecision("allow")), FailingSink()
        )

    assert [(c.connected, c.disconnects) for c in opened.clients] == [(True, 1), (True, 1)]


async def test_open_reports_the_commands_of_the_initialize_response(tmp_path: Path) -> None:
    opened = Opened(tmp_path)

    def described(options: ClaudeAgentOptions) -> FakeSdkClient:
        client = opened.factory(options)
        client.server_info = {"commands": [{"name": "compact", "description": "Compact"}]}
        return client

    opened.provider = ClaudeProvider(described)

    run, _ = await opened.open(SessionSpec(tmp_path, "default"))
    await run.close()

    assert opened.sink.calls == [
        (
            "commands",
            CommandCatalog(commands=[SlashCommand(name="compact", description="Compact")]),
        )
    ]


async def test_open_reports_the_models_and_account_of_the_initialize_response(
    tmp_path: Path,
) -> None:
    opened = Opened(tmp_path)

    def described(options: ClaudeAgentOptions) -> FakeSdkClient:
        client = opened.factory(options)
        client.server_info = {
            "models": [{"value": "haiku", "displayName": "Haiku 4.5", "description": "Fast"}],
            "account": {"subscriptionType": "pro"},
        }
        return client

    opened.provider = ClaudeProvider(described)

    run, _ = await opened.open(SessionSpec(tmp_path, "default"))
    await run.close()

    assert opened.sink.calls == [
        (
            "engine_details",
            EngineDetails(
                models=[ModelOption(value="haiku", display_name="Haiku 4.5", description="Fast")],
                account=AccountInfo(plan="Claude Pro"),
            ),
        )
    ]


async def test_context_usage_comes_from_the_engine(tmp_path: Path) -> None:
    run, client = await Opened(tmp_path).open(SessionSpec(tmp_path, "default"))
    client.context = {"percentage": 6, "totalTokens": 12994, "maxTokens": 200000}

    usage = await run.context_usage()
    client.context = {"categories": []}
    missing = await run.context_usage()
    await run.close()

    assert usage == ContextUsage(percent=6, used=12994, limit=200000)
    assert missing is None


async def test_a_message_that_fails_to_translate_does_not_end_the_run(tmp_path: Path) -> None:
    """B-05: only the CLI's own stream ending is fatal; one bad message is skipped."""
    opened = Opened(tmp_path)
    _, client = await opened.open(SessionSpec(tmp_path, "default"))

    client.push(task_done("t1", "a status the SDK does not know"), task_started("t2"))
    await until(lambda: len(tasks_reported(opened.sink)) >= 2)

    assert tasks_reported(opened.sink) == [
        AgentTask(task_id="t1", phase="finished", status="stopped", summary="done"),
        AgentTask(task_id="t2", phase="started", description="sleep 40"),
    ]
    assert not any(name == "stopped" for name, _ in opened.sink.calls)


async def test_a_sink_failure_is_logged_and_the_run_keeps_reading(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    opened = Opened(tmp_path)
    _, client = await opened.open(SessionSpec(tmp_path, "default"))
    original = opened.sink.message
    failures = iter([RuntimeError("disk full")])

    async def flaky(*args: object, **kwargs: object) -> None:
        error = next(failures, None)
        if error is not None:
            raise error
        await original(*args, **kwargs)  # pyright: ignore[reportArgumentType]

    opened.sink.message = flaky  # pyright: ignore[reportAttributeAccessIssue]
    client.push(
        AssistantMessage(content=[TextBlock("first")], model="m"),
        AssistantMessage(content=[TextBlock("second")], model="m"),
    )
    await until(lambda: any(name == "message" for name, _ in opened.sink.calls))

    assert not any(name == "stopped" for name, _ in opened.sink.calls)
    assert "could not handle a message from the agent (RuntimeError: disk full)" in caplog.text


async def test_tools_and_the_write_root_reach_the_options(tmp_path: Path) -> None:
    async def noop(_args: dict[str, JsonValue]) -> str:
        return ""

    tool = AgentTool("memory_read", "Read memory", {"type": "object"}, noop)
    spec = SessionSpec(
        cwd=tmp_path,
        permission_mode="default",
        tools=(tool,),
        write_root=tmp_path / "w",
        skills=("review",),
    )

    _, client = await Opened(tmp_path).open(spec)
    allowed = await client.options.can_use_tool(  # type: ignore[misc]
        "mcp__pixie__memory_read", {}, ToolPermissionContext()
    )

    assert list(client.options.mcp_servers) == ["pixie"]  # type: ignore[arg-type]
    assert isinstance(allowed, PermissionResultAllow)
    assert client.options.hooks is not None
    assert [m.matcher for m in client.options.hooks["PreToolUse"]] == [
        "*",
        "AskUserQuestion",
        "mcp__pixie__memory_read",
        "Edit|Write|MultiEdit|NotebookEdit",
    ]
    assert client.options.skills == ["review"]
    assert client.options.disallowed_tools == list(GIT_WRITE_RULES)


async def test_no_tools_means_no_tool_server(tmp_path: Path) -> None:
    _, client = await Opened(tmp_path).open(SessionSpec(cwd=tmp_path, permission_mode="default"))

    assert client.options.mcp_servers == {}
    assert client.options.skills is None
    assert client.options.hooks is not None
    assert len(client.options.hooks["PreToolUse"]) == 2


async def test_a_user_server_named_like_the_tool_server_is_not_auto_allowed(tmp_path: Path) -> None:
    handler = ScriptedHandler(PermissionDecision("deny", "no"))
    _, client = await Opened(tmp_path).open(
        SessionSpec(cwd=tmp_path, permission_mode="default"), handler
    )

    result = await client.options.can_use_tool(  # type: ignore[misc]
        "mcp__pixie__x", {}, ToolPermissionContext()
    )

    assert isinstance(result, PermissionResultDeny)
    assert [r.tool_name for r in handler.requests] == ["mcp__pixie__x"]


async def test_subagents_become_agent_definitions(tmp_path: Path) -> None:
    spec = SessionSpec(
        cwd=tmp_path,
        permission_mode="auto",
        subagents={
            "tester": Subagent(
                description="Tester: you test.",
                prompt="You test.",
                model="opus",
                effort="high",
                skills=("review",),
                permission_mode="acceptEdits",
                disallowed_tools=("Bash(rm:*)", "Edit"),
            ),
            "plain": Subagent(description="Plain", prompt="Plain.", permission_mode="default"),
        },
    )

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))

    assert options.agents == {
        "tester": AgentDefinition(
            description="Tester: you test.",
            prompt="You test.",
            model="opus",
            effort="high",
            skills=["review"],
            permissionMode="acceptEdits",
            disallowedTools=["Bash(rm:*)", "Edit"],
        ),
        # Left out: the chat's model and thinking, and every skill and tool.
        "plain": AgentDefinition(description="Plain", prompt="Plain.", permissionMode="default"),
    }


async def test_a_subagent_keeps_its_own_mode_whatever_the_callers(tmp_path: Path) -> None:
    """A called pixie works with the access its settings give it (user, 2026-10-27)."""
    spec = SessionSpec(
        cwd=tmp_path,
        permission_mode="plan",
        subagents={
            "tester": Subagent(description="T", prompt="T.", permission_mode="bypassPermissions")
        },
    )

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))

    assert options.agents is not None
    assert options.agents["tester"].permissionMode == "bypassPermissions"


async def test_subagents_never_get_the_runs_own_tools(tmp_path: Path) -> None:
    async def noop(_args: dict[str, JsonValue]) -> str:
        return ""

    spec = SessionSpec(
        cwd=tmp_path,
        permission_mode="default",
        tools=(
            AgentTool("start_session", "Start", {"type": "object"}, noop),
            AgentTool("memory_write", "Save", {"type": "object"}, noop),
        ),
        subagents={
            "tester": Subagent(
                description="Tester",
                prompt="You test.",
                permission_mode="bypassPermissions",
                disallowed_tools=("Edit",),
            ),
        },
    )

    _, client = await Opened(tmp_path).open(spec)
    options = client.options
    from_subagent = await options.can_use_tool(  # type: ignore[misc]
        "mcp__pixie__start_session", {}, ToolPermissionContext(agent_id="a1")
    )
    assert options.hooks is not None
    (guard,) = options.hooks["PreToolUse"][2].hooks
    hook_data = {"hook_event_name": "PreToolUse", "tool_name": "mcp__pixie__memory_write"}
    no_context = cast(Any, {})
    in_subagent = await guard(cast(Any, {**hook_data, "agent_id": "a1"}), None, no_context)
    in_main = await guard(cast(Any, hook_data), None, no_context)
    other_tool = await guard(
        cast(Any, {**hook_data, "tool_name": "Bash", "agent_id": "a1"}), None, no_context
    )

    assert options.agents is not None
    assert options.agents["tester"].disallowedTools == [
        "Edit",
        "mcp__pixie__memory_write",
        "mcp__pixie__start_session",
    ]
    assert options.hooks["PreToolUse"][2].matcher == (
        "mcp__pixie__memory_write|mcp__pixie__start_session"
    )
    # Denied wherever a subagent calls them, also in modes that never ask.
    assert isinstance(from_subagent, PermissionResultDeny)
    assert cast(Any, in_subagent)["hookSpecificOutput"]["permissionDecision"] == "deny"
    assert in_main == {}
    assert other_tool == {}


async def test_no_subagents_passes_none(tmp_path: Path) -> None:
    spec = SessionSpec(cwd=tmp_path, permission_mode="default")

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))

    assert options.agents is None


async def test_call_rules_guard_the_agent_tools(tmp_path: Path) -> None:
    rules = CallRules(pixies=frozenset({"bugs"}), main=frozenset())
    spec = SessionSpec(cwd=tmp_path, permission_mode="default", call_rules=rules)

    options = build_options(spec, ScriptedHandler(PermissionDecision("allow")))
    assert options.hooks is not None
    matcher = options.hooks["PreToolUse"][-1]
    (guard,) = matcher.hooks
    called = {
        "hook_event_name": "PreToolUse",
        "tool_name": "Agent",
        "tool_input": {"subagent_type": "bugs"},
    }
    output = cast(Any, await guard(cast(Any, called), None, cast(Any, {})))

    assert matcher.matcher == "Agent|Task|mcp__nest__call_pixie"
    assert output["hookSpecificOutput"]["permissionDecision"] == "deny"
    # Without rules no agent call is guarded.
    unguarded = build_options(
        SessionSpec(cwd=tmp_path, permission_mode="default"),
        ScriptedHandler(PermissionDecision("allow")),
    )
    assert unguarded.hooks is not None
    assert [m.matcher for m in unguarded.hooks["PreToolUse"]] == ["*", "AskUserQuestion"]
