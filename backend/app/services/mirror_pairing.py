"""Short-lived, process-local approval for a registered mirror's human session."""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from threading import Lock
from time import monotonic

from fastapi import HTTPException
from pydantic import BaseModel, Field

from backend.app.services.identity_models import AuthenticatedPrincipal
from backend.app.services.identity_store import identity_store
from backend.app.services.relationship_models import HumanSessionEnrollmentResponse
from backend.app.services.relationship_store import relationship_store

PAIRING_SECONDS = 90
SESSION_SECONDS = 300
MAX_PENDING = 64


class PairingCode(BaseModel):
    code: str = Field(min_length=12, max_length=12, pattern=r"^[a-f0-9]{12}$")


class PairingChallenge(PairingCode):
    expires_in_seconds: int


@dataclass
class _Challenge:
    user_id: str
    mirror_id: str
    expires_at: float
    approved_phone_id: str | None = None


_lock = Lock()
_challenges: dict[str, _Challenge] = {}


def _device(principal: AuthenticatedPrincipal, kind: str) -> tuple[str, str]:
    if (
        principal.authentication_method != "trusted_device"
        or principal.device_type != kind
        or principal.device_trust_level not in {"trusted", "privileged"}
        or principal.user_id is None
        or principal.device_id is None
    ):
        raise HTTPException(403, f"An enrolled, trusted {kind} is required.")
    return principal.user_id, principal.device_id


def start(principal: AuthenticatedPrincipal) -> PairingChallenge:
    user_id, mirror_id = _device(principal, "mirror")
    with _lock:
        now = monotonic()
        for key, challenge in list(_challenges.items()):
            if challenge.expires_at <= now or challenge.mirror_id == mirror_id:
                del _challenges[key]
        if len(_challenges) >= MAX_PENDING:
            raise HTTPException(429, "Too many pending mirror approvals.")
        code = secrets.token_hex(6)
        while code in _challenges:
            code = secrets.token_hex(6)
        _challenges[code] = _Challenge(user_id, mirror_id, now + PAIRING_SECONDS)
    return PairingChallenge(code=code, expires_in_seconds=PAIRING_SECONDS)


def approve(principal: AuthenticatedPrincipal, code: str) -> None:
    user_id, phone_id = _device(principal, "phone")
    with _lock:
        challenge = _challenges.get(code)
        if (
            challenge is None
            or challenge.expires_at <= monotonic()
            or challenge.user_id != user_id
            or challenge.approved_phone_id is not None
        ):
            raise HTTPException(404, "No matching pending mirror approval.")
        challenge.approved_phone_id = phone_id


def claim(
    principal: AuthenticatedPrincipal, code: str
) -> HumanSessionEnrollmentResponse:
    user_id, mirror_id = _device(principal, "mirror")
    with _lock:
        challenge = _challenges.get(code)
        if (
            challenge is None
            or challenge.expires_at <= monotonic()
            or challenge.user_id != user_id
            or challenge.mirror_id != mirror_id
        ):
            raise HTTPException(404, "No matching pending mirror approval.")
        if challenge.approved_phone_id is None:
            raise HTTPException(409, "Waiting for approval on your phone.")
        phone = identity_store.get_device(challenge.approved_phone_id)
        del _challenges[code]
        if phone.status != "active" or phone.trust_level not in {
            "trusted",
            "privileged",
        }:
            raise HTTPException(404, "No matching pending mirror approval.")
    return relationship_store.create_human_session(user_id, mirror_id, SESSION_SECONDS)
