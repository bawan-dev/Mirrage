"""Core lifecycle, backpressure, and actual route authentication."""

import asyncio
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.mirrage_core import CoreSettings, HealthEvent, MirrageCore
from backend.app.services.identity_store import identity_store
from backend.app.settings import settings


def test_core_is_opt_in(tmp_path):
    assert CoreSettings.from_env({}) is None
    assert CoreSettings.from_env({"MIRRAGE_CORE_ENABLED": "false"}) is None
    assert CoreSettings.from_env(
        {
            "MIRRAGE_CORE_ENABLED": "true",
            "MIRRAGE_CORE_DIRECTORY": str(tmp_path),
            "MIRRAGE_HOUSEHOLD_DIRECTORY": str(tmp_path),
            "MIRRAGE_AI_PROVIDER": "stub",
            "MIRRAGE_AI_MODEL": "must-not-be-enabled",
        }
    ) == CoreSettings(tmp_path, None)


def test_local_probe_recovers_without_restarting_core(tmp_path):
    async def run():
        attempts = 0

        async def probe():
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise RuntimeError("private provider details")
            return True

        core = MirrageCore(
            CoreSettings(tmp_path, "offline-model"), model_probe=probe, interval=0.01
        )
        core.start()
        began = core.status()["started_at"]
        try:
            async with asyncio.timeout(2):
                while core.status()["services"]["local_ai"] != "unavailable":
                    await asyncio.sleep(0)
                while core.status()["services"]["local_ai"] != "ready":
                    await asyncio.sleep(0)
            assert core.status()["started_at"] == began
            assert core.status()["services"]["camera"] == "off"
        finally:
            await core.stop()
        assert core.status()["state"] == "stopped"

    asyncio.run(run())


def test_queue_rejects_old_events_and_backpressures(tmp_path):
    async def run():
        core = MirrageCore(CoreSettings(tmp_path, None), capacity=1)
        core.start()
        old = HealthEvent(
            "camera", "ready", observed_at=datetime.now(UTC) - timedelta(minutes=1)
        )
        assert not core.publish(old)
        assert core.publish(HealthEvent("camera", "off"))
        assert not core.publish(HealthEvent("microphone", "off"))
        assert core.status()["dropped_health_events"] == 1
        await core.stop()
        assert not core.publish(HealthEvent("camera", "off"))

    asyncio.run(run())


def test_core_status_is_local_and_needs_a_real_mirror(tmp_path, monkeypatch):
    origin = "http://localhost:8819"
    monkeypatch.setattr(settings, "frontend_url", origin)
    monkeypatch.setenv("MIRRAGE_CORE_ENABLED", "true")
    monkeypatch.setenv("MIRRAGE_CORE_DIRECTORY", str(tmp_path))
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_DIRECTORY", str(tmp_path))
    monkeypatch.setenv("MIRRAGE_AI_PROVIDER", "stub")
    identity_store.initialize()
    owner = identity_store.create_user(display_name="Fictional owner", role="owner")
    mirror = identity_store.enroll_device(
        user_public_id=owner.public_id,
        display_name="Fictional mirror",
        device_type="mirror",
        trust_level="trusted",
    )
    phone = identity_store.enroll_device(
        user_public_id=owner.public_id,
        display_name="Fictional phone",
        device_type="phone",
        trust_level="trusted",
    )
    path = "/api/local-core/status"
    with TestClient(
        app, base_url="http://127.0.0.1:8818", client=("127.0.0.1", 1234)
    ) as client:
        headers = {"Origin": origin, "Authorization": f"Bearer {mirror.token}"}
        first = client.get(path, headers=headers)
        assert first.status_code == 200
        assert first.headers["cache-control"] == "no-store"
        assert first.json()["state"] == "running"
        assert first.json()["services"] == {
            "camera": "off",
            "microphone": "off",
            "local_ai": "off",
        }
        assert (
            client.get(path, headers=headers).json()["started_at"]
            == first.json()["started_at"]
        )
        assert client.get(path, headers={"Origin": origin}).status_code == 403
        assert (
            client.get(
                path, headers={**headers, "Authorization": f"Bearer {phone.token}"}
            ).status_code
            == 403
        )
        assert (
            client.get(
                path, headers={**headers, "Origin": "https://example.org"}
            ).status_code
            == 404
        )
        assert (
            client.get("http://example.org" + path, headers=headers).status_code == 404
        )
        sight = "/api/local-core/sight"
        assert client.get(sight, headers=headers).json()["state"] == "off"
        assert client.get(sight, headers={"Origin": origin}).status_code == 403
        assert client.post(sight + "/look", headers=headers).status_code == 409
        assert client.get(sight + "/recent", headers=headers).json() == {"label": None}
        assert (
            client.post(
                sight + "/preference", headers=headers, json={"enabled": True}
            ).status_code
            == 403
        )
        assert (
            client.post(
                sight + "/preference", headers=headers, json={"enabled": False}
            ).json()["enabled"]
            is False
        )
    monkeypatch.setenv("MIRRAGE_CORE_ENABLED", "false")
    with TestClient(
        app, base_url="http://127.0.0.1:8818", client=("127.0.0.1", 1234)
    ) as client:
        assert client.get(path, headers=headers).status_code == 404
