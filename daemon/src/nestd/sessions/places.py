"""Which of the paths a chat's text names are there, and what a click on each may do (B177.8.11).

The text is the agent's and untrusted. The answer goes to the user's own devices only, never
to the agent, and it is advice: the app that opens or reveals a place checks it again.
"""

from collections.abc import Iterable
from errno import EINVAL
from pathlib import Path
from stat import S_ISDIR
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from nestd.sessions.named_files import NamedFileNotFoundError, named_file

MAX_PATHS = 500
MAX_PATH_LENGTH = 1024
# Where looking alone can mount another computer's disk, by a name the text chose.
# The dotted ones are other ways macOS lets a path write `/` itself.
_NETWORK_ROOTS = frozenset({"net", "network", ".nofollow", ".resolve", ".vol"})
# Where macOS keeps the real `/net`.
_DATA_VOLUME = ["system", "volumes", "data"]
# Names looked at on the way to one path, its links' own included. Far more than a real path
# has; the text can name one hundreds deep, and links can go round in circles.
_MOST_STEPS = 200

# `viewer`: a file of the chat's folder or attachments. `folder`: opens in the file manager.
# `reveal`: is shown in its folder, never opened. `copy`: outside the home folder, so its
# path can only be copied.
type PlaceOpens = Literal["viewer", "folder", "reveal", "copy"]


class Place(BaseModel):
    """Something a chat's text names that is there."""

    # The full path as named, or where it leads when it was written with `..`.
    path: str
    opens: PlaceOpens
    folder: bool
    # In the home folder, so the file manager may show it.
    reveal: bool


class FindPlaces(BaseModel):
    model_config = ConfigDict(extra="forbid")

    paths: Annotated[
        list[Annotated[str, Field(min_length=1, max_length=MAX_PATH_LENGTH)]],
        Field(max_length=MAX_PATHS),
    ]


class Places(BaseModel):
    """The asked paths that are there, by the path as asked."""

    places: dict[str, Place]


def find_places(
    paths: Iterable[str], folder: Path | None, home: Path, attachment_dirs: Iterable[Path] = ()
) -> Places:
    """Reads the disk; run it in a thread."""
    roots = tuple(attachment_dirs)
    found = {path: _find(path, folder, home, roots) for path in dict.fromkeys(paths)}
    return Places(places={path: place for path, place in found.items() if place is not None})


def _find(
    path: str, folder: Path | None, home: Path, attachment_dirs: tuple[Path, ...]
) -> Place | None:
    named = home / path[2:] if path.startswith("~/") else Path(path)
    if not named.is_absolute():
        if folder is None:
            return None
        named = folder / named
    try:
        if not _may_look(named):
            return None
        real = named.resolve(strict=True)
        is_folder = S_ISDIR(real.stat().st_mode)
        if path.endswith("/") and not is_folder:
            return None
        in_home = real.is_relative_to(home.resolve())
        if in_home and is_folder and not _is_bundle(real):
            opens: PlaceOpens = "folder"
        elif _is_viewable(str(named), folder, attachment_dirs):
            opens = "viewer"
        else:
            opens = "reveal" if in_home else "copy"
    except (OSError, RuntimeError, ValueError):
        return None
    shown = real if ".." in named.parts else named
    return Place(path=str(shown), opens=opens, folder=is_folder, reveal=in_home)


def _may_look(path: Path) -> bool:
    """Whether the path is there without leading to another computer's disk. Walks it one name
    at a time, following its links by hand, so that no name there is ever looked at."""
    left = list(reversed(path.parts[1:]))
    at: list[str] = []
    steps = 0
    while left:
        steps += 1
        if steps > _MOST_STEPS:
            return False
        name = left.pop()
        if name == "..":
            del at[-1:]
            continue
        at.append(name)
        if _is_network(at):
            return False
        try:
            target = Path("/" + "/".join(at)).readlink()
        except OSError as error:
            if error.errno == EINVAL:  # There, and not a link.
                continue
            return False
        if target.is_absolute():
            at = []
            left.extend(reversed(target.parts[1:]))
        else:
            at.pop()
            left.extend(reversed(target.parts))
    return True


def _is_network(names: list[str]) -> bool:
    lowered = [name.lower() for name in names[:4]]
    if lowered[:3] == _DATA_VOLUME:
        lowered = lowered[3:]
    return not _NETWORK_ROOTS.isdisjoint(lowered[:1])


def _is_viewable(path: str, folder: Path | None, attachment_dirs: tuple[Path, ...]) -> bool:
    try:
        named_file(path, folder, attachment_dirs)
    except NamedFileNotFoundError:
        return False
    return True


def _is_bundle(folder: Path) -> bool:
    """A macOS app or another folder macOS opens as one thing: opening it could run it."""
    return folder.suffix.lower() == ".app" or (folder / "Contents").is_dir()
