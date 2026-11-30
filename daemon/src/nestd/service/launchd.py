"""Install, remove and inspect the daemon's launchd user agent (macOS).

macOS names a background item it cannot tie to a signed app after the file its service
starts, so the service starts a file named Nest, which becomes the daemon's own program
(D207): the notice and Login Items then say Nest and not python.
"""

import plistlib
import shutil
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from types import MappingProxyType
from typing import Any, cast

from nestd.paths import CONFIG_DIR_ENV, DATA_DIR_ENV, AppPaths
from nestd.service.base import CommandRunner, ServiceError, ServiceStatus
from nestd.updates.state import write_atomically

LABEL = "com.nest.daemon"
# The service before the rename to Nest (B43), removed when the new one is installed.
LEGACY_LABEL = "com.harness.daemon"
LAUNCHCTL = "/bin/launchctl"
# `bootout` returns before the old daemon has stopped, and `bootstrap` fails until it has.
BOOTSTRAP_ATTEMPTS = 20
BOOTSTRAP_PAUSE_SECONDS = 0.5
# Replaces itself with the program in its arguments: launchd's process stays the daemon's,
# which the app's helper checks.
LAUNCHER = '#!/bin/sh\nexec "$@"\n'


def render_plist(
    program_args: Sequence[str],
    paths: AppPaths,
    path_env: str,
    extra_env: Mapping[str, str] = MappingProxyType({}),
) -> str:
    log_file = str(paths.logs_dir / "daemon.log")
    plist = {
        "Label": LABEL,
        "ProgramArguments": list(program_args),
        "RunAtLoad": True,
        "KeepAlive": True,
        "StandardOutPath": log_file,
        "StandardErrorPath": log_file,
        "EnvironmentVariables": {
            "PATH": path_env,
            CONFIG_DIR_ENV: str(paths.config_dir),
            DATA_DIR_ENV: str(paths.data_dir),
            **extra_env,
        },
    }
    return plistlib.dumps(plist).decode()


@dataclass(frozen=True)
class LaunchdService:
    paths: AppPaths
    launch_agents_dir: Path
    uid: int
    runner: CommandRunner
    program_args: Sequence[str]
    path_env: str
    pause: Callable[[float], None] = time.sleep
    extra_env: Mapping[str, str] = field(default_factory=dict[str, str])

    @property
    def plist_path(self) -> Path:
        return self.launch_agents_dir / f"{LABEL}.plist"

    @property
    def unit_path(self) -> Path:
        return self.plist_path

    @property
    def _domain(self) -> str:
        return f"gui/{self.uid}"

    @property
    def _target(self) -> str:
        return f"{self._domain}/{LABEL}"

    def install(self) -> None:
        """Write the plist and (re)load it. Reinstalling replaces a running service."""
        self.paths.ensure()
        self.launch_agents_dir.mkdir(parents=True, exist_ok=True)
        # Unload any previous version first; failure just means it was not loaded.
        self.runner([LAUNCHCTL, "bootout", self._target])
        program = [self._write_launcher(), *self.program_args]
        plist = render_plist(program, self.paths, self.path_env, self.extra_env)
        self.plist_path.write_text(plist, encoding="utf-8")
        self._bootstrap()

    def adopt_launcher(self) -> bool:
        """Make a service file from before the launcher start it, keeping the rest as it is;
        whether it changed. For the running daemon: the file is not loaded again, which
        would end the caller, so launchd starts the launcher from the next login; macOS
        names the item from the file at once. Only the service of this data folder: a test
        copy must never change the real one.
        """
        try:
            plist: dict[str, Any] = plistlib.loads(self.plist_path.read_bytes())
            mode = self.plist_path.stat().st_mode & 0o777
        except (OSError, ValueError):
            return False
        program: object = plist.get("ProgramArguments")
        environment: object = plist.get("EnvironmentVariables")
        launcher = str(self.paths.service_launcher)
        if (
            not isinstance(program, list)
            or not isinstance(environment, dict)
            or cast("dict[str, object]", environment).get(DATA_DIR_ENV) != str(self.paths.data_dir)
            or cast("list[object]", program)[:1] == [launcher]
        ):
            return False
        plist["ProgramArguments"] = [self._write_launcher(), *cast("list[object]", program)]
        write_atomically(self.plist_path, plistlib.dumps(plist).decode())
        # The atomic write makes a private file.
        self.plist_path.chmod(mode)
        return True

    def _write_launcher(self) -> str:
        launcher = self.paths.service_launcher
        launcher.parent.mkdir(parents=True, exist_ok=True)
        launcher.write_text(LAUNCHER, encoding="utf-8")
        launcher.chmod(0o755)
        return str(launcher)

    def _bootstrap(self) -> None:
        command = [LAUNCHCTL, "bootstrap", self._domain, str(self.plist_path)]
        result = self.runner(command)
        for _ in range(BOOTSTRAP_ATTEMPTS - 1):
            if result.returncode == 0:
                return
            self.pause(BOOTSTRAP_PAUSE_SECONDS)
            result = self.runner(command)
        if result.returncode == 0:
            return
        msg = f"launchctl bootstrap failed: {result.stderr.strip()}"
        raise ServiceError(msg)

    def remove_legacy(self) -> bool:
        """Stop the service from before the rename and remove its plist; whether one was
        there. A failed bootout just means it was not loaded."""
        self.runner([LAUNCHCTL, "bootout", f"{self._domain}/{LEGACY_LABEL}"])
        legacy = self.launch_agents_dir / f"{LEGACY_LABEL}.plist"
        if not legacy.exists():
            return False
        legacy.unlink()
        return True

    def stop(self) -> None:
        self.runner([LAUNCHCTL, "bootout", self._target])

    def uninstall(self) -> None:
        self.stop()
        self.plist_path.unlink(missing_ok=True)
        shutil.rmtree(self.paths.service_launcher.parent, ignore_errors=True)

    def status(self) -> ServiceStatus:
        result = self.runner([LAUNCHCTL, "print", self._target])
        return ServiceStatus(
            installed=self.plist_path.exists(),
            loaded=result.returncode == 0,
            detail=result.stdout if result.returncode == 0 else result.stderr,
        )
