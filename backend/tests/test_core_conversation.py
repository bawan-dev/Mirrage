import base64
from dataclasses import dataclass
from datetime import UTC, datetime
from time import monotonic, time_ns
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import core_conversation as conversation
from backend.app.core_sight import SightSample
from backend.app.local_core_routes import router
from backend.app.mirrage_core import CoreSettings, MirrageCore
from backend.app.native_rgb import RgbFrame
from backend.app.services.identity_store import identity_store
from backend.app.services.relationship_store import relationship_store
from backend.app.settings import settings


@dataclass
class ModelTrace:
    questions: list
    images: list


def test_core_turn_evidence_permissions_and_followup(tmp_path, monkeypatch):
    origin = "http://localhost:8819"
    monkeypatch.setattr(settings, "frontend_url", origin)
    monkeypatch.setattr(settings, "identity_dev_bypass", False)
    identity_store.initialize()
    user = identity_store.create_user(
        display_name="Fixture owner", role="owner", household_member=True
    )
    mirror = identity_store.enroll_device(
        user_public_id=user.public_id,
        display_name="Mirror",
        device_type="mirror",
        trust_level="trusted",
    )
    human = relationship_store.create_human_session(
        user.public_id, mirror.device.public_id
    )
    headers = {"Origin": origin, "Authorization": f"Bearer {mirror.token}"}
    verified = headers | {"X-Mirrage-Human-Session": human.token}

    core = MirrageCore(CoreSettings(tmp_path, "local-fixture"))
    app = FastAPI()
    app.include_router(router)
    app.state.mirrage_core = core
    trace = ModelTrace([], [])
    first = "What have I got here?"
    followup = "And what shade is it?"
    private = "What am I showing, and which name is on my account?"
    visual_clause = "What am I showing"
    history_queries = {"What was there before?", "What did I show you before that?"}

    async def select(_model, question, previous):
        trace.questions.append((question, previous))
        return conversation.CapabilityPlan(
            current_image=question in {first, followup, visual_clause},
            previous_image=question in history_queries,
            face_count=False,
            account_name=False,
            unsupported=False,
        )

    async def confirm(_model, question, _previous):
        return "PAST" if question in history_queries else "CURRENT"

    async def public(_model, _question):
        return False

    async def recognize(image, question, previous, *, model):
        assert model == "moondream:1.8b"
        trace.images.append((base64.b64decode(image), question, previous))
        return "red" if question == followup else "A red rectangle."

    monkeypatch.setattr(conversation, "select_capabilities", select)
    monkeypatch.setattr(conversation, "confirm_image_need", confirm)
    monkeypatch.setattr(conversation, "_public_scope", public)
    monkeypatch.setattr(conversation, "answer_image", recognize)
    original_frame = RgbFrame(b"fixture-wide-frame", 1, "usable", time_ns())
    sample = SightSample(uuid4(), datetime.now(UTC), monotonic(), original_frame)
    turn_id = str(uuid4())
    path = "/api/local-core/turn"
    with TestClient(
        app, base_url="http://127.0.0.1:8818", client=("127.0.0.1", 1234)
    ) as client:

        def turn(question, credential=headers, conversation_id=turn_id):
            return client.post(
                path,
                headers=credential,
                json={
                    "message": question,
                    "conversation_id": conversation_id,
                },
            )

        assert turn(first, {"Origin": origin}).status_code == 403
        assert (
            turn(first, headers | {"Origin": "https://example.test"}).status_code == 404
        )
        unavailable = turn(first).json()[0]
        assert unavailable["status"] == "unavailable"
        assert unavailable["reason"] == "no_frame"
        assert trace.images == []
        core.sight._latest = sample
        response = turn(first)
        assert response.headers["cache-control"] == "no-store"
        visual = response.json()[0]
        assert visual["display"] == "A red rectangle."
        assert visual["observation"]["frame_id"] == str(sample.frame_id)
        assert trace.images == [(original_frame.jpeg, first, None)]
        assert turn(followup).json()[0]["display"] == "red"
        assert trace.images[-1] == (
            original_frame.jpeg,
            followup,
            f"{first}\nPrevious answer: A red rectangle.",
        )
        historical = turn("What was there before?").json()[0]
        assert historical["observation"]["historical"] is True
        assert historical["display"].startswith("Earlier,")
        older = turn("What did I show you before that?").json()[0]
        assert older["display"] == "Earlier, the camera showed this: A red rectangle."
        assert (
            turn("What was there before?", conversation_id=str(uuid4())).json()[0][
                "status"
            ]
            == "unavailable"
        )
        guest = turn(private).json()
        assert [item["status"] for item in guest] == ["answered", "denied"]
        personal = turn(private, verified).json()
        assert [item["status"] for item in personal] == ["answered", "answered"]
        assert personal[1]["display"] == "Name on your profile: Fixture owner"
        assert "Fixture owner" not in personal[1]["spoken"]
        assert trace.questions[-1] == (visual_clause, None)
        shared_frame = RgbFrame(original_frame.jpeg, 2, "usable", time_ns())
        core.sight._latest = SightSample(
            uuid4(), datetime.now(UTC), monotonic(), shared_frame
        )
        shared = turn(private, verified).json()
        assert shared[1]["status"] == "denied"
        assert "Fixture owner" not in shared[1]["display"]
        turned_off = client.post(
            "/api/local-core/sight/preference", headers=headers, json={"enabled": False}
        )
        assert turned_off.status_code == 200
        assert turn("What was there before?").json()[0]["status"] == "unavailable"
