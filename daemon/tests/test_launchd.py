import plistlib
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pytest

from nestd.paths import AppPaths
from nestd.platform import LINUX, MACOS
from nestd.service.base import CommandResult, ServiceError, run_command
from nestd.service.launchd import LABEL, LEGACY_LABEL, LaunchdService, render_plist


class FakeRunner:
    def __init__(self, results: dict[str, CommandResult] | None = None) -> None:
        self.calls: list[list[str]] = []
        self._results = results or {}

    def __call__(self, args: Sequence[str]) -> CommandResult:
        self.calls.append(list(args))
        return self._results.get(args[1], CommandResult(0, "", ""))


@pytest.fixture
def paths(tmp_path: Path) -> AppPaths:
    return AppPaths(config_dir=tmp_path / "config", data_dir=tmp_path / "data")


def make_service(paths: AppPaths, tmp_path: Path, runner: FakeRunner) -> LaunchdService:
    return LaunchdService(
        paths=paths,
        launch_agents_dir=tmp_path / "LaunchAgents",
        uid=501,
        runner=runner,
        program_args=["/venv/bin/python", "-m", "nestd", "serve"],
        path_env="/custom/bin:/usr/bin",
        pause=lambda _: None,
    )


def test_path_env_resolves_user_and_homebrew_tools() -> None:
    entries = MACOS.service_path(Path("/Users/me")).split(":")
    linux = LINUX.service_path(Path("/home/me")).split(":")

    assert entries[:2] == ["/Users/me/.local/bin", "/opt/homebrew/bin"]
    assert {"/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"} <= set(entries)
    assert linux[0] == "/home/me/.local/bin"
    assert "/opt/homebrew/bin" not in linux
    assert {"/usr/local/bin", "/usr/bin", "/bin"} <= set(linux)


def test_render_plist(paths: AppPaths) -> None:
    plist: dict[str, Any] = plistlib.loads(
        render_plist(["/venv/bin/python", "-m", "nestd", "serve"], paths, "/a:/b").encode()
    )

    assert plist == {
        "Label": LABEL,
        "ProgramArguments": ["/venv/bin/python", "-m", "nestd", "serve"],
        "RunAtLoad": True,
        "KeepAlive": True,
        "StandardOutPath": str(paths.logs_dir / "daemon.log"),
        "StandardErrorPath": str(paths.logs_dir / "daemon.log"),
        "EnvironmentVariables": {
            "PATH": "/a:/b",
            "NEST_CONFIG_DIR": str(paths.config_dir),
            "NEST_DATA_DIR": str(paths.data_dir),
        },
    }
    assert LABEL == "com.nest.daemon"


def test_install_writes_plist_and_bootstraps(paths: AppPaths, tmp_path: Path) -> None:
    runner = FakeRunner({"bootout": CommandResult(3, "", "No such process")})
    service = make_service(paths, tmp_path, runner)

    service.install()

    assert service.plist_path == tmp_path / "LaunchAgents" / f"{LABEL}.plist"
    written = plistlib.loads(service.plist_path.read_bytes())
    assert written["EnvironmentVariables"]["PATH"] == "/custom/bin:/usr/bin"
    assert paths.logs_dir.is_dir()
    assert runner.calls == [
        ["/bin/launchctl", "bootout", f"gui/501/{LABEL}"],
        ["/bin/launchctl", "bootstrap", "gui/501", str(service.plist_path)],
    ]


def test_the_service_starts_a_program_named_nest_that_becomes_the_daemon(
    paths: AppPaths, tmp_path: Path
) -> None:
    """macOS names the background item after this file: "python" before it (B169)."""
    service = make_service(paths, tmp_path, FakeRunner())

    service.install()

    program = plistlib.loads(service.plist_path.read_bytes())["ProgramArguments"]
    assert Path(program[0]).name == "Nest"
    assert program[1:] == ["/venv/bin/python", "-m", "nestd", "serve"]
    # The launcher hands over to what follows it, in the same process.
    said = run_command([program[0], "/bin/sh", "-c", 'echo "$PPID"'])
    direct = run_command(["/bin/sh", "-c", 'echo "$PPID"'])
    assert said.stdout == direct.stdout

    service.uninstall()

    assert not Path(program[0]).exists()


def _service_file_from_before(service: LaunchdService, paths: AppPaths) -> None:
    service.launch_agents_dir.mkdir(parents=True)
    plist = render_plist(["/venv/bin/python", "-m", "nestd", "serve"], paths, "/a:/b")
    service.plist_path.write_text(plist, encoding="utf-8")


def test_a_service_file_from_before_is_made_to_start_the_launcher_without_a_reload(
    paths: AppPaths, tmp_path: Path
) -> None:
    runner = FakeRunner()
    service = make_service(paths, tmp_path, runner)
    _service_file_from_before(service, paths)
    service.plist_path.chmod(0o644)
    before = plistlib.loads(service.plist_path.read_bytes())

    assert service.adopt_launcher()

    after = plistlib.loads(service.plist_path.read_bytes())
    launcher = paths.service_launcher
    assert after == {**before, "ProgramArguments": [str(launcher), *before["ProgramArguments"]]}
    assert launcher.stat().st_mode & 0o111
    assert service.plist_path.stat().st_mode & 0o777 == 0o644
    # A reload would end the daemon that does this.
    assert runner.calls == []
    assert not service.adopt_launcher()
    assert plistlib.loads(service.plist_path.read_bytes()) == after


def test_the_service_of_another_data_folder_is_left_alone(tmp_path: Path) -> None:
    """A test copy shares the user's LaunchAgents folder with the real service."""
    real = AppPaths(config_dir=tmp_path / "config", data_dir=tmp_path / "data")
    copy = AppPaths(config_dir=tmp_path / "copy-config", data_dir=tmp_path / "copy-data")
    _service_file_from_before(make_service(real, tmp_path, FakeRunner()), real)
    service = make_service(copy, tmp_path, FakeRunner())
    before = service.plist_path.read_bytes()

    assert not service.adopt_launcher()

    assert service.plist_path.read_bytes() == before
    assert not copy.service_launcher.exists()


def test_install_reports_bootstrap_failure(paths: AppPaths, tmp_path: Path) -> None:
    runner = FakeRunner({"bootstrap": CommandResult(5, "", "Input/output error")})
    service = make_service(paths, tmp_path, runner)

    with pytest.raises(ServiceError, match="launchctl bootstrap failed: Input/output error"):
        service.install()


def test_install_waits_for_the_old_daemon_to_stop(paths: AppPaths, tmp_path: Path) -> None:
    """Regression: `bootout` returns first, so a repair over a running service failed."""

    class StoppingRunner(FakeRunner):
        def __call__(self, args: Sequence[str]) -> CommandResult:
            result = super().__call__(args)
            bootstraps = sum(call[1] == "bootstrap" for call in self.calls)
            if args[1] == "bootstrap" and bootstraps < 3:
                return CommandResult(5, "", "Bootstrap failed: 5: Input/output error")
            return result

    runner = StoppingRunner()

    make_service(paths, tmp_path, runner).install()

    assert sum(call[1] == "bootstrap" for call in runner.calls) == 3


def test_uninstall_boots_out_and_removes_plist(paths: AppPaths, tmp_path: Path) -> None:
    runner = FakeRunner()
    service = make_service(paths, tmp_path, runner)
    service.install()
    runner.calls.clear()

    service.uninstall()
    service.uninstall()

    assert not service.plist_path.exists()
    assert runner.calls == [["/bin/launchctl", "bootout", f"gui/501/{LABEL}"]] * 2


def test_remove_legacy_boots_out_the_harness_service_then_removes_its_plist(
    paths: AppPaths, tmp_path: Path
) -> None:
    """B43: the service from before the rename to Nest goes before the new one starts."""
    runner = FakeRunner()
    service = make_service(paths, tmp_path, runner)
    legacy = tmp_path / "LaunchAgents" / "com.harness.daemon.plist"
    legacy.parent.mkdir()
    legacy.write_text("<plist/>", encoding="utf-8")

    assert service.remove_legacy() is True

    assert LEGACY_LABEL == "com.harness.daemon"
    assert runner.calls == [["/bin/launchctl", "bootout", "gui/501/com.harness.daemon"]]
    assert not legacy.exists()
    assert service.remove_legacy() is False
    assert not service.plist_path.exists()


def test_status_reports_installed_and_running(paths: AppPaths, tmp_path: Path) -> None:
    runner = FakeRunner({"print": CommandResult(0, "state = running\n", "")})
    service = make_service(paths, tmp_path, runner)
    service.install()

    status = service.status()

    assert status.installed is True
    assert status.loaded is True
    assert status.detail == "state = running\n"
    assert runner.calls[-1] == ["/bin/launchctl", "print", f"gui/501/{LABEL}"]


def test_status_when_not_installed(paths: AppPaths, tmp_path: Path) -> None:
    runner = FakeRunner({"print": CommandResult(113, "", "Could not find service")})

    status = make_service(paths, tmp_path, runner).status()

    assert status.installed is False
    assert status.loaded is False
    assert status.detail == "Could not find service"


def test_run_command_captures_output_and_exit_code() -> None:
    code = "import sys; print('out'); print('err', file=sys.stderr); sys.exit(3)"

    result = run_command([sys.executable, "-c", code])

    assert result == CommandResult(3, "out\n", "err\n")
