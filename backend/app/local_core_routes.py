"""Minimal local-only status; no personal context or sensors are exposed."""

# FastAPI dependencies are intentionally declared in parameter defaults.
# ruff: noqa: B008

import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from backend.app.mirrage_core import MirrageCore
from backend.app.services.authentication import get_optional_principal
from backend.app.services.identity_models import AuthenticatedPrincipal
from backend.app.settings import settings

router = APIRouter(prefix="/api/local-core")


def local_core(request: Request) -> MirrageCore:
    core = getattr(request.app.state, "mirrage_core", None)
    origin = request.headers.get("origin", "")
    if (
        not isinstance(core, MirrageCore)
        or not request.client
        or request.client.host != "127.0.0.1"
        or request.url.hostname != "127.0.0.1"
        or not re.fullmatch(r"http://localhost:[0-9]{1,5}", origin)
        or origin != settings.frontend_url
    ):
        raise HTTPException(404)
    return core


@router.get("/status")
async def core_status(
    response: Response,
    core: MirrageCore = Depends(local_core),
    principal: AuthenticatedPrincipal = Depends(get_optional_principal),
) -> dict[str, object]:
    if (
        principal.authentication_method != "trusted_device"
        or principal.device_type != "mirror"
    ):
        raise HTTPException(403, "A valid mirror credential is required.")
    response.headers["Cache-Control"] = "no-store"
    return core.status()
