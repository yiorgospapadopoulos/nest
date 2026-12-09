"""A repository's own ignore list, `.git/info/exclude`: never committed, and shared by the
repository's worktrees.
"""

import asyncio
from pathlib import Path

from nestd.gitops.hardened import run_hardened_git


async def exclude_locally(cwd: Path, *lines: str) -> None:
    """Add the patterns that are not there yet to the list of the repository `cwd` is in."""
    output = await run_hardened_git(["rev-parse", "--git-path", "info/exclude"], cwd)
    await asyncio.to_thread(_add, cwd / output.strip(), lines)


def _add(exclude: Path, lines: tuple[str, ...]) -> None:
    text = exclude.read_text(encoding="utf-8", errors="replace") if exclude.exists() else ""
    present = {line.strip() for line in text.splitlines()}
    new = [line for line in lines if line not in present]
    if not new:
        return
    exclude.parent.mkdir(parents=True, exist_ok=True)
    start = "\n" if text and not text.endswith("\n") else ""
    with exclude.open("a", encoding="utf-8") as file:
        file.write(start + "".join(f"{line}\n" for line in new))
