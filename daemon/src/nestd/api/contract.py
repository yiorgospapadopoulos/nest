"""The device API's OpenAPI contract, written to a file the clients' types come from (B178).

The running daemon serves no schema (`openapi_url=None`); the contract is built here from
the same routers, without starting any service.
"""

import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI

from nestd.api.contract_files import SCHEMA_OUTPUT
from nestd.api.routers import api_routers

# The contract's own version, not the app's, so a release does not make the file stale.
CONTRACT_VERSION = "1"


def openapi_schema() -> dict[str, Any]:
    app = FastAPI(title="Nest", version=CONTRACT_VERSION, docs_url=None, redoc_url=None)
    for router in api_routers():
        app.include_router(router)
    return app.openapi()


def render_schema() -> str:
    return json.dumps(openapi_schema(), indent=2, ensure_ascii=False) + "\n"


def write_schema(root: Path) -> Path:
    target = root / SCHEMA_OUTPUT
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(render_schema(), encoding="utf-8")
    return SCHEMA_OUTPUT


def schema_problem(root: Path) -> str | None:
    """Why the written contract differs from the routes, or None when it is current."""
    target = root / SCHEMA_OUTPUT
    if not target.is_file():
        return f"{SCHEMA_OUTPUT} is missing"
    if target.read_text(encoding="utf-8") != render_schema():
        return f"{SCHEMA_OUTPUT} is out of date"
    return None
