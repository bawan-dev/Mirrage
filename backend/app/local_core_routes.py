"""Minimal local-only status; no personal context or sensors are exposed."""

# FastAPI dependencies are intentionally declared in parameter defaults.
# ruff: noqa: B008

import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from backend.app.core_conversation import CapabilityResult, CoreTurn
from backend.app.core_memory import MemoryConfirmation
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


def is_mirror(principal: AuthenticatedPrincipal) -> bool:
    return (
        principal.authentication_method == "trusted_device"
        and principal.device_type == "mirror"
    )


@router.get("/status")
async def core_status(
    response: Response,
    core: MirrageCore = Depends(local_core),
    principal: AuthenticatedPrincipal = Depends(get_optional_principal),
) -> dict[str, object]:
    if not is_mirror(principal):
        raise HTTPException(403, "A valid mirror credential is required.")
    response.headers["Cache-Control"] = "no-store"
    return core.status()


class CameraPreference(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool = Field(strict=True)


def mirror_principal(
    principal: AuthenticatedPrincipal = Depends(get_optional_principal),
) -> AuthenticatedPrincipal:
    if not is_mirror(principal):
        raise HTTPException(403, "A valid mirror credential is required.")
    return principal


@router.get("/sight")
async def sight_status(
    response: Response,
    core: MirrageCore = Depends(local_core),
    _principal: AuthenticatedPrincipal = Depends(mirror_principal),
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    return core.sight.status()


@router.post("/sight/preference")
async def sight_preference(
    payload: CameraPreference,
    response: Response,
    core: MirrageCore = Depends(local_core),
    principal: AuthenticatedPrincipal = Depends(mirror_principal),
) -> dict[str, object]:
    if payload.enabled and (
        principal.role != "owner" or not principal.human_session_active
    ):
        raise HTTPException(403, "A verified local owner must enable the camera.")
    response.headers["Cache-Control"] = "no-store"
    if not payload.enabled:
        core.conversation.clear()
    return await core.sight.change(payload.enabled)


@router.post("/turn")
async def conversation_turn(
    payload: CoreTurn,
    response: Response,
    core: MirrageCore = Depends(local_core),
    principal: AuthenticatedPrincipal = Depends(mirror_principal),
) -> list[CapabilityResult]:
    response.headers["Cache-Control"] = "no-store"
    return await core.conversation.respond(payload, principal)


@router.post("/memory/confirm")
async def confirm_memory(
    payload: MemoryConfirmation,
    response: Response,
    core: MirrageCore = Depends(local_core),
    principal: AuthenticatedPrincipal = Depends(mirror_principal),
) -> dict[str, bool]:
    if payload.accept and core.conversation.is_shared():
        raise HTTPException(403, "Cannot save a private fact in a shared view.")
    await run_in_threadpool(core.conversation.memory.confirm, principal, payload)
    response.headers["Cache-Control"] = "no-store"
    return {"saved": payload.accept}


@router.post("/sight/look")
async def sight_look(
    response: Response,
    core: MirrageCore = Depends(local_core),
    _principal: AuthenticatedPrincipal = Depends(mirror_principal),
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    return {"label": await core.sight.look()}


@router.get("/sight/recent")
async def sight_recent(
    response: Response,
    core: MirrageCore = Depends(local_core),
    _principal: AuthenticatedPrincipal = Depends(mirror_principal),
) -> dict[str, str | None]:
    response.headers["Cache-Control"] = "no-store"
    return {"label": core.sight.recall()}
