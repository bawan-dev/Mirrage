"""Single-use startup handoff for a local Household bench mirror.

This returns only the already-enrolled mirror device credential. Private access
still requires a fresh phone-approved or Windows Hello human session.
"""

from __future__ import annotations

import os
import re
import secrets
from dataclasses import dataclass
from threading import Lock
from time import monotonic

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from backend.app.local_voice import is_local_voice_socket

router = APIRouter()
_TTL_SECONDS = 120


@dataclass(frozen=True)
class _Handoff:
    nonce: str
    mirror_token: str
    expires_at: float


class _BootstrapRequest(BaseModel):
    nonce: str = Field(min_length=64, max_length=64, pattern=r"^[a-f0-9]{64}$")


def _from_startup() -> _Handoff | None:
    nonce = os.environ.pop("MIRRAGE_HOUSEHOLD_BOOTSTRAP_NONCE", "")
    token = os.environ.pop("MIRRAGE_HOUSEHOLD_BOOTSTRAP_TOKEN", "")
    if (
        not os.environ.get("MIRRAGE_HOUSEHOLD_DIRECTORY")
        or not re.fullmatch(r"[a-f0-9]{64}", nonce)
        or not re.fullmatch(r"mrg_[a-f0-9]{12}_[A-Za-z0-9_-]{43}", token)
    ):
        return None
    return _Handoff(nonce, token, monotonic() + _TTL_SECONDS)


_handoff = _from_startup()
_guard = Lock()


@router.post("/api/local-household-bootstrap")
def local_household_bootstrap(
    request: Request, payload: _BootstrapRequest, response: Response
) -> dict[str, str]:
    global _handoff
    if not os.environ.get("MIRRAGE_HOUSEHOLD_DIRECTORY") or not is_local_voice_socket(
        request
    ):
        raise HTTPException(404)
    with _guard:
        active = _handoff
        if active is None or active.expires_at <= monotonic():
            _handoff = None
            raise HTTPException(
                410, "This startup link expired. Restart Mirrage Household."
            )
        if not secrets.compare_digest(active.nonce, payload.nonce):
            raise HTTPException(403, "Invalid startup link.")
        _handoff = None
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return {"token": active.mirror_token}
