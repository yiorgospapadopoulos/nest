"""The device API's OpenAPI contract (B178): the written file matches the routes, and the Mac
app's JSON fixtures match the contract, so a field renamed or dropped on either side fails here.

Objects are checked strictly: a key the contract does not list fails too, as a client reading
it would get nothing from the daemon, and the daemon would ignore it in a request.
"""

import copy
import json
from functools import cache
from typing import Any

import pytest
from jsonschema import Draft202012Validator
from jsonschema.protocols import Validator
from referencing import Registry, Resource

from nestd.api.contract import openapi_schema, schema_problem
from nestd.api.contract_files import SWIFT_FIXTURES
from tests.design_support import REPO_ROOT

FIXTURES = REPO_ROOT / SWIFT_FIXTURES
CONTRACT_URI = "urn:nest:openapi"

type Json = dict[str, Json] | list[Json] | str | int | float | bool | None

# Response fixture -> the route that answers it; `True` when the fixture is one item of a
# list answer.
RESPONSES: dict[str, tuple[str, str, bool]] = {
    "approvals": ("get", "/api/approvals", False),
    "review_comments_approval": ("get", "/api/approvals/{approval_id}", False),
    "claude_chats": ("get", "/api/claude-chats", False),
    "claude_chat_archived": ("get", "/api/claude-chats/{chat_id}", False),
    "codex_chat": ("get", "/api/claude-chats/{chat_id}", False),
    "claude_chat_events": ("get", "/api/claude-chats/{chat_id}/events", False),
    "connectors": ("get", "/api/connectors", False),
    "devices": ("get", "/api/devices", False),
    "diff": ("get", "/api/sessions/{session_id}/diff", False),
    "issues": ("get", "/api/repos/{name}/issues", False),
    "models": ("get", "/api/models", False),
    "perf": ("get", "/api/perf", False),
    "pixie": ("get", "/api/pixies/{pixie_id}", False),
    "pixie_team": ("get", "/api/pixie-teams", True),
    "repos": ("get", "/api/repos", False),
    "repo_plain": ("get", "/api/repos/{name}", False),
    "session_detail": ("get", "/api/sessions/{session_id}", False),
    "session_issue": ("get", "/api/sessions", True),
    "session_events": ("get", "/api/sessions/{session_id}/events", False),
    "sessions": ("get", "/api/sessions", False),
    "sessions_archived": ("get", "/api/sessions", False),
    "usage_limits": ("get", "/api/usage/limits", False),
    "usage_period": ("get", "/api/usage/period", False),
}

# Request fixture (`requests/`) -> the route that takes it as its body.
REQUESTS: dict[str, tuple[str, str]] = {
    "create_session": ("post", "/api/sessions"),
    "update_session": ("patch", "/api/sessions/{session_id}"),
    "message": ("post", "/api/sessions/{session_id}/messages"),
    "approve": ("post", "/api/sessions/{session_id}/approve"),
    "resolve_approval_plan": ("post", "/api/approvals/{approval_id}/resolve"),
    "resolve_approval_answers": ("post", "/api/approvals/{approval_id}/resolve"),
}

# Fixtures that are no route's body: an event payload's piece, read by the transcript.
NOT_A_BODY = {"subagent_handback"}


def _strict(node: Json) -> None:
    if isinstance(node, dict):
        if "properties" in node and "additionalProperties" not in node:
            node["additionalProperties"] = False
        for value in node.values():
            _strict(value)
    elif isinstance(node, list):
        for value in node:
            _strict(value)


@cache
def _contract() -> dict[str, Any]:
    contract = copy.deepcopy(openapi_schema())
    _strict(contract)
    return contract


def _validator(schema: dict[str, Any]) -> Validator:
    contract = _contract()
    resource = Resource.from_contents(
        {**contract, "$schema": "https://json-schema.org/draft/2020-12/schema"}
    )
    registry: Registry[Any] = Registry[Any]().with_resource(CONTRACT_URI, resource)
    pointed = json.loads(
        json.dumps(schema).replace('"#/components/', f'"{CONTRACT_URI}#/components/')
    )
    return Draft202012Validator(pointed, registry=registry)


def _problems(schema: dict[str, Any], value: Json) -> list[str]:
    errors = _validator(schema).iter_errors(value)
    return [
        f"{'/'.join(map(str, error.absolute_path)) or '(top)'}: {error.message}" for error in errors
    ]


def _json_body(operation: dict[str, Any], key: str) -> dict[str, Any]:
    return operation[key]["content"]["application/json"]["schema"]


def test_the_written_contract_matches_the_routes() -> None:
    assert schema_problem(REPO_ROOT) is None, "run `make api-schema`"


@pytest.mark.parametrize("name", sorted(RESPONSES))
def test_a_swift_response_fixture_matches_the_contract(name: str) -> None:
    method, path, item = RESPONSES[name]
    schema = _json_body(_contract()["paths"][path][method]["responses"], "200")
    if item:
        schema = schema["items"]
    fixture = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
    assert _problems(schema, fixture) == []


@pytest.mark.parametrize("name", sorted(REQUESTS))
def test_a_swift_request_fixture_matches_the_contract(name: str) -> None:
    method, path = REQUESTS[name]
    operation = _contract()["paths"][path][method]
    schema = operation["requestBody"]["content"]["application/json"]["schema"]
    fixture = json.loads((FIXTURES / "requests" / f"{name}.json").read_text(encoding="utf-8"))
    assert _problems(schema, fixture) == []


def test_every_swift_fixture_is_checked() -> None:
    responses = {path.stem for path in FIXTURES.glob("*.json")}
    requests = {path.stem for path in (FIXTURES / "requests").glob("*.json")}
    assert responses - NOT_A_BODY == set(RESPONSES)
    assert requests == set(REQUESTS)


def test_a_renamed_field_fails_the_check() -> None:
    method, path, _ = RESPONSES["devices"]
    schema = _json_body(_contract()["paths"][path][method]["responses"], "200")
    devices = json.loads((FIXTURES / "devices.json").read_text(encoding="utf-8"))
    devices[0]["local"] = devices[0].pop("is_local")
    assert _problems(schema, devices) == [
        "0: 'is_local' is a required property",
        "0: Additional properties are not allowed ('local' was unexpected)",
    ]
