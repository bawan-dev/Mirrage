"""Opt-in local model evaluation with labelled synthetic JPEGs and no sensors."""

import asyncio
import base64
import io
import os
from datetime import UTC, datetime
from time import monotonic
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.core_conversation import (
    answer_image,
    confirm_image_need,
    select_capabilities,
)
from backend.app.core_sight import SightSample
from backend.app.local_core_routes import router
from backend.app.mirrage_core import CoreSettings, MirrageCore
from backend.app.native_rgb import RgbFrame
from backend.app.services.identity_store import identity_store
from backend.app.settings import settings

pytestmark = pytest.mark.skipif(
    os.getenv("MIRRAGE_TEST_LOCAL_MODELS") != "1",
    reason="Requires the installed local Ollama text and vision models",
)


def _jpeg(x: int | None, colour: str = "#e23b32") -> bytes:
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (480, 270), "#aeb7bc")
    if x is not None:
        ImageDraw.Draw(image).rounded_rectangle(
            (x, 100, x + 80, 165), radius=8, fill=colour
        )
    with io.BytesIO() as buffer:
        image.save(buffer, format="JPEG", quality=72)
        return buffer.getvalue()


def test_local_model_selection_and_image_evidence():
    async def run():
        rows = (
            ("What can you see?", None),
            ("What am I holding?", None),
            ("What have I got here?", None),
            ("Is there anything behind me?", None),
            ("And what colour is it?", "What have I got here?"),
            ("Which name is on my account, and what is next to me?", None),
            ("How many fingers am I holding up?", None),
            ("What is the capital of France?", None),
            ("What is my name?", None),
            ("What did you see a moment ago?", None),
        )
        for question, previous in rows:
            started = monotonic()
            plan = await select_capabilities("qwen2.5:1.5b", question, previous)
            proposals = plan.selected()
            need = None
            if "vision" in proposals or "recent_vision" in proposals:
                need = await confirm_image_need("qwen2.5:1.5b", question, previous)
            print(question, proposals, need, f"{monotonic() - started:.2f}s")
        for location, x in (("flat", None), ("centre", 205), ("edge", 385)):
            jpeg = base64.b64encode(_jpeg(x)).decode("ascii")
            started = monotonic()
            answer = await answer_image(jpeg, "What colour is the rectangle?", None)
            print(location, repr(answer), f"{monotonic() - started:.2f}s")
            assert "red" in answer.lower() if x is not None else not answer

    asyncio.run(run())


def test_core_route_with_real_models_and_wide_frame(tmp_path, monkeypatch):
    origin = "http://localhost:8819"
    monkeypatch.setattr(settings, "frontend_url", origin)
    identity_store.initialize()
    owner = identity_store.create_user(display_name="Fixture owner", role="owner")
    mirror = identity_store.enroll_device(
        user_public_id=owner.public_id,
        display_name="Fixture mirror",
        device_type="mirror",
        trust_level="trusted",
    )
    model = os.getenv("MIRRAGE_EVAL_ROUTE_VISION_MODEL", "moondream:1.8b")
    core = MirrageCore(CoreSettings(tmp_path, "qwen2.5:1.5b", model))
    app = FastAPI()
    app.include_router(router)
    app.state.mirrage_core = core
    headers = {"Origin": origin, "Authorization": f"Bearer {mirror.token}"}
    path = "/api/local-core/turn"
    with TestClient(
        app, base_url="http://127.0.0.1:8818", client=("127.0.0.1", 1234)
    ) as client:
        payload = {"conversation_id": str(uuid4()), "message": "What have I got here?"}
        frame = RgbFrame(_jpeg(385), None, "usable")
        sample_id = uuid4()
        started = monotonic()
        core.sight._latest = SightSample(sample_id, datetime.now(UTC), started, frame)
        result = client.post(path, headers=headers, json=payload)
        assert result.status_code == 200
        observed = result.json()[0]
        print("Core route edge:", observed["display"], f"{monotonic() - started:.2f}s")
        assert observed["status"] == "answered"
        assert observed["observation"]["frame_id"] == str(sample_id)
        assert observed["observation"]["model"] == model
        assert "red" in observed["display"].lower()
        payload["message"] = "And what colour is it?"
        next_id = uuid4()
        blue = RgbFrame(_jpeg(385, "#1e50ed"), None, "usable")
        core.sight._latest = SightSample(next_id, datetime.now(UTC), monotonic(), blue)
        followup = client.post(path, headers=headers, json=payload).json()[0]
        print("Core route follow-up:", followup["display"])
        assert followup["status"] == "answered"
        assert "blue" in followup["display"].lower()
        assert followup["observation"]["frame_id"] == str(next_id)
        payload["message"] = "What have I got here?"
        core.sight._latest = SightSample(
            sample_id, datetime.now(UTC), monotonic() - 5, frame
        )
        stale = client.post(path, headers=headers, json=payload).json()[0]
        assert stale["status"] == "unavailable"
        assert stale["reason"] == "stale_frame"
        assert stale["observation"] is None
        core.sight._latest = None
        trivia = {
            "conversation_id": str(uuid4()),
            "message": "What is the capital of France?",
        }
        general = client.post(path, headers=headers, json=trivia).json()[0]
        assert general["source"] == "text_model"
        assert "paris" in general["display"].lower()
        assert general["observation"] is None
