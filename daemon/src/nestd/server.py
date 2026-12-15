"""Runs the API with uvicorn, bound to localhost only (D014)."""

import uvicorn
from fastapi import FastAPI

HOST = "127.0.0.1"

# How long a stop waits for open replies. A local model's reply streams through this server for as
# long as the model writes, and the agents are stopped only after this wait, so without an end a
# restart takes minutes and an update is taken for one that failed.
CLOSE_SECONDS = 5


async def run_uvicorn(app: FastAPI, port: int) -> None:
    config = uvicorn.Config(
        app,
        host=HOST,
        port=port,
        lifespan="on",
        log_config=None,
        timeout_graceful_shutdown=CLOSE_SECONDS,
    )
    await uvicorn.Server(config).serve()
