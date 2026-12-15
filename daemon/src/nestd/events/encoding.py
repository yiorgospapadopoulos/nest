"""Event payloads as JSON text: how they are stored, and how clients get them (B177.8.14).

orjson writes the same compact text as pydantic does and is several times faster than
`json`. What it refuses (a lone half of a surrogate pair, a number past 64 bits, `NaN`)
goes through `json`, as everything did before.
"""

import json

import orjson
from pydantic import JsonValue


def dumps(value: object) -> str:
    try:
        return orjson.dumps(value).decode()
    except TypeError:
        return json.dumps(value)


def loads(text: str) -> dict[str, JsonValue]:
    try:
        payload: dict[str, JsonValue] = orjson.loads(text)
    except orjson.JSONDecodeError:
        payload = json.loads(text)
    return payload


def wire(
    event_id: int | None, event_type: str, ts: str, session_id: str | None, payload: str
) -> str:
    """An event as clients get it, around its payload's JSON text, which is not read.

    `ts` is in ISO 8601, as stored; UTC is written `Z`, as pydantic writes it.
    """
    # Python's `json` stored these until orjson did; no client can read them.
    if "NaN" in payload or "Infinity" in payload:
        payload = dumps(json.loads(payload, parse_constant=lambda _: None))
    when = f"{ts.removesuffix('+00:00')}Z" if ts.endswith("+00:00") else ts
    number = "null" if event_id is None else str(event_id)
    chat = "null" if session_id is None else dumps(session_id)
    return (
        f'{{"id":{number},"type":{dumps(event_type)},"ts":"{when}",'
        f'"session_id":{chat},"payload":{payload}}}'
    )
