"""The list of checks, in the setup guide's order, then what only `nest doctor` adds."""

import platform as python_platform
import re
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from importlib import metadata
from pathlib import Path

from nestd import __version__
from nestd.claude_code.cli import ClaudeLocations
from nestd.doctor.machine import Machine, json_object, system_line, within_limit
from nestd.doctor.models import Check, Fix, Importance
from nestd.release import install_line

_CODEX_PACKAGE = "openai-codex-cli-bin"
_LOW_DISK_BYTES = 2 * 1024**3
_MAC_TAILSCALE = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
_LINUX_PACKAGE_LINES = (
    ("apt-get", "sudo apt install {}"),
    ("dnf", "sudo dnf install {}"),
    ("pacman", "sudo pacman -S {}"),
    ("zypper", "sudo zypper install {}"),
)
_THE_APP_ANSWERS = "Checked in the app."
_GH_DOWNLOAD = "https://cli.github.com"
_GH_LINUX = "https://github.com/cli/cli/blob/trunk/docs/install_linux.md"


def _package_line(machine: Machine, package: str) -> str:
    for manager, line in _LINUX_PACKAGE_LINES:
        if machine.which(manager):
            return line.format(package)
    return f"Install {package} with your distribution's package manager"


def _is_mac(machine: Machine) -> bool:
    return machine.platform.name == "macos"


def check_engine(machine: Machine) -> Check:
    """At least one: Claude Code or Codex signed in, or local models. Each user's own login."""
    found: list[str] = []
    env = machine.search_env
    locations = ClaudeLocations.default(machine.home, env, machine.platform)
    program = locations.standalone() or locations.bundled
    status = json_object(machine.command(str(program), "auth", "status", "--json").stdout)
    if status is not None and status.get("loggedIn") is True:
        found.append("Claude Code")
    codex_home = machine.paths.codex_home
    if codex_home is not None and (codex_home / "auth.json").is_file():
        found.append("Codex")
    if machine.database("SELECT 1 FROM local_models LIMIT 1") or machine.database(
        "SELECT 1 FROM local_settings WHERE key = 'local_only' AND value IN ('1', 'true')"
    ):
        found.append("Local models")
    # An engine from More engines, signed in or with its key, as Nest last saw it.
    if machine.database(
        "SELECT 1 FROM engine_accounts WHERE provider NOT IN ('claude', 'codex')"
        " AND signed_in = 1 LIMIT 1"
    ):
        found.append("Another engine")
    if found:
        return Check(id="engine", title="Engine", state="ok", detail=", ".join(found))
    return Check(
        id="engine",
        title="Engine",
        state="missing",
        message="Nest needs one engine: Claude Code, Codex, another engine or local models.",
    )


def check_git(machine: Machine) -> Check:
    title = "git"
    program = machine.which("git")
    # Apple's stub at /usr/bin/git opens an install dialog when run, so it is only looked at.
    stub = (
        _is_mac(machine)
        and program == "/usr/bin/git"
        and machine.command("xcode-select", "-p").returncode != 0
    )
    version = None if program is None or stub else machine.command(program, "--version")
    if version is not None and version.returncode == 0:
        return Check(id="git", title=title, state="ok", detail=version.stdout.split()[-1])
    command = "xcode-select --install" if _is_mac(machine) else _package_line(machine, "git")
    return Check(
        id="git",
        title=title,
        state="missing",
        message="Agents need git to work on your projects.",
        fix=Fix(kind="command", value=command),
    )


def check_github(machine: Machine) -> Check:
    title = "GitHub"
    program = machine.which("gh")
    if program is None:
        return Check(
            id="github",
            title=title,
            state="missing",
            message="Pull requests need GitHub's gh command.",
            fix=_gh_install(machine),
        )
    if machine.command(program, "auth", "status").returncode == 0:
        return Check(id="github", title=title, state="ok", detail="Signed in")
    return Check(
        id="github",
        title=title,
        state="missing",
        message="gh is installed but not signed in. Pull requests need it.",
        fix=Fix(kind="command", value="gh auth login"),
    )


def _gh_install(machine: Machine) -> Fix:
    """GitHub's own download page on a Mac, as the user chose (2026-11-07: "just show the
    download button"). On Linux, the distribution's own package."""
    if _is_mac(machine):
        return Fix(kind="link", value=_GH_DOWNLOAD)
    if any(machine.which(manager) for manager, _ in _LINUX_PACKAGE_LINES):
        return Fix(kind="command", value=_package_line(machine, "gh"))
    return Fix(kind="link", value=_GH_LINUX)


def check_service(machine: Machine) -> Check:
    title = "Background service"
    status = machine.service.status()
    if status.installed and status.loaded and machine.healthy(machine.port):
        return Check(id="service", title=title, state="ok", detail="Starts by itself at login")
    if machine.packaged:
        command = install_line(machine.env, machine.paths.data_dir)
    else:
        command = "cd daemon && uv run nestd service install"
    what = "isn't answering" if status.loaded else "isn't running"
    return Check(
        id="service",
        title=title,
        state="missing",
        message=f"The background service {what}. This line repairs it and keeps your chats.",
        fix=Fix(kind="command", value=command),
    )


def _tailscale_program(machine: Machine) -> str | None:
    found = machine.which("tailscale")
    if found:
        return found
    return _MAC_TAILSCALE if _is_mac(machine) and Path(_MAC_TAILSCALE).is_file() else None


def _is_shared(serve_status: str, port: int) -> bool:
    return f"127.0.0.1:{port}" in serve_status or f"localhost:{port}" in serve_status


def check_tailscale(machine: Machine) -> Check:
    """Tailscale running, Nest shared on the tailnet, and a device that isn't this computer."""
    title = "Tailscale and iPhone"
    program = _tailscale_program(machine)
    if program is None:
        return Check(
            id="tailscale",
            title=title,
            state="missing",
            message="Your iPhone reaches Nest through Tailscale.",
            fix=Fix(kind="link", value="https://tailscale.com/download"),
            stage="install",
        )
    status = json_object(machine.command(program, "status", "--json").stdout)
    if status is None or status.get("BackendState") != "Running":
        return Check(
            id="tailscale",
            title=title,
            state="missing",
            message="Tailscale is installed but not connected. Open it and sign in.",
            stage="connect",
        )
    own = status.get("Self")
    name = own.get("DNSName") if isinstance(own, dict) else None
    host = name.rstrip(".") if isinstance(name, str) and name else None
    if not _is_shared(machine.command(program, "serve", "status", "--json").stdout, machine.port):
        return Check(
            id="tailscale",
            title=title,
            state="missing",
            message="Tailscale is running. Share Nest with your own devices.",
            detail=host,
            stage="share",
        )
    paired = machine.database(
        "SELECT 1 FROM devices WHERE is_local = 0 AND revoked_at IS NULL LIMIT 1"
    )
    if paired:
        return Check(id="tailscale", title=title, state="ok", detail=host, stage="done")
    return Check(
        id="tailscale",
        title=title,
        state="missing",
        message="Nest is shared. Pair your iPhone.",
        detail=host,
        stage="pair",
    )


_SERVE_LIMIT = 20.0
_REASON_LIMIT = 400
_TAILSCALE_LINK = re.compile(r"https://login\.tailscale\.com/\S+")


_LOCAL_PROXY = re.compile(r"https?://(?:127\.0\.0\.1|localhost):(\d+)")


def _root_port(serve_status: str) -> int | None:
    """The local port the address's root (port 443, path /) is shared from, if any."""
    status = json_object(serve_status)
    web = status.get("Web") if status is not None else None
    if not isinstance(web, dict):
        return None
    for address, site in web.items():
        if not address.endswith(":443") or not isinstance(site, dict):
            continue
        handlers = site.get("Handlers")
        root = handlers.get("/") if isinstance(handlers, dict) else None
        proxy = root.get("Proxy") if isinstance(root, dict) else None
        found = _LOCAL_PROXY.match(proxy) if isinstance(proxy, str) else None
        if found is not None:
            return int(found.group(1))
    return None


def share_on_tailnet(machine: Machine) -> Check:
    """`tailscale serve` for the user, so the guide needs no Terminal. The first time on a
    tailnet Tailscale asks to turn HTTPS on: its link comes back to open. Any other failure
    comes back in Tailscale's own words (B170).
    """
    program = _tailscale_program(machine)
    if program is None:
        return check_tailscale(machine)
    # `tailscale serve --bg` takes the address's root over from whatever it shares now,
    # which may be another app, or the user's own Nest when this is a test copy.
    taken = _root_port(machine.command(program, "serve", "status", "--json").stdout)
    if taken is not None and taken != machine.port:
        return check_tailscale(machine).model_copy(
            update={
                "message": f"Tailscale already shares another app at this address (port {taken}), "
                "so Nest leaves it as it is.",
                "fix": None,
            }
        )
    done = machine.command(program, "serve", "--bg", str(machine.port), limit=_SERVE_LIMIT)
    check = check_tailscale(machine)
    if check.stage != "share":
        return check
    link = _TAILSCALE_LINK.search(done.stdout + done.stderr)
    if link is None:
        said = " ".join((done.stderr.strip() or done.stdout.strip()).split())
        reason = said[:_REASON_LIMIT] or f"it gave no reason (exit code {done.returncode})"
        return check.model_copy(update={"message": f"Tailscale could not share Nest: {reason}"})
    return check.model_copy(
        update={
            "message": "Turn on HTTPS for your tailnet at this link, then share again.",
            "fix": Fix(kind="link", value=link.group(0)),
        }
    )


def check_notifications(machine: Machine) -> Check:
    """Only the app can ask: the system's answer on a Mac, a test notification on Linux."""
    return Check(
        id="notifications",
        title="Notifications",
        state="not_applicable",
        message=_THE_APP_ANSWERS,
    )


def check_ntfy(machine: Machine) -> Check:
    settings = machine.settings()
    ntfy = None if settings is None else settings.notifications.ntfy
    if ntfy is not None and ntfy.enabled and ntfy.topic:
        return Check(id="ntfy", title="ntfy", state="ok", detail=ntfy.server)
    return Check(id="ntfy", title="ntfy", state="not_applicable", detail="Optional")


def check_dictation(machine: Machine) -> Check:
    if not _is_mac(machine):
        return Check(id="dictation", title="Dictation", state="not_applicable")
    return Check(
        id="dictation", title="Dictation", state="not_applicable", message=_THE_APP_ANSWERS
    )


def check_secret_service(machine: Machine) -> Check:
    title = "Secret Service"
    if _is_mac(machine):
        return Check(id="secret_service", title=title, state="not_applicable")
    failure = within_limit(machine.read_secret)
    if failure is None:
        return Check(id="secret_service", title=title, state="ok")
    return Check(
        id="secret_service",
        title=title,
        state="missing",
        message=machine.platform.secret_store_help,
    )


def check_first_chat(machine: Machine) -> Check:
    if machine.database("SELECT 1 FROM sessions LIMIT 1"):
        return Check(id="first_chat", title="First chat", state="ok")
    return Check(
        id="first_chat",
        title="First chat",
        state="missing",
        message="No chat yet. Send one message in the app to check it all works.",
    )


def check_engine_installs(machine: Machine) -> Check:
    """The engines Nest runs: Claude Code from the user or the Agent SDK, Codex from a package."""
    locations = ClaudeLocations.default(machine.home, machine.search_env, machine.platform)
    claude = locations.standalone() or locations.bundled
    try:
        codex = metadata.version(_CODEX_PACKAGE)
    except metadata.PackageNotFoundError:
        codex = None
    if claude.is_file() and codex is not None:
        detail = f"Claude Code {locations.bundled_version}, Codex {codex}"
        return Check(id="engine_installs", title="Engine installs", state="ok", detail=detail)
    return Check(
        id="engine_installs",
        title="Engine installs",
        state="missing",
        message="An engine's files are missing. Installing Nest again brings them back.",
        fix=Fix(kind="command", value=install_line(machine.env, machine.paths.data_dir)),
    )


def check_port(machine: Machine) -> Check:
    title = "Port"
    if machine.healthy(machine.port):
        return Check(id="port", title=title, state="ok", detail=str(machine.port))
    return Check(
        id="port",
        title=title,
        state="warning",
        message=f"Nothing answers as Nest on port {machine.port}. Check the service's log.",
        detail=str(machine.paths.logs_dir / "daemon.log"),
    )


def check_disk(machine: Machine) -> Check:
    title = "Disk space"
    folder = machine.paths.data_dir if machine.paths.data_dir.exists() else machine.home
    free = machine.disk_free(folder)
    detail = f"{free / 1024**3:.1f} GB free"
    if free >= _LOW_DISK_BYTES:
        return Check(id="disk", title=title, state="ok", detail=detail)
    return Check(
        id="disk",
        title=title,
        state="warning",
        message="Agents and updates need more room than this.",
        detail=detail,
    )


def check_versions(machine: Machine) -> Check:
    python = python_platform.python_version()
    return Check(
        id="versions",
        title="Versions",
        state="ok",
        detail=f"Nest {__version__}, Python {python}, {system_line()}",
    )


def check_permissions(machine: Machine) -> Check:
    if not _is_mac(machine):
        return Check(id="permissions", title="Mac permissions", state="not_applicable")
    return Check(
        id="permissions",
        title="Mac permissions",
        state="not_applicable",
        message=_THE_APP_ANSWERS,
    )


type CheckFunction = Callable[[Machine], Check]

_IMPORTANCE: dict[str, Importance] = {
    "engine": "required",
    "service": "required",
    "secret_service": "required",
    "engine_installs": "required",
    "ntfy": "optional",
}
# Checks for one platform only, left out elsewhere.
_ONLY_ON = {"secret_service": "linux", "dictation": "macos", "permissions": "macos"}

CHECKS: tuple[CheckFunction, ...] = (
    check_engine,
    check_git,
    check_github,
    check_service,
    check_tailscale,
    check_notifications,
    check_ntfy,
    check_dictation,
    check_secret_service,
    check_first_chat,
    check_engine_installs,
    check_port,
    check_disk,
    check_versions,
    check_permissions,
)


def run_checks(machine: Machine) -> list[Check]:
    """Every check, side by side so one slow command does not hold up the list."""

    def run(check: CheckFunction) -> Check:
        found = check(machine)
        return found.model_copy(update={"importance": _IMPORTANCE.get(found.id, "recommended")})

    with ThreadPoolExecutor(max_workers=len(CHECKS), thread_name_prefix="nest-check") as pool:
        checks = list(pool.map(run, CHECKS))
    return [c for c in checks if _ONLY_ON.get(c.id, machine.platform.name) == machine.platform.name]


def by_rank(checks: list[Check]) -> list[Check]:
    """Check Nest's and `nest doctor`'s order; the guide keeps its own."""
    return sorted(checks, key=lambda check: check.rank)
