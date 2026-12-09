from datetime import datetime
from functools import cached_property

from pydantic import BaseModel, ConfigDict, JsonValue


class Event(BaseModel):
    model_config = ConfigDict(frozen=True)

    # None for ephemeral events, which are fanned out live but never stored or replayed.
    id: int | None
    type: str
    ts: datetime
    session_id: str | None
    payload: dict[str, JsonValue]

    @cached_property
    def wire_json(self) -> str:
        """The event as JSON, made once however many sockets send it (B177.8.2). A copy
        made with `model_copy(update=...)` would keep the original's, so build a new one."""
        return self.model_dump_json()
