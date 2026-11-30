"""What a model server is and serves (B106), asked without making a model generate.

Its model list comes from `/v1/models`. Which APIs it answers is found by posting an empty
object to each: 404 or 405 means missing, anything else (400, 422...) present. The app is
told by what only it answers (D206): LM Studio lists `models` at `/api/v1/models` (then
`/api/v0/models` gives context, tool use and vision per model), Ollama says
"Ollama is running" at `/` (`/api/show` per model gives its tools, vision, thinking and
size, `/api/ps` the context of a loaded one), llama.cpp answers `/props`. Other servers
answer some of the same paths: a server answering `/api/v0/models` and `/api/tags` is
neither app (seen live), and LM Studio answers 200 to every path. A server that is none of
them gets no name.

A model's kind (B174) is what the server says of it: LM Studio's `type`, Ollama's
capabilities, an OpenAI-style entry's `labels`, `type`, `task` or `mode`. Only when the
server says nothing does a name such as `whisper-large` decide. Whether a model is loaded
is read where the server says it, and is unknown everywhere else.
"""

import asyncio
import re
from collections.abc import Iterable
from dataclasses import dataclass, replace
from urllib.parse import urlsplit

import httpx
from pydantic import JsonValue

from nestd.errors import InvalidInputError
from nestd.local.models import ModelKind
from nestd.providers.codex_items import items, obj, text

TIMEOUT = httpx.Timeout(2.0)
MESSAGES = "/v1/messages"
RESPONSES = "/v1/responses"
CHAT = "/v1/chat/completions"
_MISSING = frozenset({404, 405})
# Ollama runs every model with this context unless told otherwise (on Macs under 24 GiB).
OLLAMA_DEFAULT_CONTEXT = 4096
_OLLAMA_GREETING = "Ollama is running"
_SIZE = re.compile(r"^(\d+(?:\.\d+)?)\s*[Bb]$")
_HOST = re.compile(r"^[A-Za-z0-9.-]+$|^\[[0-9A-Fa-f:.]+\]$")
_PATH = re.compile(r"^(/(?!\.{1,2}(/|$))[A-Za-z0-9._~-]+)*$")
# What a pasted API address ends with after the server's own base.
_PASTED = re.compile(r"/v1(/models|/chat/completions|/responses|/messages)?$")
_LM_STUDIO = "LM Studio"
_OLLAMA = "Ollama"
_LLAMA_CPP = "llama.cpp"
# The words servers use for a model's kind; a chat word wins over the others.
_CHAT_WORDS = frozenset({"chat", "llm", "vlm", "language", "completion", "text-generation"})
_KIND_WORDS: dict[str, ModelKind] = {
    "embedding": "embedding",
    "embeddings": "embedding",
    "rerank": "reranker",
    "reranker": "reranker",
    "reranking": "reranker",
    "audio": "audio",
    "transcription": "audio",
    "audio_transcription": "audio",
    "stt": "audio",
    "tts": "speech",
    "speech": "speech",
    "audio_speech": "speech",
    "image": "image",
    "image_generation": "image",
    "diffusion": "image",
}
# Names that tell the kind when the server says nothing.
_KIND_NAMES: tuple[tuple[re.Pattern[str], ModelKind], ...] = (
    (re.compile(r"embed"), "embedding"),
    (re.compile(r"rerank"), "reranker"),
    (re.compile(r"whisper"), "audio"),
    (re.compile(r"kokoro|\btts\b"), "speech"),
    (re.compile(r"stable-diffusion|sdxl|sd-turbo|\bflux\b"), "image"),
)


@dataclass(frozen=True)
class ServerAddress:
    # `host:port` and the server's base path if it has one, as stored.
    address: str
    base_url: str


@dataclass(frozen=True)
class ProbedModel:
    model: str
    context: int | None
    # Billions of parameters, when the server says.
    params: float | None
    # Whether the server says the model calls tools; None when it does not say.
    tools: bool | None
    vision: bool
    thinking: bool
    # Bytes on disk, which loading takes in memory, when the server says.
    size: int | None = None
    kind: ModelKind = "chat"
    # Whether the server has it loaded now; None when the server does not say.
    loaded: bool | None = None


@dataclass(frozen=True)
class ServerState:
    answers: bool
    # The ids of its loaded models, when the server says which are.
    loaded: frozenset[str] | None = None


@dataclass(frozen=True)
class ProbedServer:
    address: ServerAddress
    app: str | None
    messages: bool
    responses: bool
    chat: bool
    models: tuple[ProbedModel, ...]


@dataclass(frozen=True)
class _Details:
    context: int | None = None
    params: float | None = None
    tools: bool | None = None
    vision: bool = False
    thinking: bool = False
    size: int | None = None
    # None when the server does not say.
    kind: ModelKind | None = None
    loaded: bool | None = None


def normalise(typed: str) -> ServerAddress:
    """The address and the base URL from what the user typed: a scheme and a trailing
    slash may be given, a pasted `/v1` or `/v1/models` is left off, and any other path is
    the server's base (B174); 422 for anything else.
    """
    raw = typed.strip()
    if raw and "://" not in raw:
        raw = f"http://{raw}"
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError as error:
        raise InvalidInputError(f"not a server address: {typed!r}") from error
    netloc = parts.netloc.rsplit("@", 1)[-1]
    host = netloc.rsplit(":", 1)[0] if port is not None else netloc
    path = _PASTED.sub("", parts.path.rstrip("/"))
    if (
        parts.scheme not in ("http", "https")
        or not host
        or _HOST.fullmatch(host) is None
        or _PATH.fullmatch(path) is None
    ):
        raise InvalidInputError(f"not a server address: {typed!r}")
    host = host.lower()
    port = port or (443 if parts.scheme == "https" else 80)
    return ServerAddress(f"{host}:{port}{path}", f"{parts.scheme}://{host}:{port}{path}")


def auth_headers(key: str | None) -> dict[str, str]:
    """A server's key the way either kind of API takes it."""
    return {} if key is None else {"Authorization": f"Bearer {key}", "x-api-key": key}


async def state(
    client: httpx.AsyncClient, base_url: str, key: str | None, app: str | None
) -> ServerState:
    """Whether the server answers and, where `app` or its model list says, what is loaded."""
    headers = auth_headers(key)
    try:
        listing = await client.get(f"{base_url}/v1/models", headers=headers, timeout=TIMEOUT)
    except httpx.HTTPError:
        return ServerState(answers=False)
    if app == _LM_STUDIO:
        answer = await _get(client, f"{base_url}/api/v0/models", headers)
        said = {
            model: found.loaded
            for model, found in _lm_studio(answer).items()
            if found.loaded is not None
        }
    elif app == _OLLAMA:
        running = await _get(client, f"{base_url}/api/ps", headers)
        names = None if running is None else _ollama_running(running)
        return ServerState(answers=True, loaded=None if names is None else frozenset(names))
    else:
        entries = _listed(listing)
        said = {
            model: loaded
            for model, entry in entries
            if (loaded := _entry_loaded(entry)) is not None
        }
        if not said and app == _LLAMA_CPP and len(entries) == 1:
            said = {entries[0][0]: True}
    if not said:
        return ServerState(answers=True)
    return ServerState(answers=True, loaded=frozenset(model for model, on in said.items() if on))


async def probe(
    client: httpx.AsyncClient, where: ServerAddress, key: str | None
) -> ProbedServer | None:
    """None when the server cannot be reached."""
    headers = auth_headers(key)
    base = where.base_url
    try:
        listing = await client.get(f"{base}/v1/models", headers=headers, timeout=TIMEOUT)
    except httpx.HTTPError:
        return None
    entries = _listed(listing)
    messages, responses, chat = await asyncio.gather(
        *(_answers(client, base + path, headers) for path in (MESSAGES, RESPONSES, CHAT))
    )
    app, details = await _app(client, base, headers, [entry_id for entry_id, _ in entries])
    models: list[ProbedModel] = []
    for model, entry in entries:
        found = details.get(model) or _generic(entry)
        loaded = found.loaded if found.loaded is not None else _entry_loaded(entry)
        models.append(
            ProbedModel(
                model,
                found.context,
                found.params,
                found.tools,
                found.vision,
                found.thinking,
                found.size,
                found.kind or _named_kind(model) or "chat",
                loaded,
            )
        )
    if app is None and any(text(entry.get("owned_by")) == "vllm" for _, entry in entries):
        app = "vLLM"
    return ProbedServer(where, app, messages, responses, chat, tuple(models))


async def _answers(client: httpx.AsyncClient, url: str, headers: dict[str, str]) -> bool:
    try:
        response = await client.post(url, json={}, headers=headers, timeout=TIMEOUT)
    except httpx.HTTPError:
        return False
    return response.status_code not in _MISSING


def _listed(response: httpx.Response) -> list[tuple[str, dict[str, JsonValue]]]:
    entries: list[tuple[str, dict[str, JsonValue]]] = []
    for raw in items(obj(_json(response)).get("data")):
        entry = obj(raw)
        model = text(entry.get("id"))
        if model:
            entries.append((model, entry))
    return entries


def _generic(entry: dict[str, JsonValue]) -> _Details:
    """What an OpenAI-style list entry tells: vLLM's `max_model_len`, other servers'
    `context_length`, llama.cpp's training context, and the `labels` some servers give
    (`chat`, `tool-calling`, `vision`, `reasoning`, `embeddings`...), which never say
    that a model cannot call tools.
    """
    context = (
        _number(entry.get("max_model_len"))
        or _number(entry.get("context_length"))
        or _number(obj(entry.get("meta")).get("n_ctx_train"))
    )
    labels = [text(label).lower() for label in items(entry.get("labels"))]
    said = [*labels, *(text(entry.get(field)).lower() for field in ("type", "task", "mode"))]
    return _Details(
        context=context,
        tools=True if "tool-calling" in labels else None,
        vision="vision" in labels,
        thinking="reasoning" in labels,
        kind=_said_kind(said),
    )


def _said_kind(words: Iterable[str]) -> ModelKind | None:
    """The kind the server's own words give; None when none of them is about a kind."""
    found: ModelKind | None = None
    for word in words:
        if word in _CHAT_WORDS:
            return "chat"
        found = found or _KIND_WORDS.get(word)
    return found


def _named_kind(model: str) -> ModelKind | None:
    name = model.lower()
    return next((kind for pattern, kind in _KIND_NAMES if pattern.search(name)), None)


def _entry_loaded(entry: dict[str, JsonValue]) -> bool | None:
    """llama.cpp serving several models gives each one's `status`."""
    value = text(obj(entry.get("status")).get("value"))
    if value == "loaded":
        return True
    return False if value in ("unloaded", "loading") else None


async def _app(
    client: httpx.AsyncClient, base: str, headers: dict[str, str], models: list[str]
) -> tuple[str | None, dict[str, _Details]]:
    lm_studio = await _get(client, f"{base}/api/v1/models", headers)
    if isinstance(obj(lm_studio).get("models"), list):
        sizes = _sizes(lm_studio, "key", "size_bytes")
        listed = await _get(client, f"{base}/api/v0/models", headers)
        return _LM_STUDIO, {
            model: replace(found, size=sizes.get(model))
            for model, found in _lm_studio(listed).items()
        }
    if await _is_ollama(client, base, headers):
        sizes = _sizes(await _get(client, f"{base}/api/tags", headers), "name", "size")
        return _OLLAMA, {
            model: replace(found, size=sizes.get(model))
            for model, found in (await _ollama(client, base, headers, models)).items()
        }
    props = await _get(client, f"{base}/props", headers)
    if props is not None:
        # Started with one model, it has that one loaded.
        only = replace(_llama_cpp(props), loaded=True if len(models) == 1 else None)
        return _LLAMA_CPP, dict.fromkeys(models, only)
    return None, {}


def _sizes(answer: JsonValue | None, name: str, size: str) -> dict[str, int]:
    """Each listed model's size: LM Studio's `/api/v1/models`, Ollama's `/api/tags`."""
    found: dict[str, int] = {}
    for raw in items(obj(answer).get("models")):
        entry = obj(raw)
        value = _number(entry.get(size))
        if value is not None:
            found[text(entry.get(name))] = value
    return found


def _lm_studio(answer: JsonValue | None) -> dict[str, _Details]:
    details: dict[str, _Details] = {}
    for raw in items(obj(answer).get("data")):
        entry = obj(raw)
        capabilities = entry.get("capabilities")
        listed = [text(c) for c in items(capabilities)]
        kind = text(entry.get("type"))
        state = text(entry.get("state"))
        details[text(entry.get("id"))] = _Details(
            context=_number(entry.get("loaded_context_length"))
            or _number(entry.get("max_context_length")),
            tools=None if capabilities is None else "tool_use" in listed,
            vision=kind == "vlm",
            thinking="reasoning" in listed,
            kind=_said_kind([kind]),
            loaded=state == "loaded" if state else None,
        )
    return details


async def _ollama(
    client: httpx.AsyncClient, base: str, headers: dict[str, str], models: list[str]
) -> dict[str, _Details]:
    running = await _get(client, f"{base}/api/ps", headers)
    contexts = {} if running is None else _ollama_running(running)
    shown = await asyncio.gather(*(_show(client, base, headers, model) for model in models))
    return {
        model: replace(
            found,
            context=contexts.get(model) or OLLAMA_DEFAULT_CONTEXT,
            loaded=None if running is None else model in contexts,
        )
        for model, found in zip(models, shown, strict=True)
    }


def _ollama_running(answer: JsonValue) -> dict[str, int | None]:
    """Each model `/api/ps` lists as loaded, with the context it runs with."""
    return {
        text(obj(entry).get("name")): _number(obj(entry).get("context_length"))
        for entry in items(obj(answer).get("models"))
    }


async def _show(
    client: httpx.AsyncClient, base: str, headers: dict[str, str], model: str
) -> _Details:
    answer = obj(await _post(client, f"{base}/api/show", headers, {"model": model}))
    capabilities = answer.get("capabilities")
    listed = [text(c) for c in items(capabilities)]
    size = _SIZE.match(text(obj(answer.get("details")).get("parameter_size")))
    return _Details(
        params=None if size is None else float(size.group(1)),
        tools=None if not isinstance(capabilities, list) else "tools" in listed,
        vision="vision" in listed,
        thinking="thinking" in listed,
        kind=_said_kind(listed),
    )


def _llama_cpp(props: JsonValue) -> _Details:
    answer = obj(props)
    context = _number(obj(answer.get("default_generation_settings")).get("n_ctx")) or _number(
        answer.get("n_ctx")
    )
    return _Details(context=context, vision=obj(answer.get("modalities")).get("vision") is True)


async def _is_ollama(client: httpx.AsyncClient, base: str, headers: dict[str, str]) -> bool:
    try:
        response = await client.get(f"{base}/", headers=headers, timeout=TIMEOUT)
    except httpx.HTTPError:
        return False
    return response.status_code == 200 and response.text.strip() == _OLLAMA_GREETING


async def _get(client: httpx.AsyncClient, url: str, headers: dict[str, str]) -> JsonValue | None:
    """The JSON answer, or None when there is none."""
    try:
        return _json(await client.get(url, headers=headers, timeout=TIMEOUT))
    except httpx.HTTPError:
        return None


async def _post(
    client: httpx.AsyncClient, url: str, headers: dict[str, str], body: dict[str, JsonValue]
) -> JsonValue | None:
    try:
        return _json(await client.post(url, json=body, headers=headers, timeout=TIMEOUT))
    except httpx.HTTPError:
        return None


def _json(response: httpx.Response) -> JsonValue | None:
    if response.status_code != 200:
        return None
    try:
        value: JsonValue = response.json()
    except ValueError:
        return None
    return value


def _number(value: JsonValue | None) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else None
