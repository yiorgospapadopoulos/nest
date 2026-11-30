"""Filesystem locations for user config and daemon data (D010)."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Self

from nestd.auth.token_socket import SOCKET_NAME
from nestd.platform import Platform, current_platform

CONFIG_DIR_ENV = "NEST_CONFIG_DIR"
DATA_DIR_ENV = "NEST_DATA_DIR"
WEB_DIST_ENV = "NEST_WEB_DIST"
# The names before the rename to Nest (B43), read when the new one is unset or empty.
LEGACY_ENV_PREFIX = "HARNESS_"
# Claude Code's own setting for where it keeps its data, `~/.claude` by default.
CLAUDE_CONFIG_DIR_ENV = "CLAUDE_CONFIG_DIR"
# Codex's own setting for its home, `~/.codex` by default (B91).
CODEX_HOME_ENV = "CODEX_HOME"
DB_NAME = "nest.db"
# Where outside clients ask for their tokens (B151), beside the Mac app's socket.
OUTSIDE_SOCKET_NAME = "outside.sock"
# The PWA build in this checkout: <repo>/web/dist, next to <repo>/daemon/src/nestd.
DEFAULT_WEB_DIST = Path(__file__).resolve().parents[3] / "web" / "dist"
# The same build inside a released wheel, which only `make release` puts there.
PACKAGED_WEB_DIST = Path(__file__).resolve().parent / "web_dist"


def is_packaged(packaged: Path = PACKAGED_WEB_DIST) -> bool:
    """Whether this daemon came from a release, not from a checkout."""
    return packaged.is_dir()


def default_web_dist(packaged: Path = PACKAGED_WEB_DIST) -> Path:
    return packaged if is_packaged(packaged) else DEFAULT_WEB_DIST


def env_value(env: Mapping[str, str], name: str) -> str | None:
    """The variable's value, or that of its old `HARNESS_*` name; None when both are unset
    or empty."""
    legacy = LEGACY_ENV_PREFIX + name.removeprefix("NEST_")
    return env.get(name) or env.get(legacy) or None


@dataclass(frozen=True)
class AppPaths:
    config_dir: Path
    data_dir: Path
    # The built iPhone web app the daemon serves at `/`.
    web_dist: Path = field(default_factory=default_web_dist)
    # Claude Code's data, read only (D028): chats to import and which ones are open.
    # None reads no Claude Code chats, so tests never see the real ones.
    claude_dir: Path | None = None
    # Claude Code's own settings file, read only for the account name (D039). None reads nothing.
    claude_account_file: Path | None = None
    # Codex's home (B91): its config, MCP servers, skills, AGENTS.md and login, used by
    # Codex chats as in the terminal; Nest only drops its worktrees' trust entries from
    # its config. None leaves Codex unconfigured, so tests never touch the real one.
    codex_home: Path | None = None
    # The user's home, where the ACP engines keep the user's own instructions files that a
    # `#` memory can go into (B145). None writes none, so tests never touch the real ones.
    home: Path | None = None
    # Where the daemon hands this Mac's device token to the Mac app (D075). None serves
    # none, so tests never open a socket by accident.
    token_socket: Path | None = None
    # Where the daemon hands outside clients their tokens (B151). None serves none.
    outside_socket: Path | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str], home: Path, platform: Platform | None = None) -> Self:
        """`platform` decides the default folders; None is the one the daemon runs on."""
        system = platform or current_platform()
        config_dir = env_value(env, CONFIG_DIR_ENV) or system.config_dir(home, env)
        data_dir = env_value(env, DATA_DIR_ENV) or system.data_dir(home, env)
        web_dist = env_value(env, WEB_DIST_ENV) or default_web_dist()
        claude_config = env.get(CLAUDE_CONFIG_DIR_ENV)
        claude_dir = claude_config or home / ".claude"
        # Claude Code keeps `.claude.json` in its config folder when one is set, else in home.
        account_file = (
            Path(claude_config) / ".claude.json" if claude_config else home / ".claude.json"
        )
        return cls(
            config_dir=Path(config_dir),
            data_dir=Path(data_dir),
            token_socket=Path(data_dir) / SOCKET_NAME,
            outside_socket=Path(data_dir) / OUTSIDE_SOCKET_NAME,
            web_dist=Path(web_dist),
            claude_dir=Path(claude_dir),
            claude_account_file=account_file,
            codex_home=Path(env.get(CODEX_HOME_ENV) or home / ".codex"),
            home=home,
        )

    @property
    def settings_file(self) -> Path:
        return self.config_dir / "settings.toml"

    @property
    def repos_dir(self) -> Path:
        return self.config_dir / "repos"

    @property
    def templates_dir(self) -> Path:
        return self.config_dir / "templates"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    @property
    def attachments_dir(self) -> Path:
        return self.data_dir / "attachments"

    @property
    def worktrees_dir(self) -> Path:
        return self.data_dir / "worktrees"

    @property
    def launchers_dir(self) -> Path:
        """Launcher scripts that open a session's conversation in a terminal."""
        return self.data_dir / "launchers"

    @property
    def probe_dir(self) -> Path:
        """The empty working directory of the usage probe (D031)."""
        return self.data_dir / "probe"

    @property
    def names_dir(self) -> Path:
        """The empty folder of the small calls that name a chat (B125)."""
        return self.data_dir / "names"

    @property
    def drafts_dir(self) -> Path:
        """The empty folder of the small calls that draft a pixie (B171)."""
        return self.data_dir / "drafts"

    @property
    def guides_dir(self) -> Path:
        """The empty folder of the calls that write review guides (B149)."""
        return self.data_dir / "guides"

    @property
    def ask_dir(self) -> Path:
        """The empty working directory of the Claude calls artifact pages make (B88)."""
        return self.data_dir / "ask"

    @property
    def general_dir(self) -> Path:
        """Where General's chats run (B110); created on first use, not by `ensure`."""
        return self.data_dir / "general"

    @property
    def pixies_dir(self) -> Path:
        """Each pixie's soul, memory, notes and chat folder (D072)."""
        return self.data_dir / "pixies"

    @property
    def artifacts_dir(self) -> Path:
        """Each artifact's versions, never in a repository (B79)."""
        return self.data_dir / "artifacts"

    @property
    def voice_dir(self) -> Path:
        """Voice input's engine and models (B154)."""
        return self.data_dir / "voice"

    @property
    def engines_dir(self) -> Path:
        """The ACP engines Nest installs, one pinned version each (B107); made on install."""
        return self.data_dir / "engines"

    @property
    def daemon_dir(self) -> Path:
        """A released daemon's versions, one venv each, and `current`, the one that runs."""
        return self.data_dir / "daemon"

    @property
    def bin_dir(self) -> Path:
        """The `uv` the install script fetched when the machine had none, and its Python."""
        return self.data_dir / "bin"

    @property
    def service_launcher(self) -> Path:
        """What the macOS service starts, named as macOS should name the service (D207)."""
        return self.data_dir / "service" / "Nest"

    @property
    def reports_dir(self) -> Path:
        """Bug reports, which stay here until the user shares one."""
        return self.data_dir / "reports"

    @property
    def environments_dir(self) -> Path:
        """The prepared engine environments and which one runs (`nestd/updates`)."""
        return self.data_dir / "environments"

    @property
    def db_path(self) -> Path:
        return self.data_dir / DB_NAME

    def ensure(self) -> None:
        for directory in (
            self.repos_dir,
            self.templates_dir,
            self.logs_dir,
            self.attachments_dir,
            self.worktrees_dir,
            self.launchers_dir,
            self.probe_dir,
            self.ask_dir,
            self.pixies_dir,
            self.artifacts_dir,
        ):
            directory.mkdir(parents=True, exist_ok=True)
