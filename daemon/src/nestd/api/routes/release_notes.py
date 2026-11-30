from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field

from nestd.api.deps import Context, RequireDevice
from nestd.auth.models import Device
from nestd.release_notes.service import Place, ReleaseNotesView

router = APIRouter(prefix="/api/release-notes", dependencies=[RequireDevice])


class SeenRequest(BaseModel):
    version: Annotated[str, Field(min_length=1, max_length=40)]
    place: Place


@router.get("")
async def release_notes(ctx: Context, caller: Annotated[Device, RequireDevice]) -> ReleaseNotesView:
    """Every version's notes (B175), newest first, with what is news on the calling device:
    the version to show once after an update, and the row that says "New" in Settings."""
    return await ctx.release_notes.view(caller)


@router.post("/seen")
async def release_notes_seen(
    body: SeenRequest, ctx: Context, caller: Annotated[Device, RequireDevice]
) -> ReleaseNotesView:
    """The calling device closed the note shown after an update (`note`), or listed the
    notes in Settings (`list`)."""
    return await ctx.release_notes.mark_seen(caller, body.version, body.place)
