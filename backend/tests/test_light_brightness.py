"""Light dimming contract through the actual API with fake Home Assistant."""

import httpx
import pytest

from backend.app.services.home_assistant import HomeAssistantClient
from backend.app.services.identity_store import identity_store
from backend.app.services.relationship_store import relationship_store
from backend.app.services.smart_home import smart_home_service
from backend.app.settings import settings

ROUTE = "/api/smart-home/entities/light.accent/brightness"


@pytest.fixture
def fake_home_assistant(monkeypatch: pytest.MonkeyPatch):
    payload = {
        "entity_id": "light.accent",
        "state": "off",
        "attributes": {
            "friendly_name": "Accent",
            "supported_color_modes": ["brightness"],
        },
    }
    reads_and_writes = []
    behavior = {"apply": True, "readback_failed": False}

    def request(method, url, *, headers, json, timeout):
        route = url.removeprefix("https://ha.example.test")
        assert headers == {"Authorization": "Bearer fake-secret"}
        reads_and_writes.append((method, route, json))
        req = httpx.Request(method, url)
        if method == "GET" and route == "/api/states/light.accent":
            if behavior["readback_failed"] and any(
                call[0] == "POST" for call in reads_and_writes
            ):
                return httpx.Response(503, request=req)
            return httpx.Response(200, json=payload, request=req)
        if method == "POST" and route == "/api/services/light/turn_on":
            if behavior["apply"]:
                payload["state"] = "on"
                payload["attributes"]["brightness"] = round(
                    json["brightness_pct"] * 255 / 100
                )
            return httpx.Response(200, json=[], request=req)
        pytest.fail(f"Unexpected fake request: {method} {route}")

    monkeypatch.setattr(settings, "smart_home_enabled", True)
    monkeypatch.setattr(settings, "home_assistant_enabled", True)
    monkeypatch.setattr(
        smart_home_service,
        "provider",
        HomeAssistantClient(base_url="https://ha.example.test", token="fake-secret"),
    )
    monkeypatch.setattr(httpx, "request", request)
    return payload, reads_and_writes, behavior


def device_headers(*, role="owner", session=True):
    user = identity_store.create_user(
        display_name="Test person", role=role, household_member=True
    )
    enrollment = identity_store.enroll_device(
        user_public_id=user.public_id,
        display_name="Test Mirror",
        device_type="mirror",
        trust_level="trusted",
    )
    headers = {"Authorization": f"Bearer {enrollment.token}"}
    if session:
        # Seed a session in the test DB; the phone pairing flow has its own tests.
        active = relationship_store.create_human_session(
            user.public_id, enrollment.device.public_id
        )
        headers["X-Mirrage-Human-Session"] = active.token
    return headers


@pytest.mark.parametrize("level", [1, 35, 100])
def test_dimming_reads_and_verifies_provider_state(client, fake_home_assistant, level):
    _, calls, _ = fake_home_assistant
    response = client.post(
        ROUTE, headers=device_headers(), json={"brightness_pct": level}
    )
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["entity"]["brightness_pct"] == level
    assert response.json()["entity"]["state"] == "on"
    assert calls == [
        ("GET", "/api/states/light.accent", None),
        (
            "POST",
            "/api/services/light/turn_on",
            {"entity_id": "light.accent", "brightness_pct": level},
        ),
        ("GET", "/api/states/light.accent", None),
    ]
    audit, _ = identity_store.list_audit_events(event_type="smart_home_control_result")
    assert any(
        event.action == "set_brightness" and event.result == "success"
        for event in audit
    )


@pytest.mark.parametrize("value", [0, 101, True, 30.0, 22.5, "35", None])
def test_dimming_rejects_loose_or_unsafe_values(client, fake_home_assistant, value):
    _, calls, _ = fake_home_assistant
    response = client.post(
        ROUTE, headers=device_headers(), json={"brightness_pct": value}
    )
    assert response.status_code == 422
    assert calls == []


def test_mirror_guest_and_development_bypass_cannot_dim(
    client, fake_home_assistant, monkeypatch
):
    _, calls, _ = fake_home_assistant
    body = {"brightness_pct": 35}
    owner_no_session = device_headers(session=False)
    assert client.post(ROUTE, headers=owner_no_session, json=body).status_code == 403
    guest = device_headers(role="guest", session=False)
    assert client.post(ROUTE, headers=guest, json=body).status_code == 403
    assert client.post(ROUTE, json=body).status_code == 403
    monkeypatch.setattr(settings, "identity_dev_bypass", False)
    assert client.post(ROUTE, json=body).status_code == 401
    assert calls == []


def test_onoff_light_and_switch_cannot_dim(client, fake_home_assistant):
    payload, calls, _ = fake_home_assistant
    headers = device_headers()
    body = {"brightness_pct": 35}
    payload["attributes"]["supported_color_modes"] = ["onoff"]
    assert client.post(ROUTE, headers=headers, json=body).status_code == 403
    assert (
        client.post(
            ROUTE.replace("light.", "switch."), headers=headers, json=body
        ).status_code
        == 403
    )
    assert calls == [("GET", "/api/states/light.accent", None)]


@pytest.mark.parametrize("readback_failed", [False, True])
def test_accepted_but_unseen_level_is_not_success(
    client, fake_home_assistant, readback_failed
):
    _, calls, behavior = fake_home_assistant
    behavior.update(apply=False, readback_failed=readback_failed)
    response = client.post(ROUTE, headers=device_headers(), json={"brightness_pct": 35})
    assert response.status_code == 200
    assert response.json()["status"] == "unconfirmed"
    assert sum(call[0] == "POST" for call in calls) == 1
    audit, _ = identity_store.list_audit_events(event_type="smart_home_control_result")
    assert audit[0].result == "unconfirmed"
