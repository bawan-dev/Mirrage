"""Exercise mirror approval through the actual ASGI application and identity store."""

from __future__ import annotations

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from backend.app.services import mirror_pairing
from backend.app.services.identity_store import identity_store
from backend.app.settings import settings

_CONTEXT = "/api/context/daily"
_CALENDAR = "/api/integrations/calendar/events/today"


@pytest.fixture
def enrolled(monkeypatch: pytest.MonkeyPatch) -> dict[str, dict[str, str]]:
    monkeypatch.setattr(settings, "identity_dev_bypass", False)
    monkeypatch.setattr(mirror_pairing, "_challenges", {})
    owner = identity_store.create_user(display_name="Pairing owner", role="owner")
    other = identity_store.create_user(display_name="Another owner", role="owner")

    def device(user, kind: str, trust: str = "trusted") -> dict[str, str]:
        enrollment = identity_store.enroll_device(
            user_public_id=user.public_id,
            display_name=f"{user.display_name} {kind}",
            device_type=kind,
            trust_level=trust,
        )
        return {"Authorization": f"Bearer {enrollment.token}"}

    return {
        "mirror": device(owner, "mirror"),
        "second_mirror": device(owner, "mirror"),
        "phone": device(owner, "phone"),
        "other_phone": device(other, "phone"),
        "limited_phone": device(owner, "phone", "limited"),
        "desktop": device(owner, "desktop"),
    }


def _post(client, action, headers, code=None):
    return client.post(
        f"/api/sessions/mirror/{action}",
        headers=headers,
        json={"code": code} if code is not None else {},
    )


def test_phone_is_required_and_only_requesting_mirror_can_claim(
    client: TestClient, enrolled: dict[str, dict[str, str]]
) -> None:
    mirror = enrolled["mirror"]
    phone = enrolled["phone"]
    assert client.post("/api/sessions", headers=mirror, json={}).status_code == 403
    assert (
        client.post(
            "/api/identity/devices",
            headers=mirror,
            json={
                "user_id": "irrelevant",
                "display_name": "Unauthorized phone",
                "device_type": "phone",
            },
        ).status_code
        == 403
    )
    assert client.get(_CONTEXT, headers=mirror).status_code == 403
    assert client.get(_CALENDAR, headers=mirror).status_code == 403
    assert _post(client, "start", {}).status_code == 401
    assert _post(client, "start", phone).status_code == 403
    started = _post(client, "start", mirror)
    assert started.status_code == 201
    assert started.json()["expires_in_seconds"] == 90
    code = started.json()["code"]

    assert _post(client, "claim", mirror, code).status_code == 409
    assert _post(client, "approve", mirror, code).status_code == 403
    assert _post(client, "approve", enrolled["desktop"], code).status_code == 403
    assert _post(client, "approve", enrolled["limited_phone"], code).status_code == 403
    assert _post(client, "approve", enrolled["other_phone"], code).status_code == 404
    assert _post(client, "approve", phone, code).json() == {"approved": True}
    assert _post(client, "approve", phone, code).status_code == 404
    assert _post(client, "claim", enrolled["second_mirror"], code).status_code == 404
    assert _post(client, "claim", phone, code).status_code == 403

    claimed = _post(client, "claim", mirror, code)
    assert claimed.status_code == 201, claimed.text
    session = claimed.json()["session"]
    assert (
        datetime.fromisoformat(session["expires_at"])
        - datetime.fromisoformat(session["created_at"])
    ).total_seconds() == 300
    unlock = {"X-Mirrage-Human-Session": claimed.json()["token"]}
    assert client.get("/api/identity/me", headers=mirror | unlock).json()[
        "human_session_active"
    ]
    assert client.get("/api/identity/me", headers=phone | unlock).status_code == 401
    assert client.get(_CONTEXT, headers=mirror | unlock).status_code == 200
    assert _post(client, "claim", mirror, code).status_code == 404
    assert (
        client.post("/api/sessions/current/end", headers=mirror | unlock).status_code
        == 200
    )
    assert client.get(_CONTEXT, headers=mirror | unlock).status_code == 401
    assert client.get(_CONTEXT, headers=mirror).status_code == 403


def test_expired_and_replaced_challenges_are_rejected(
    client: TestClient,
    enrolled: dict[str, dict[str, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    time = [100.0]
    monkeypatch.setattr(mirror_pairing, "monotonic", lambda: time[0])
    mirror = enrolled["mirror"]
    phone = enrolled["phone"]
    first = _post(client, "start", mirror).json()["code"]
    second = _post(client, "start", mirror).json()["code"]
    assert _post(client, "approve", phone, first).status_code == 404
    assert _post(client, "approve", phone, second).status_code == 200
    time[0] += 90
    assert _post(client, "approve", phone, second).status_code == 404
    assert _post(client, "claim", mirror, second).status_code == 404


def test_revoked_approver_cannot_release_session(
    client: TestClient, enrolled: dict[str, dict[str, str]]
) -> None:
    mirror = enrolled["mirror"]
    phone = enrolled["phone"]
    code = _post(client, "start", mirror).json()["code"]
    assert _post(client, "approve", phone, code).status_code == 200
    phone_id = client.get("/api/identity/me", headers=phone).json()["device_id"]
    identity_store.revoke_device(phone_id)
    assert _post(client, "claim", mirror, code).status_code == 404
