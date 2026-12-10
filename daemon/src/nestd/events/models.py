import sqlite3
from dataclasses import dataclass
from datetime import datetime
from functools import cached_property
from typing import Protocol, Self

from pydantic import BaseModel, ConfigDict, JsonValue

from nestd.events import encoding


class EventHead(Protocol):
    """What tells events apart without their payload: all a filter may look at, as a
    stored event is filtered before its payload is read (B177.8.14)."""

    @property
    def id(self) -> int | None: ...
    @property
    def type(self) -> str: ...
    @property
    def session_id(self) -> str | None: ...


class Event(BaseModel):
    model_config = ConfigDict(frozen=True)

    # None for ephemeral events, which are fanned out live but never stored or replayed.
    id: int | None
    type: str
    ts: datetime
    session_id: str | None
    payload: dict[str, JsonValue]

    @classmethod
    def trusted(
        cls,
        *,
        id: int | None,  # noqa: A002 (the field's name)
        type: str,  # noqa: A002
        ts: datetime,
        session_id: str | None,
        payload: dict[str, JsonValue],
        payload_json: str | None = None,
    ) -> Self:
        """An event of the daemon's own, or from its database: not validated again
        (B177.8.14). `payload_json` is the payload's JSON text, when it was already made."""
        event = cls.model_construct(id=id, type=type, ts=ts, session_id=session_id, payload=payload)
        if payload_json is not None:
            object.__setattr__(event, "payload_json", payload_json)
        return event

    @cached_property
    def payload_json(self) -> str:
        return encoding.dumps(self.payload)

    @cached_property
    def wire_json(self) -> str:
        """The event as JSON, made once however many sockets send it (B177.8.2). A copy
        made with `model_copy(update=...)` would keep the original's, so build a new one."""
        return encoding.wire(
            self.id, self.type, self.ts.isoformat(), self.session_id, self.payload_json
        )


@dataclass(frozen=True, slots=True)
class StoredEvent:
    """A stored event with its payload still the text in the database, so passing it on
    costs no reading and writing of JSON (B177.8.14)."""

    id: int
    type: str
    ts: str
    session_id: str | None
    payload_json: str

    @classmethod
    def from_row(cls, row: sqlite3.Row) -> Self:
        return cls(row["id"], row["type"], row["ts"], row["session_id"], row["payload"])

    @property
    def payload(self) -> dict[str, JsonValue]:
        return encoding.loads(self.payload_json)

    @property
    def wire_json(self) -> str:
        return encoding.wire(self.id, self.type, self.ts, self.session_id, self.payload_json)

    def event(self) -> Event:
        return Event.trusted(
            id=self.id,
            type=self.type,
            ts=datetime.fromisoformat(self.ts),
            session_id=self.session_id,
            payload=self.payload,
            payload_json=self.payload_json,
        )
