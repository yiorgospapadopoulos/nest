"""A chat makes a pixie (B171): its `create_pixie` tool shows the user the pixie on a card,
and the pixie is created only when the user presses Create, so a chat cannot make an agent
with more access than it has without the user seeing it. No rule, mode, Autopilot or pixie
answers the card. Habit runs and called pixies, which nobody watches, do not get the tool.
"""

from collections.abc import Awaitable, Callable

from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError

from nestd.config.models import Effort, Mascot, PermissionMode, ProjectAccess
from nestd.errors import NestError
from nestd.pixies.models import CreatePixie, Name, Pixie
from nestd.pixies.slugs import check_slug, free_slug, slugify
from nestd.providers.base import AgentTool, ToolRefusedError
from nestd.sessions.models import Session
from nestd.sessions.prompts import Choice

CREATE_PIXIE_TOOL = "create_pixie"
DESCRIPTION = (
    "Make a new pixie for the user: an agent they keep, with one clear job, that any chat"
    " calls by its @handle. Use it only when the user asks for a pixie. Write its soul, its"
    " standing instructions, in plain words: 'You are <name>. Your one job: ...', how it works"
    " and what it never does. The user sees it on a card and it exists only if they press"
    " Create; settings you leave out are the user's defaults for new pixies."
)
DECLINED = "The user chose not to create the pixie."
# The words of the pixie's own settings page, for the cards that show the pixie as text.
_ACCESS: dict[ProjectAccess, str] = {"edit": "Edit", "read": "Read only", "none": "None"}
_EFFORT: dict[Effort, str] = {
    "low": "Low",
    "medium": "Medium",
    "high": "High",
    "xhigh": "Extra high",
    "max": "Max",
}
_MODES: dict[PermissionMode, str] = {
    "default": "Ask (asks before edits and commands)",
    "acceptEdits": "Accept edits (edits files without asking)",
    "plan": "Plan (reads and plans only)",
    "bypassPermissions": "Bypass (runs everything without asking)",
    "auto": "Auto (Claude decides what needs asking)",
}
_CHOICES: dict[str, list[JsonValue]] = {
    "project_access": ["edit", "read", "none"],
    "effort": ["low", "medium", "high", "xhigh", "max"],
    "permission_mode": ["default", "acceptEdits", "auto", "plan", "bypassPermissions"],
}
_SCHEMA: dict[str, JsonValue] = {
    "type": "object",
    "properties": {
        "name": {"type": "string", "description": "1 to 3 words that say its job."},
        "soul": {"type": "string", "description": "Its standing instructions."},
        "handle": {
            "type": "string",
            "description": "Its @handle without the @; made from the name when left out.",
        },
        "project_access": {
            "type": "string",
            "enum": _CHOICES["project_access"],
            "description": "edit: like any chat; read: reads projects only; none: own folder.",
        },
        "effort": {"type": "string", "enum": _CHOICES["effort"], "description": "Thinking."},
        "permission_mode": {
            "type": "string",
            "enum": _CHOICES["permission_mode"],
            "description": "How its chats ask before using tools.",
        },
    },
    "required": ["name", "soul"],
}

# The user's answer on a card for the run of a session id.
type Ask = Callable[[str, dict[str, JsonValue], str], Awaitable[Choice]]
type Create = Callable[[CreatePixie], Awaitable[Pixie]]
type Taken = Callable[[], Awaitable[set[str]]]
# The request with what it leaves out taken from the user's defaults for new pixies.
type Defaults = Callable[[CreatePixie], CreatePixie]


class _Args(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    soul: str
    handle: str | None = None
    project_access: ProjectAccess | None = None
    effort: Effort | None = None
    permission_mode: PermissionMode | None = None
    mascot: Mascot = "bluebell"


def create_pixie_tools(
    session: Session, ask: Ask, create: Create, taken: Taken, defaults: Defaults
) -> tuple[AgentTool, ...]:
    """The tool, for a chat someone watches: not a habit run or a called pixie."""
    if session.habit_run_id is not None or session.called_by is not None:
        return ()

    async def handle(args: dict[str, JsonValue]) -> str:
        request = defaults(await _request(args, taken))
        title = f"Create the pixie {request.name} (@{request.slug})?"
        if await ask(session.id, _payload(request, title), title) == "deny":
            raise ToolRefusedError(DECLINED)
        try:
            pixie = await create(request)
        except NestError as error:
            raise ToolRefusedError(f"Nest did not create it: {error}") from error
        return f"Created {pixie.name}. Any chat calls it with @{pixie.slug}."

    return (AgentTool(CREATE_PIXIE_TOOL, DESCRIPTION, _SCHEMA, handle),)


async def _request(args: dict[str, JsonValue], taken: Taken) -> CreatePixie:
    try:
        parsed = _Args.model_validate(args)
    except ValidationError as error:
        raise ToolRefusedError(f"Invalid pixie: {error.errors()[0]['msg']}") from error
    if not parsed.soul.strip():
        raise ToolRefusedError("Write its soul in `soul`.")
    if parsed.handle is None:
        slug = free_slug(slugify(parsed.name), await taken())
    else:
        slug = parsed.handle.removeprefix("@").strip()
        try:
            check_slug(slug)
        except NestError as error:
            raise ToolRefusedError(str(error)) from error
        if slug in await taken():
            raise ToolRefusedError(f"@{slug} is taken; pick another handle.")
    fields = parsed.model_dump(exclude={"handle"}, exclude_none=True)
    return CreatePixie.model_validate({**fields, "slug": slug})


def _described(request: CreatePixie) -> str:
    """The pixie's settings, then its soul, as the text of a card. The phone and the Mac's
    Activity panel show a permission card's text and no pixie card, and nobody should
    create a pixie whose access and instructions they have not seen.
    """
    settings = [f"Project files: {_ACCESS[request.project_access]}"]
    if request.effort is not None:
        settings.append(f"Thinking: {_EFFORT[request.effort]}")
    settings.append(f"Permissions: {_MODES[request.permission_mode]}")
    return "\n".join([*settings, "", request.soul.strip()])


def _payload(request: CreatePixie, title: str) -> dict[str, JsonValue]:
    """A card that offers Create and Don't create, never Always allow."""
    shown = request.model_dump(
        mode="json",
        include={"name", "slug", "mascot", "soul", "project_access", "effort", "permission_mode"},
    )
    return {
        "tool": CREATE_PIXIE_TOOL,
        "input": {"name": request.name, "handle": request.slug},
        "title": title,
        "reason": _described(request),
        "always_rule": None,
        "always": False,
        "pixie": shown,
    }
