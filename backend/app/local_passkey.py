"""Optional local-bench WebAuthn for a phone-approved mirror.

No face templates or images are obtained. Disposable runs keep credentials in
memory; Household stores only the public credential and signature counter. The
platform's verification (face or PIN) is required.
"""

from __future__ import annotations

import json
import os
import secrets
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.local_voice import is_local_voice_socket
from backend.app.services.authentication import get_required_principal
from backend.app.services.identity_models import AuthenticatedPrincipal
from backend.app.services.mirror_pairing import SESSION_SECONDS
from backend.app.services.relationship_models import HumanSessionEnrollmentResponse
from backend.app.services.relationship_store import relationship_store

router = APIRouter(prefix="/api/local-passkey")
RP_ID = "localhost"
CHALLENGE_SECONDS = 90
MAX_KEYS = 16
Flow = Literal["register", "unlock"]
Pair = tuple[str, str]
Principal = Annotated[AuthenticatedPrincipal, Depends(get_required_principal)]


@dataclass(frozen=True)
class _Challenge:
    identifier: str
    value: bytes
    expires: float
    origin: str
    enrollment_session: str | None


@dataclass
class _Credential:
    credential_id: bytes
    public_key: bytes
    sign_count: int


class _Finish(BaseModel):
    challenge_id: str = Field(min_length=32, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    credential: dict[str, Any]


_pending: dict[tuple[Pair, Flow], _Challenge] = {}
_credentials: dict[Pair, _Credential] = {}
_guard = Lock()


def _database() -> Path | None:
    directory = os.environ.get("MIRRAGE_HOUSEHOLD_DIRECTORY")
    if not directory:
        return None
    path = Path(directory) / "passkeys.sqlite3"
    if not path.is_absolute() or not path.parent.is_dir() or path.is_symlink():
        raise HTTPException(503, "The Household passkey store is unavailable.")
    return path


@contextmanager
def _passkey_db(path: Path):
    try:
        with closing(sqlite3.connect(path, timeout=3)) as connection, connection:
            connection.execute(
                """CREATE TABLE IF NOT EXISTS local_passkeys (
                user_id TEXT NOT NULL,
                device_id TEXT NOT NULL,
                credential_id BLOB NOT NULL,
                public_key BLOB NOT NULL,
                sign_count INTEGER NOT NULL CHECK(sign_count >= 0),
                PRIMARY KEY (user_id, device_id)
                )"""
            )
            yield connection
    except sqlite3.Error as exc:
        raise HTTPException(503, "The Household passkey store is unavailable.") from exc


def _lookup(pair: Pair) -> _Credential | None:
    path = _database()
    if path is None:
        return _credentials.get(pair)
    with _passkey_db(path) as connection:
        row = connection.execute(
            """SELECT credential_id, public_key, sign_count FROM local_passkeys
               WHERE user_id = ? AND device_id = ?""",
            pair,
        ).fetchone()
    return _Credential(*row) if row is not None else None


def _count() -> int:
    path = _database()
    if path is None:
        return len(_credentials)
    with _passkey_db(path) as connection:
        return connection.execute("SELECT COUNT(*) FROM local_passkeys").fetchone()[0]


def _register(pair: Pair, credential: _Credential) -> None:
    path = _database()
    if path is None:
        _credentials[pair] = credential
        return
    with _passkey_db(path) as connection:
        connection.execute(
            """INSERT INTO local_passkeys
               (user_id, device_id, credential_id, public_key, sign_count)
               VALUES (?, ?, ?, ?, ?)""",
            (
                *pair,
                credential.credential_id,
                credential.public_key,
                credential.sign_count,
            ),
        )


def _record_counter(pair: Pair, credential: _Credential, new_count: int) -> None:
    path = _database()
    if path is None:
        credential.sign_count = new_count
        return
    with _passkey_db(path) as connection:
        result = connection.execute(
            """UPDATE local_passkeys SET sign_count = ?
               WHERE user_id = ? AND device_id = ? AND sign_count = ?
                     AND credential_id = ? AND public_key = ?""",
            (
                new_count,
                *pair,
                credential.sign_count,
                credential.credential_id,
                credential.public_key,
            ),
        )
        if result.rowcount != 1:
            raise HTTPException(409, "Restart Windows Hello verification.")


def _library():
    try:
        import webauthn
    except ImportError as exc:
        raise HTTPException(503, "Local passkey support is not installed.") from exc
    return webauthn


def _approved_origin(request: Request) -> str:
    origin = request.headers.get("origin", "")
    if not is_local_voice_socket(request):
        raise HTTPException(404)
    parsed = urlsplit(origin)
    if (
        parsed.hostname != RP_ID
        or parsed.scheme not in {"http", "https"}
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username is not None
    ):
        raise HTTPException(404)
    return origin


def _mirror(principal: AuthenticatedPrincipal, flow: Flow = "unlock") -> Pair:
    if (
        principal.authentication_method != "trusted_device"
        or principal.role != "owner"
        or principal.device_type != "mirror"
        or principal.device_trust_level not in {"trusted", "privileged"}
        or not principal.user_id
        or not principal.device_id
    ):
        raise HTTPException(403, "An enrolled owner mirror is required.")
    if flow == "register" and (
        not principal.human_session_active or not principal.human_session_id
    ):
        raise HTTPException(
            403, "Approve on your phone before setting up Windows Hello."
        )
    return principal.user_id, principal.device_id


def _issue(pair: Pair, flow: Flow, origin: str, session_id: str | None = None):
    now = monotonic()
    for key in [key for key, value in _pending.items() if value.expires <= now]:
        del _pending[key]
    if (pair, flow) not in _pending and len(_pending) >= MAX_KEYS:
        raise HTTPException(429, "Too many pending passkey requests.")
    challenge = _Challenge(
        secrets.token_urlsafe(24),
        secrets.token_bytes(32),
        now + CHALLENGE_SECONDS,
        origin,
        session_id,
    )
    _pending[pair, flow] = challenge
    return challenge


def _take(
    pair: Pair,
    flow: Flow,
    supplied: _Finish,
    origin: str,
    session_id: str | None = None,
):
    challenge = _pending.get((pair, flow))
    if challenge is None or not secrets.compare_digest(
        challenge.identifier, supplied.challenge_id
    ):
        raise HTTPException(409, "Start a new passkey request.")
    del _pending[pair, flow]
    if (
        challenge.expires <= monotonic()
        or challenge.origin != origin
        or challenge.enrollment_session != session_id
    ):
        raise HTTPException(409, "Start a new passkey request.")
    if len(json.dumps(supplied.credential)) > 65536:
        raise HTTPException(400, "Invalid passkey response.")
    return challenge


def _reject_embedded(library, credential: dict[str, Any]) -> None:
    data = json.loads(
        library.base64url_to_bytes(credential["response"]["clientDataJSON"])
    )
    if not isinstance(data, dict) or data.get("crossOrigin", False) is not False:
        raise ValueError("embedded passkey ceremony")
    if "topOrigin" in data:
        raise ValueError("unexpected top-level origin")


@router.post("/status")
def local_passkey_status(
    request: Request,
    principal: Principal,
):
    _approved_origin(request)
    pair = _mirror(principal)
    _library()
    with _guard:
        return {"registered": _lookup(pair) is not None}


@router.post("/register/start")
def start_registration(
    request: Request,
    principal: Principal,
):
    origin = _approved_origin(request)
    pair = _mirror(principal, "register")
    library = _library()
    from webauthn.helpers.structs import (
        AuthenticatorAttachment,
        AuthenticatorSelectionCriteria,
        ResidentKeyRequirement,
        UserVerificationRequirement,
    )

    with _guard:
        if _lookup(pair) is not None:
            raise HTTPException(409, "A passkey is already registered for this mirror.")
        if _count() >= MAX_KEYS:
            raise HTTPException(429, "Too many registered bench passkeys.")
        challenge = _issue(pair, "register", origin, principal.human_session_id)
    options = library.generate_registration_options(
        rp_id=RP_ID,
        rp_name="Mirrage Windows test",
        user_id=pair[0].encode(),
        user_name=pair[0],
        user_display_name=principal.display_name,
        challenge=challenge.value,
        timeout=CHALLENGE_SECONDS * 1000,
        authenticator_selection=AuthenticatorSelectionCriteria(
            authenticator_attachment=AuthenticatorAttachment.PLATFORM,
            resident_key=ResidentKeyRequirement.DISCOURAGED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    return {
        "challenge_id": challenge.identifier,
        "public_key": json.loads(library.options_to_json(options)),
    }


@router.post("/register/finish")
def finish_registration(
    request: Request,
    response: _Finish,
    principal: Principal,
):
    origin = _approved_origin(request)
    pair = _mirror(principal, "register")
    library = _library()
    from webauthn.helpers.exceptions import WebAuthnException
    from webauthn.helpers.structs import CredentialDeviceType

    with _guard:
        challenge = _take(
            pair, "register", response, origin, principal.human_session_id
        )
        if _lookup(pair) is not None or _count() >= MAX_KEYS:
            raise HTTPException(409, "Cannot register another test passkey.")
        try:
            _reject_embedded(library, response.credential)
            verified = library.verify_registration_response(
                credential=response.credential,
                expected_challenge=challenge.value,
                expected_rp_id=RP_ID,
                expected_origin=origin,
                require_user_presence=True,
                require_user_verification=True,
            )
        except (WebAuthnException, ValueError, TypeError, KeyError) as exc:
            raise HTTPException(
                403, "Passkey enrollment could not be verified."
            ) from exc
        if verified.credential_device_type != CredentialDeviceType.SINGLE_DEVICE:
            raise HTTPException(
                403, "Choose the passkey stored on this Windows device."
            )
        _register(
            pair,
            _Credential(
                verified.credential_id,
                verified.credential_public_key,
                verified.sign_count,
            ),
        )
    return {"registered": True}


@router.post("/unlock/start")
def start_unlock(
    request: Request,
    principal: Principal,
):
    origin = _approved_origin(request)
    pair = _mirror(principal)
    library = _library()
    from webauthn.helpers.structs import (
        AuthenticatorTransport,
        PublicKeyCredentialDescriptor,
        UserVerificationRequirement,
    )

    with _guard:
        credential = _lookup(pair)
        if credential is None:
            raise HTTPException(409, "Set up Windows Hello after phone approval first.")
        challenge = _issue(pair, "unlock", origin)
    options = library.generate_authentication_options(
        rp_id=RP_ID,
        challenge=challenge.value,
        timeout=CHALLENGE_SECONDS * 1000,
        allow_credentials=[
            PublicKeyCredentialDescriptor(
                id=credential.credential_id,
                transports=[AuthenticatorTransport.INTERNAL],
            )
        ],
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return {
        "challenge_id": challenge.identifier,
        "public_key": json.loads(library.options_to_json(options)),
    }


@router.post("/unlock/finish", response_model=HumanSessionEnrollmentResponse)
def finish_unlock(
    request: Request,
    response: _Finish,
    principal: Principal,
):
    origin = _approved_origin(request)
    pair = _mirror(principal)
    library = _library()
    from webauthn.helpers import parse_authentication_credential_json
    from webauthn.helpers.exceptions import WebAuthnException
    from webauthn.helpers.structs import CredentialDeviceType

    with _guard:
        challenge = _take(pair, "unlock", response, origin)
        credential = _lookup(pair)
        if credential is None:
            raise HTTPException(409, "Set up Windows Hello after phone approval first.")
        try:
            _reject_embedded(library, response.credential)
            parsed = parse_authentication_credential_json(response.credential)
            if not secrets.compare_digest(parsed.raw_id, credential.credential_id):
                raise ValueError("wrong credential")
            if parsed.response.user_handle not in {None, pair[0].encode()}:
                raise ValueError("wrong owner")
            verified = library.verify_authentication_response(
                credential=parsed,
                expected_challenge=challenge.value,
                expected_rp_id=RP_ID,
                expected_origin=origin,
                credential_public_key=credential.public_key,
                credential_current_sign_count=credential.sign_count,
                require_user_verification=True,
            )
        except (WebAuthnException, ValueError, TypeError, KeyError) as exc:
            raise HTTPException(
                403, "Windows Hello verification did not succeed."
            ) from exc
        if verified.credential_device_type != CredentialDeviceType.SINGLE_DEVICE:
            raise HTTPException(403, "The passkey must stay on this Windows device.")
        _record_counter(pair, credential, verified.new_sign_count)
    return relationship_store.create_human_session(*pair, SESSION_SECONDS)
