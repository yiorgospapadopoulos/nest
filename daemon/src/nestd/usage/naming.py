"""What a model is called in the usage split (B177.8.9): one id for one model, and its name."""

import re

# Claude Code marks the messages it writes itself with this instead of a model.
_SYNTHETIC = "<synthetic>"
# A release date, and the mark of the long context: the same model either way.
_VARIANT = re.compile(r"(-\d{8}|\[\w+\])+$")
_CLAUDE = re.compile(r"claude-([a-z]+)-(\d+)(?:-(\d+))?$")
# Sizes, which OpenAI writes small.
_SMALL = frozenset({"mini", "nano"})
_GPT = re.compile(r"gpt-([\d.]+\w*)(?:-(.+))?$")


def model_id(model: str | None) -> str | None:
    """The id usage is counted under; None when the engine named no model."""
    if not model or model == _SYNTHETIC:
        return None
    return _VARIANT.sub("", model)


def model_label(model: str) -> str:
    """ "Opus 5.5", "GPT-5.5 mini", "Gemini 3 Pro"; a name that is no id stays as it is."""
    name = model.rsplit("/", 1)[-1]
    if claude := _CLAUDE.match(name):
        family, major, minor = claude.groups()
        return f"{family.capitalize()} {major}" + (f".{minor}" if minor else "")
    if gpt := _GPT.match(name):
        version, rest = gpt.groups()
        words = [w if w in _SMALL else w.capitalize() for w in (rest or "").split("-") if w]
        return " ".join([f"GPT-{version}", *words])
    if name.startswith("glm-"):
        return name.replace("glm-", "GLM ", 1)
    if name.startswith(("gemini-", "grok-")):
        return " ".join(word.capitalize() for word in name.split("-"))
    return name
