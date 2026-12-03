from __future__ import annotations

import base64
import hashlib
import json

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from backend.app import local_passkey as passkey
from backend.app.services.authentication import get_required_principal
from backend.app.services.identity_models import AuthenticatedPrincipal

pytest.importorskip("webauthn")

from cbor2 import dumps as cbor  # noqa: E402
from cryptography.hazmat.primitives import hashes  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402

ORIGIN = "http://localhost:8779"
OWNER = "test-owner"
CREDENTIAL = b"synthetic-test-credential"
API = "/api/local-passkey"


def encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _principal(request: Request):
    kind = request.headers.get("authorization")
    if kind is None:
        raise HTTPException(401)
    return AuthenticatedPrincipal(
        user_id=OWNER,
        display_name="Test Owner",
        role="owner",
        device_id="other" if kind == "Bearer other" else "mirror",
        authentication_method="trusted_device",
        assurance_level="trusted_device",
        correlation_id="test",
        device_trust_level="trusted",
        device_type="mirror",
        human_session_id=request.headers.get("x-mirrage-human-session"),
        human_session_active=bool(request.headers.get("x-mirrage-human-session")),
    )


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", ORIGIN)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "test-only")
    monkeypatch.setattr(passkey, "_pending", {})
    monkeypatch.setattr(passkey, "_credentials", {})
    app = FastAPI()
    app.include_router(passkey.router)
    app.dependency_overrides[get_required_principal] = _principal
    with TestClient(
        app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000)
    ) as client:
        yield client


def headers(*, approved=False, token="mirror", origin=ORIGIN):
    result = {"Origin": origin, "Authorization": "Bearer " + token}
    if approved:
        result["X-Mirrage-Human-Session"] = "phone-approved"
    return result


def client_data(options, ceremony, origin):
    return json.dumps(
        {
            "type": "webauthn." + ceremony,
            "origin": origin,
            "challenge": options["public_key"]["challenge"],
            "crossOrigin": False,
        }
    ).encode()


def auth_data(flags, count, rp=passkey.RP_ID):
    return (
        hashlib.sha256(rp.encode()).digest() + bytes([flags]) + count.to_bytes(4, "big")
    )


def registration(key, options):
    public = key.public_key().public_numbers()
    cose = cbor(
        {
            1: 2,
            3: -7,
            -1: 1,
            -2: public.x.to_bytes(32, "big"),
            -3: public.y.to_bytes(32, "big"),
        }
    )
    data = auth_data(0x45, 0) + bytes(16) + len(CREDENTIAL).to_bytes(2, "big")
    return {
        "challenge_id": options["challenge_id"],
        "credential": {
            "id": encode(CREDENTIAL),
            "rawId": encode(CREDENTIAL),
            "type": "public-key",
            "response": {
                "clientDataJSON": encode(client_data(options, "create", ORIGIN)),
                "attestationObject": encode(
                    cbor(
                        {
                            "fmt": "none",
                            "attStmt": {},
                            "authData": data + CREDENTIAL + cose,
                        }
                    )
                ),
            },
        },
    }


def assertion(key, options, *, flags=0x05, origin=ORIGIN, rp=passkey.RP_ID):
    client = client_data(options, "get", origin)
    data = auth_data(flags, 1, rp)
    signature = key.sign(
        data + hashlib.sha256(client).digest(), ec.ECDSA(hashes.SHA256())
    )
    return {
        "challenge_id": options["challenge_id"],
        "credential": {
            "id": encode(CREDENTIAL),
            "rawId": encode(CREDENTIAL),
            "type": "public-key",
            "response": {
                "clientDataJSON": encode(client),
                "authenticatorData": encode(data),
                "signature": encode(signature),
                "userHandle": encode(OWNER.encode()),
            },
        },
    }


@pytest.fixture
def key(client):
    key = ec.generate_private_key(ec.SECP256R1())
    start = client.post(API + "/register/start", headers=headers(approved=True))
    assert start.status_code == 200, start.text
    options = start.json()
    assert (
        options["public_key"]["authenticatorSelection"]["userVerification"]
        == "required"
    )
    result = client.post(
        API + "/register/finish",
        headers=headers(approved=True),
        json=registration(key, options),
    )
    assert result.status_code == 200, result.text
    return key


def test_registration_requires_approved_owner_and_origin(client):
    assert (
        client.post(API + "/register/start", headers={"Origin": ORIGIN}).status_code
        == 401
    )
    assert client.post(API + "/register/start", headers=headers()).status_code == 403
    wrong = headers(approved=True, origin="http://localhost:9999")
    assert client.post(API + "/register/start", headers=wrong).status_code == 404


def test_verified_assertion_mints_one_session(client, key, monkeypatch):
    mints = []

    def mint(*args):
        mints.append(args)
        return {
            "token": "synthetic-test-session",
            "session": {
                "public_id": "example",
                "user_id": OWNER,
                "device_id": "mirror",
                "status": "active",
                "created_at": "2026-12-03T20:00:00Z",
                "expires_at": "2026-12-03T20:05:00Z",
                "ended_at": None,
                "last_seen_at": "2026-12-03T20:00:00Z",
            },
        }

    monkeypatch.setattr(passkey.relationship_store, "create_human_session", mint)
    options = client.post(API + "/unlock/start", headers=headers()).json()
    assert options["public_key"]["userVerification"] == "required"
    request = assertion(key, options)
    response = client.post(API + "/unlock/finish", headers=headers(), json=request)
    assert response.status_code == 200, response.text
    assert response.json()["token"] == "synthetic-test-session"
    assert (
        client.post(API + "/unlock/finish", headers=headers(), json=request).status_code
        == 409
    )
    assert mints == [(OWNER, "mirror", passkey.SESSION_SECONDS)]


@pytest.mark.parametrize(
    "options",
    [
        {"flags": 0x01},
        {"flags": 0x04},
        {"flags": 0x0D},
        {"origin": "http://localhost:9999"},
        {"rp": "notlocalhost"},
    ],
)
def test_invalid_signed_assertions_do_not_mint(client, key, options):
    start = client.post(API + "/unlock/start", headers=headers()).json()
    req = assertion(key, start, **options)
    assert (
        client.post(API + "/unlock/finish", headers=headers(), json=req).status_code
        == 403
    )
    assert (
        client.post(API + "/unlock/finish", headers=headers(), json=req).status_code
        == 409
    )


def test_expired_and_other_mirror_assertions_are_rejected(client, key, monkeypatch):
    start = client.post(API + "/unlock/start", headers=headers()).json()
    req = assertion(key, start)
    assert (
        client.post(
            API + "/unlock/finish", headers=headers(token="other"), json=req
        ).status_code
        == 409
    )
    later = passkey.monotonic() + passkey.CHALLENGE_SECONDS + 1
    monkeypatch.setattr(passkey, "monotonic", lambda: later)
    assert (
        client.post(API + "/unlock/finish", headers=headers(), json=req).status_code
        == 409
    )


def test_real_identity_phone_first_then_passkey_and_lock(monkeypatch):
    from backend.app.main import app
    from backend.app.services.identity_store import identity_store
    from backend.app.settings import settings

    monkeypatch.setattr(settings, "identity_dev_bypass", False)
    monkeypatch.setattr(passkey, "_pending", {})
    monkeypatch.setattr(passkey, "_credentials", {})
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", ORIGIN)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "test-only")
    owner = identity_store.create_user(display_name="Passkey fixture", role="owner")
    mirror = identity_store.enroll_device(
        user_public_id=owner.public_id,
        display_name="Synthetic mirror",
        device_type="mirror",
        trust_level="trusted",
    )
    phone = identity_store.enroll_device(
        user_public_id=owner.public_id,
        display_name="Synthetic phone",
        device_type="phone",
        trust_level="trusted",
    )
    device_headers = headers(token=mirror.token)
    phone_headers = headers(token=phone.token)
    session_header = "X-Mirrage-Human-Session"
    key = ec.generate_private_key(ec.SECP256R1())
    with TestClient(
        app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000)
    ) as client:
        assert (
            client.post(API + "/register/start", headers=device_headers).status_code
            == 403
        )
        start = client.post(
            "/api/sessions/mirror/start", headers=device_headers, json={}
        )
        approval = {"code": start.json()["code"]}
        assert (
            client.post(
                "/api/sessions/mirror/approve",
                headers=phone_headers,
                json=approval,
            ).status_code
            == 200
        )
        claim = client.post(
            "/api/sessions/mirror/claim", headers=device_headers, json=approval
        )
        assert claim.status_code == 201
        human_headers = device_headers | {session_header: claim.json()["token"]}
        options = client.post(API + "/register/start", headers=human_headers).json()
        assert (
            client.post(
                API + "/register/finish",
                headers=human_headers,
                json=registration(key, options),
            ).status_code
            == 200
        )
        assert (
            client.post("/api/sessions/current/end", headers=human_headers).status_code
            == 200
        )
        assert (
            client.get("/api/context/daily", headers=device_headers).status_code == 403
        )
        unlock = client.post(API + "/unlock/start", headers=device_headers).json()
        signed = assertion(key, unlock)
        signed["credential"]["response"]["userHandle"] = encode(
            owner.public_id.encode()
        )
        result = client.post(
            API + "/unlock/finish", headers=device_headers, json=signed
        )
        assert result.status_code == 200, result.text
        human_headers = device_headers | {session_header: result.json()["token"]}
        assert (
            client.get("/api/context/daily", headers=human_headers).status_code == 200
        )
        assert (
            client.post("/api/sessions/current/end", headers=human_headers).status_code
            == 200
        )
        assert (
            client.get("/api/context/daily", headers=human_headers).status_code == 401
        )


def test_household_store_does_not_import_disposable_credentials(
    client, key, monkeypatch, tmp_path
):
    assert client.post(API + "/status", headers=headers()).json() == {
        "registered": True
    }
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_DIRECTORY", str(tmp_path))
    assert client.post(API + "/status", headers=headers()).json() == {
        "registered": False
    }

    start = client.post(API + "/register/start", headers=headers(approved=True)).json()
    registered = client.post(
        API + "/register/finish",
        headers=headers(approved=True),
        json=registration(key, start),
    )
    assert registered.status_code == 200
    assert (tmp_path / "passkeys.sqlite3").is_file()
    monkeypatch.setattr(passkey, "_credentials", {})
    monkeypatch.setattr(passkey, "_pending", {})
    assert client.post(API + "/status", headers=headers()).json() == {
        "registered": True
    }
    assert client.post(API + "/status", headers=headers(token="other")).json() == {
        "registered": False
    }

    def session(*_):
        return {
            "token": "synthetic-test-session",
            "session": {
                "public_id": "example",
                "user_id": OWNER,
                "device_id": "mirror",
                "status": "active",
                "created_at": "2026-12-03T20:00:00Z",
                "expires_at": "2026-12-03T20:05:00Z",
                "ended_at": None,
                "last_seen_at": "2026-12-03T20:00:00Z",
            },
        }

    monkeypatch.setattr(passkey.relationship_store, "create_human_session", session)
    options = client.post(API + "/unlock/start", headers=headers()).json()
    unlocked = client.post(
        API + "/unlock/finish", headers=headers(), json=assertion(key, options)
    )
    assert unlocked.status_code == 200
    monkeypatch.setattr(passkey, "_pending", {})
    options = client.post(API + "/unlock/start", headers=headers()).json()
    assert (
        client.post(
            API + "/unlock/finish", headers=headers(), json=assertion(key, options)
        ).status_code
        == 403
    )  # Even a fresh, valid signature cannot reuse its nonzero counter.
