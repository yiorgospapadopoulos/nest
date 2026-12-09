"""The queue the review diffs go through (B177.8.3): capped, and coalesced without ever
handing a request a diff that started before it.
"""

import asyncio

import pytest

from nestd.review.diff_queue import DiffQueue


class Gate:
    """A diff that waits to be let through, counting how many run at once."""

    def __init__(self) -> None:
        self.runs = 0
        self.now = 0
        self.most = 0
        self.release = asyncio.Event()

    async def diff(self) -> int:
        self.runs += 1
        number = self.runs
        self.now += 1
        self.most = max(self.most, self.now)
        try:
            await self.release.wait()
        finally:
            self.now -= 1
        return number


async def settle() -> None:
    for _ in range(5):
        await asyncio.sleep(0)


async def test_no_more_than_the_limit_run_at_once() -> None:
    queue, gate = DiffQueue(limit=3), Gate()

    tasks = [asyncio.create_task(queue.run(("diff", n), gate.diff)) for n in range(7)]
    await settle()
    running = gate.now
    gate.release.set()
    await asyncio.gather(*tasks)

    assert running == 3
    assert (gate.most, gate.runs) == (3, 7)


async def test_an_urgent_diff_does_not_wait_for_a_free_slot() -> None:
    """A message waits on its turn-start diff, so other chats' diffs never hold it up."""
    queue, gate = DiffQueue(limit=1), Gate()
    busy = asyncio.create_task(queue.run("other", gate.diff))
    await settle()

    async def quick() -> str:
        return "start"

    assert await asyncio.wait_for(queue.run("mine", quick, urgent=True), timeout=2) == "start"
    gate.release.set()
    await busy


async def test_asks_while_a_diff_runs_share_the_next_run_not_the_running_one() -> None:
    queue, gate = DiffQueue(), Gate()

    first = asyncio.create_task(queue.run("work", gate.diff))
    await settle()
    later = [asyncio.create_task(queue.run("work", gate.diff)) for _ in range(3)]
    await settle()
    gate.release.set()

    assert await first == 1
    assert await asyncio.gather(*later) == [2, 2, 2]
    assert gate.runs == 2


async def test_a_failure_reaches_everyone_sharing_the_run() -> None:
    queue, gate = DiffQueue(), Gate()

    async def broken() -> int:
        msg = "git failed"
        raise RuntimeError(msg)

    first = asyncio.create_task(queue.run("work", gate.diff))
    await settle()
    shared = [asyncio.create_task(queue.run("work", broken)) for _ in range(2)]
    await settle()
    gate.release.set()

    assert await first == 1
    for task in shared:
        with pytest.raises(RuntimeError, match="git failed"):
            await task


async def test_a_cancelled_ask_does_not_strand_the_ones_sharing_it() -> None:
    queue, gate = DiffQueue(), Gate()

    first = asyncio.create_task(queue.run("work", gate.diff))
    await settle()
    leader = asyncio.create_task(queue.run("work", gate.diff))
    await settle()
    follower = asyncio.create_task(queue.run("work", gate.diff))
    await settle()
    leader.cancel()
    gate.release.set()

    assert await first == 1
    assert await asyncio.wait_for(follower, timeout=2) == 2
    assert leader.cancelled()
