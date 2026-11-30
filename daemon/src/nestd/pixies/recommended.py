"""The recommended pixies the apps add in one click (B171, D201). They come from
`recommended.toml`, which `docs/recommended-pixies.md` shows word for word.
"""

import tomllib
from functools import cache
from importlib.resources import files

from pydantic import BaseModel, ConfigDict

from nestd.config.models import Color, Effort, Mascot, ProjectAccess
from nestd.errors import NotFoundError
from nestd.pixies.models import CreatePixie, Name


class RecommendedNotFoundError(NotFoundError):
    pass


class RecommendedPixie(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: Name
    slug: str
    mascot: Mascot
    color: Color
    # Its one job, in a line.
    job: str
    project_access: ProjectAccess
    effort: Effort
    soul: str

    def request(self) -> CreatePixie:
        """The pixie to create; what is not set here, its permission mode included, comes
        from the user's defaults (D208).
        """
        return CreatePixie(
            name=self.name,
            slug=self.slug,
            mascot=self.mascot,
            color=self.color,
            project_access=self.project_access,
            effort=self.effort,
            soul=self.soul,
        )


@cache
def recommended() -> tuple[RecommendedPixie, ...]:
    text = files("nestd.pixies").joinpath("recommended.toml").read_text(encoding="utf-8")
    return tuple(RecommendedPixie.model_validate(entry) for entry in tomllib.loads(text)["pixie"])


def find_recommended(slug: str) -> RecommendedPixie:
    for pixie in recommended():
        if pixie.slug == slug:
            return pixie
    msg = f"no recommended pixie @{slug}"
    raise RecommendedNotFoundError(msg)
