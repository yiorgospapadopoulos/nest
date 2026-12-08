"""An ACP engine's plan windows read with its own usage command, which the engine answers
itself without a model turn (B177.0.2: Antigravity's `/usage`).
"""

import asyncio
import re
from collections.abc import Callable, Mapping
from contextlib import suppress
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from pydantic import JsonValue

from nestd.providers.acp import PROBE_TIMEOUT, auth_required, initialize
from nestd.providers.acp_process import AcpLaunch, AcpTransportFactory, spawn_acp
from nestd.providers.acp_rpc import METHOD_NOT_FOUND, AcpRpc, AcpRpcError, JsonObject
from nestd.providers.base import EngineWindow, ScopedWindow, UsageInfo
from nestd.providers.codex_items import items, obj, text

# How long the engine may take to list its commands once the session is open.
COMMANDS_WAIT = timedelta(seconds=5)

type UsageParser = Callable[[str], UsageInfo | None]


@dataclass(frozen=True)
class UsageCommand:
    # The command's name as the engine lists it, sent as "/<name>".
    name: str
    parse: UsageParser


async def ask_command(
    launch: AcpLaunch,
    cwd: Path,
    command: str,
    transport: AcpTransportFactory = spawn_acp,
    time_limit: timedelta = PROBE_TIMEOUT,
) -> str | None:
    """The engine's answer to its slash command `command`, from a session opened in `cwd`
    (a Nest-owned scratch folder); None when it is not signed in or does not list the
    command, which is then never sent: as a plain prompt it would be a model turn.
    """
    listed: set[str] = set()
    commands_known = asyncio.Event()
    reply: list[str] = []

    async def heard(method: str, params: JsonObject) -> None:
        if method != "session/update":
            return
        update = obj(params.get("update"))
        kind = text(update.get("sessionUpdate"))
        if kind == "available_commands_update":
            listed.update(text(obj(e).get("name")) for e in items(update.get("availableCommands")))
            commands_known.set()
        elif kind == "agent_message_chunk":
            content = obj(update.get("content"))
            if content.get("type") == "text":
                reply.append(text(content.get("text")))

    async def refuse(method: str, _params: JsonObject) -> JsonValue:
        raise AcpRpcError(METHOD_NOT_FOUND, f"Nest does not answer {method} here")

    async with asyncio.timeout(time_limit.total_seconds()):
        rpc = AcpRpc(await transport(launch, cwd), heard, refuse)
        try:
            caps = await initialize(rpc)
            try:
                result = await rpc.request("session/new", {"cwd": str(cwd), "mcpServers": []})
            except AcpRpcError as error:
                if auth_required(error):
                    return None
                raise
            session_id = text(result.get("sessionId"))
            with suppress(TimeoutError):
                await asyncio.wait_for(commands_known.wait(), COMMANDS_WAIT.total_seconds())
            if command not in listed:
                return None
            prompt: JsonValue = [{"type": "text", "text": f"/{command}"}]
            await rpc.request("session/prompt", {"sessionId": session_id, "prompt": prompt})
            if caps.close and session_id:
                with suppress(AcpRpcError):
                    await rpc.request("session/close", {"sessionId": session_id})
            return "".join(reply)
        finally:
            await rpc.close()


_SECTION = re.compile(r"^#+\s")
_GROUP = re.compile(r"^- \*\*(?P<name>.+?)\*\*\s*$")
_BUCKET = re.compile(
    r"^\s+- \*\*(?P<name>.+?):\*\*\s+(?P<percent>\d+(?:\.\d+)?)% remaining"
    r"(?:\s+\(resets (?P<resets>[^)]+)\))?"
)
_NUMBERS = ("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")
_HOURS = re.compile(rf"(\d+|{'|'.join(_NUMBERS)})[- ]hours?\b", re.IGNORECASE)
_RESET_FORMATS = ("%b %d, %Y, %H:%M UTC", "%b %d, %Y")


def antigravity_usage(reply: str) -> UsageInfo | None:
    """Antigravity's `/usage` answer: under "### Quota Limits", a line per model group and
    under it a line per limit, as "- **Weekly Limit Remaining:** 91% remaining (resets Oct
    02, 2026, 14:00 UTC)" and "- **Five Hour Limit Remaining:** ...". Each group's limits
    are kept as that group's windows, and the tightest of each length over all groups as
    the account's own, which the usage chip shows. Limits given in units, or switched off,
    are left out. None when it gave no limit with a share (a login without quotas, or
    quotas not read yet).
    """
    groups: dict[tuple[str, int | None], ScopedWindow] = {}
    own: dict[int | None, EngineWindow] = {}
    group: str | None = None
    in_limits = False
    for line in reply.splitlines():
        if _SECTION.match(line):
            in_limits = "quota limits" in line.lower()
            group = None
            continue
        if not in_limits:
            continue
        if found := _GROUP.match(line):
            group = found["name"].strip()
            continue
        bucket = _BUCKET.match(line)
        if bucket is None or group is None:
            continue
        minutes = _minutes(bucket["name"])
        utilization = max(0.0, min(1.0, 1 - float(bucket["percent"]) / 100))
        resets_at = _reset(bucket["resets"])
        kept = groups.get((group, minutes))
        if kept is None or utilization > kept.utilization:
            groups[group, minutes] = ScopedWindow(
                label=group, utilization=utilization, resets_at=resets_at, minutes=minutes
            )
        tightest = own.get(minutes)
        if tightest is None or utilization > tightest.utilization:
            own[minutes] = EngineWindow(
                utilization=utilization, resets_at=resets_at, minutes=minutes
            )
    if not own:
        return None
    return UsageInfo(
        five_hour=None,
        seven_day=None,
        provider="antigravity",
        windows=sorted(own.values(), key=lambda w: (w.minutes is None, w.minutes or 0)),
        scoped=list(groups.values()),
    )


def _minutes(name: str) -> int | None:
    lowered = name.lower()
    if "weekly" in lowered:
        return 7 * 24 * 60
    if "daily" in lowered:
        return 24 * 60
    if hours := _HOURS.search(name):
        count = hours[1].lower()
        return (int(count) if count.isdigit() else _NUMBERS.index(count) + 1) * 60
    return None


def _reset(raw: str | None) -> datetime | None:
    if raw is None:
        return None
    for layout in _RESET_FORMATS:
        with suppress(ValueError):
            return datetime.strptime(raw.strip(), layout).replace(tzinfo=UTC)
    return None


# The engines whose plan windows Nest reads with a command, by engine id.
USAGE_COMMANDS: Mapping[str, UsageCommand] = {
    "antigravity": UsageCommand("usage", antigravity_usage),
}
