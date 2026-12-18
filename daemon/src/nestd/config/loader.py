"""Read and write the TOML files in the user config directory.

A file that was read is parsed again only once it changed on disk (B177.8.14): the project
list is asked for on every screen, and every turn looks its project up.
"""

import tomllib
from pathlib import Path
from typing import Any

import tomli_w
from pydantic import BaseModel, ValidationError

from nestd.config.errors import ConfigError
from nestd.config.models import (
    AgentChoices,
    AgentDefaults,
    ArtifactSettings,
    ComputerUseSettings,
    ConfigurationSettings,
    EditorSettings,
    LimitSettings,
    NotificationSettings,
    PixieDefaults,
    ProjectSettings,
    RepoConfig,
    Settings,
    StorageSettings,
    StuckSettings,
    TaskTemplate,
    UsageSettings,
    VoiceSettings,
    WorktreeDefaults,
)
from nestd.paths import AppPaths

# What tells two versions of a file apart without reading it. The inode too, as every save
# puts a new file in place, maybe of the same size within one tick of a coarse clock.
type _Version = tuple[int, int, int]
# The version each file had when it was last read, and what it held.
_parsed: dict[Path, tuple[_Version, BaseModel]] = {}

_NOT_NEW = object()
# The keys added to settings.toml since 0.1.2, by section, and their defaults: 0.1.3 and
# 0.1.4 (B179).
_NEW_SINCE_0_1_2: dict[str, dict[str, object]] = {
    "agents": {
        "sandbox": AgentDefaults().sandbox,
        "suggest_replies": AgentDefaults().suggest_replies,
    },
    "limits": {
        "keep_awake": LimitSettings().keep_awake,
        "max_spawned_chats": LimitSettings().max_spawned_chats,
    },
}


def load_settings(paths: AppPaths) -> Settings:
    file = paths.settings_file
    if not file.exists():
        settings = Settings()
        _write_toml(file, _dump(settings))
        return settings
    # A copy: the daemon changes sections of its own settings.
    return _parse(file, Settings).model_copy(deep=True)


def load_project_order(paths: AppPaths) -> list[str]:
    """The saved project order; unlike `load_settings`, a missing file is not created."""
    file = paths.settings_file
    if not file.exists():
        return []
    return list(_parse(file, Settings).projects.order)


def load_repos(paths: AppPaths) -> list[RepoConfig]:
    return _load_named(paths.repos_dir, RepoConfig, "repo")


def load_templates(paths: AppPaths) -> list[TaskTemplate]:
    return _load_named(paths.templates_dir, TaskTemplate, "template")


def save_repo(paths: AppPaths, repo: RepoConfig) -> None:
    data = _dump(repo)
    if repo.git:
        del data["git"]  # only plain folders write `git = false` (D041)
    if not data["triggers"]:
        del data["triggers"]
    _write_toml(paths.repos_dir / f"{repo.name}.toml", data)


def delete_repo(paths: AppPaths, name: str) -> None:
    file = paths.repos_dir / f"{name}.toml"
    file.unlink(missing_ok=True)
    _parsed.pop(file, None)


def save_notifications(
    paths: AppPaths, notifications: NotificationSettings
) -> NotificationSettings:
    """Replace the `[notifications]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "notifications", _dump(notifications)).notifications


def save_usage(paths: AppPaths, usage: UsageSettings) -> UsageSettings:
    """Replace the `[usage]` section of settings.toml, keeping every other section."""
    data = _dump(usage)
    if usage.warn_percent is None:
        data["warn_percent"] = 0  # TOML has no null
    return _save_section(paths, "usage", data).usage


def save_stuck(paths: AppPaths, stuck: StuckSettings) -> StuckSettings:
    """Replace the `[stuck]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "stuck", _dump(stuck)).stuck


def save_limits(paths: AppPaths, limits: LimitSettings) -> LimitSettings:
    """Replace the `[limits]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "limits", _without_new_defaults("limits", _dump(limits))).limits


def save_computer_use(paths: AppPaths, computer_use: ComputerUseSettings) -> ComputerUseSettings:
    """Replace the `[computer_use]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "computer_use", _dump(computer_use)).computer_use


def save_voice(paths: AppPaths, voice: VoiceSettings) -> VoiceSettings:
    """Replace the `[voice]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "voice", _dump(voice)).voice


def save_editors(paths: AppPaths, editors: EditorSettings) -> EditorSettings:
    """Replace the `[editors]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "editors", _dump(editors)).editors


def save_worktrees(paths: AppPaths, worktrees: WorktreeDefaults) -> WorktreeDefaults:
    """Replace the `[worktrees]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "worktrees", _dump(worktrees)).worktrees


def save_artifacts(paths: AppPaths, artifacts: ArtifactSettings) -> ArtifactSettings:
    """Replace the `[artifacts]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "artifacts", _dump(artifacts)).artifacts


def save_storage(paths: AppPaths, storage: StorageSettings) -> StorageSettings:
    """Replace the `[storage]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "storage", _dump(storage)).storage


def save_pixie_defaults(paths: AppPaths, pixies: PixieDefaults) -> PixieDefaults:
    """Replace the `[pixies]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "pixies", _dump(pixies)).pixies


def save_configuration(
    paths: AppPaths, configuration: ConfigurationSettings
) -> ConfigurationSettings:
    """Replace the `[configuration]` section of settings.toml, keeping every other section."""
    return _save_section(paths, "configuration", _dump(configuration)).configuration


def save_project_order(paths: AppPaths, order: list[str]) -> list[str]:
    """Replace the `[projects]` section of settings.toml, keeping every other section."""
    section = _dump(ProjectSettings(order=order))
    return _save_section(paths, "projects", section).projects.order


def save_agent_defaults(paths: AppPaths, choices: AgentChoices) -> AgentDefaults:
    """Set the client-editable keys of `[agents]`, keeping its other keys and every other
    section. A null removes the key (TOML has none): a model without thinking levels has
    no effort.
    """
    file = paths.settings_file
    data = _read_toml(file) if file.exists() else {}
    agents = {
        key: value
        for key, value in data.get("agents", {}).items()
        if key
        not in {
            "provider",
            "model",
            "effort",
            "permission_mode",
            "default_mode",
            "compact_at",
            "sandbox",
            "suggest_replies",
        }
    }
    chosen = {
        "provider": choices.provider,
        "model": choices.model,
        "effort": choices.effort,
        "permission_mode": choices.permission_mode,
        "default_mode": choices.mode,
        "compact_at": choices.compact_at,
        "sandbox": choices.sandbox,
        "suggest_replies": choices.suggest_replies,
    }
    chosen = {key: value for key, value in chosen.items() if value is not None}
    data["agents"] = _without_new_defaults("agents", chosen) | agents
    settings = _validate(file, Settings, data)
    _write_toml(file, data)
    return settings.agents


def _without_new_defaults(section: str, values: dict[str, Any]) -> dict[str, Any]:
    """`values` without the keys added since 0.1.2, while they hold their default. An older
    version refuses a file with keys it does not know, and an update that fails goes back to
    it by itself.
    """
    new = _NEW_SINCE_0_1_2.get(section, {})
    return {key: value for key, value in values.items() if new.get(key, _NOT_NEW) != value}


def _save_section(paths: AppPaths, name: str, section: dict[str, Any]) -> Settings:
    """The file is re-read first so edits made since the daemon started are kept; it is only
    written when the result is valid, and atomically. Comments are not preserved.
    """
    file = paths.settings_file
    data = _read_toml(file) if file.exists() else {}
    data[name] = section
    settings = _validate(file, Settings, data)
    _write_toml(file, data)
    return settings


def _load_named[M: RepoConfig | TaskTemplate](
    directory: Path, model: type[M], kind: str
) -> list[M]:
    items: list[M] = []
    seen: dict[str, Path] = {}
    for file in sorted(directory.glob("*.toml")):
        item = _parse(file, model)
        if item.name in seen:
            msg = f"{file}: duplicate {kind} name {item.name!r} (also in {seen[item.name]})"
            raise ConfigError(msg)
        seen[item.name] = file
        items.append(item)
    return items


def _parse[M: BaseModel](file: Path, model: type[M]) -> M:
    # Before reading: a change made meanwhile shows as another version next time.
    stat = file.stat()
    version = (stat.st_mtime_ns, stat.st_size, stat.st_ino)
    known = _parsed.get(file)
    if known is not None and known[0] == version and isinstance(known[1], model):
        return known[1]
    parsed = _validate(file, model, _read_toml(file))
    _parsed[file] = (version, parsed)
    return parsed


def _read_toml(file: Path) -> dict[str, Any]:
    try:
        return tomllib.loads(file.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as error:
        msg = f"{file}: invalid TOML: {error}"
        raise ConfigError(msg) from error


def _validate[M: BaseModel](file: Path, model: type[M], data: dict[str, Any]) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as error:
        msg = f"{file}: {_summarize(error)}"
        raise ConfigError(msg) from error


def _summarize(error: ValidationError) -> str:
    parts: list[str] = []
    for detail in error.errors():
        location = ".".join(str(part) for part in detail["loc"])
        parts.append(f"{location}: {detail['msg']}")
    return "; ".join(parts)


def _dump(model: BaseModel) -> dict[str, Any]:
    return model.model_dump(mode="json", exclude_none=True)


def _write_toml(file: Path, data: dict[str, Any]) -> None:
    """Write through a temporary file and a rename, so a reader never sees half a file."""
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(f"{file.name}.tmp")
    temporary.write_text(tomli_w.dumps(data), encoding="utf-8")
    temporary.replace(file)
    _parsed.pop(file, None)
