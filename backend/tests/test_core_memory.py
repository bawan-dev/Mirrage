import sqlite3
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.local_core_routes import router
from backend.app.local_household import router as household_router
from backend.app.mirrage_core import CoreSettings, MirrageCore
from backend.app.services.identity_store import identity_store
from backend.app.services.relationship_store import relationship_store
from backend.app.settings import settings
from backend.app.voice_receipt import issue


def test_memory_recall_consent_proposals_and_restart(tmp_path, monkeypatch):
    origin = "http://localhost:8819"
    monkeypatch.setattr(settings, "frontend_url", origin)
    monkeypatch.setattr(settings, "identity_dev_bypass", False)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", origin)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "fixture")
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_DIRECTORY", str(tmp_path))
    identity_store.initialize()

    def person(name, role):
        user = identity_store.create_user(
            display_name=name, role=role, household_member=True
        )
        device = identity_store.enroll_device(
            user_public_id=user.public_id,
            display_name="Fixture mirror",
            device_type="mirror",
            trust_level="trusted",
        )
        opened = relationship_store.create_human_session(
            user.public_id, device.device.public_id
        )
        headers = {"Origin": origin, "Authorization": f"Bearer {device.token}"}
        return user, device, opened, headers

    owner, device, original, locked = person("Test owner", "owner")
    _, _, family_session, family_locked = person("Other resident", "family")
    verified = locked | {"X-Mirrage-Human-Session": original.token}
    family = family_locked | {"X-Mirrage-Human-Session": family_session.token}
    app = FastAPI()
    app.include_router(router)
    app.include_router(household_router)
    core_settings = CoreSettings(tmp_path, None)
    app.state.mirrage_core = MirrageCore(core_settings)
    conversation = str(uuid4())
    with TestClient(
        app, base_url="http://127.0.0.1:8818", client=("127.0.0.1", 1234)
    ) as client:

        def turn(message, headers=verified, receipt=None):
            response = client.post(
                "/api/local-core/turn",
                headers=headers,
                json={
                    "message": message,
                    "source": "voice",
                    "conversation_id": conversation,
                    "voice_receipt": receipt,
                },
            )
            assert response.status_code == 200
            return response.json()[0]

        def confirm(proposal, headers=verified, *, accept=True, scope=conversation):
            return client.post(
                "/api/local-core/memory/confirm",
                headers=headers,
                json={
                    "proposal_id": proposal["id"],
                    "conversation_id": scope,
                    "accept": accept,
                },
            )

        def consent(enabled, headers=verified):
            return client.post(
                "/api/local-household/consent",
                headers=headers,
                json={"enabled": enabled},
            )

        clean = "I like my coffee black"
        assert turn(clean, receipt=issue(clean, 0.99))["status"] == "denied"
        assert consent(True).status_code == 200
        assert (
            turn(clean, headers=locked, receipt=issue(clean, 0.99))["status"]
            == "denied"
        )
        proof = issue(clean, 0.98)
        assert turn(clean, receipt=proof)["display"] == "I saved that preference."
        read = turn("How should you make my coffee?")
        assert read["display"] == "Coffee preference: black"
        assert "black" not in read["spoken"]
        assert read["memories"][0]["source"] == "voice"
        assert read["memories"][0]["confidence"] == 0.98
        assert read["memories"][0]["confirmed"] is False
        assert not turn("How do I take my coffee?", locked)["memories"]
        assert consent(True, family).status_code == 200
        assert not turn("How do I take my coffee?", family)["memories"]
        assert not turn("Can you recall my medical history?")["memories"]

        app.state.mirrage_core = MirrageCore(core_settings)
        assert (
            turn("What do you remember about that?")["memories"][0]["value"] == "black"
        )
        contradiction = "I like my coffee with milk"
        proposed = turn(contradiction, receipt=issue(contradiction, 0.99))["proposal"]
        assert proposed["value"] == "with milk"
        assert confirm(proposed, family).status_code == 404
        assert confirm(proposed, scope=str(uuid4())).status_code == 404
        second = relationship_store.create_human_session(
            owner.public_id, device.device.public_id
        )
        other_session = locked | {"X-Mirrage-Human-Session": second.token}
        assert confirm(proposed, other_session).status_code == 404
        assert turn("How do I take my coffee?")["memories"][0]["value"] == "black"
        assert confirm(proposed).json() == {"saved": True}
        assert confirm(proposed).status_code == 404
        assert turn("How do I take my coffee?")["memories"][0]["confirmed"] is True

        tea = "I take my tea with cream"
        uncertain = turn(tea, receipt=issue(tea, 0.61))["proposal"]
        assert uncertain["value"] == "with cream"
        assert confirm(uncertain, accept=False).json() == {"saved": False}
        assert not turn("How do I take my tea?")["memories"]
        sensitive = "I am thirty two years old"
        age = turn(sensitive, receipt=issue(sensitive, 0.99))["proposal"]
        assert age["label"] == "Age"
        assert consent(False).status_code == 200
        assert consent(True).status_code == 200
        assert confirm(age).status_code == 409
        assert turn("My name is Bow")["display"] == "I haven’t changed your profile."
        assert identity_store.get_user(owner.public_id).display_name == "Test owner"
        assert (
            client.post(
                "/api/local-household/forget", headers=verified, json={"key": "coffee"}
            ).status_code
            == 200
        )
        assert not turn("How do I take my coffee?")["memories"]
        assert not turn("What do you remember about that?")["memories"]
        assert turn(clean, receipt=issue(clean, 0.99))["status"] == "denied"

    with sqlite3.connect(tmp_path / "household.sqlite3") as db:
        dump = "\n".join(db.iterdump()).lower()
    assert "i like my coffee" not in dump
    assert "bow" not in dump
    assert "with milk" not in dump
