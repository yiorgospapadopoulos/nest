import tomllib
from pathlib import Path

import pytest
from pydantic import ValidationError

from nestd.config.errors import ConfigError
from nestd.config.loader import load_settings, save_stuck
from nestd.config.models import StuckSettings
from nestd.paths import AppPaths


@pytest.fixture
def paths(tmp_path: Path) -> AppPaths:
    result = AppPaths(config_dir=tmp_path / "config", data_dir=tmp_path / "data")
    result.ensure()
    return result


def test_defaults(paths: AppPaths) -> None:
    assert load_settings(paths).stuck == StuckSettings(
        waiting_minutes=15, silent_minutes=10, repeated_calls=4
    )


def test_thresholds_are_read_from_settings_and_zero_turns_a_check_off(paths: AppPaths) -> None:
    paths.settings_file.write_text("[stuck]\nsilent_minutes = 0\nrepeated_calls = 9\n")

    stuck = load_settings(paths).stuck

    assert (stuck.silent_minutes, stuck.repeated_calls, stuck.waiting_minutes) == (0, 9, 15)


def test_an_old_turn_limit_loads_and_is_gone_after_a_save(paths: AppPaths) -> None:
    paths.settings_file.write_text("[stuck]\nsilent_minutes = 3\nturn_minutes = 90\n")

    stuck = load_settings(paths).stuck
    save_stuck(paths, stuck)

    assert stuck.silent_minutes == 3
    data = tomllib.loads(paths.settings_file.read_text(encoding="utf-8"))
    assert data["stuck"]["silent_minutes"] == 3
    assert "turn_minutes" not in data["stuck"]


@pytest.mark.parametrize(
    "fields",
    [{"waiting_minutes": -1}, {"silent_minutes": 1441}, {"repeated_calls": 1001}, {"x": 1}],
)
def test_thresholds_must_be_in_range(fields: dict[str, int]) -> None:
    with pytest.raises(ValidationError):
        StuckSettings.model_validate(fields)


def test_saving_replaces_only_the_stuck_section(paths: AppPaths) -> None:
    paths.settings_file.write_text("[usage]\nrefresh_minutes = 5\n[stuck]\nsilent_minutes = 5\n")

    saved = save_stuck(paths, StuckSettings(repeated_calls=8))

    data = tomllib.loads(paths.settings_file.read_text(encoding="utf-8"))
    assert saved == StuckSettings(repeated_calls=8)
    assert data["usage"] == {"refresh_minutes": 5}
    assert data["stuck"]["repeated_calls"] == 8
    assert data["stuck"]["silent_minutes"] == 10


def test_saving_refuses_to_overwrite_a_broken_settings_file(paths: AppPaths) -> None:
    paths.settings_file.write_text("[stuck\n", encoding="utf-8")

    with pytest.raises(ConfigError):
        save_stuck(paths, StuckSettings())
