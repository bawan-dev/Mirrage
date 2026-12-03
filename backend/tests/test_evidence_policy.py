import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from ai.config import ai_settings
from ai.runtime import provider_router
from backend.app import local_assistant
from backend.app.services.evidence_policy import guard_generated_reply


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        ("I can see your face next to the mirror.", "I can’t tell."),
        ("Your name is Mirrage.", "I don’t know your name without a verified profile."),
        (
            "I can see why that would be frustrating.",
            "I can see why that would be frustrating.",
        ),
    ],
)
def test_generated_claim_guard_preserves_nonperceptual_usage(reply, expected):
    assert guard_generated_reply(reply) == expected


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Could you describe my surroundings?", "I can’t tell."),
        ("How many fingers am I holding up?", "I can’t tell."),
        ("what s my name", "I don’t know your name without a verified profile."),
        ("Can you identify me?", "I don’t know your name without a verified profile."),
        (
            "Remember that my name is Bow",
            "I don’t know your name without a verified profile.",
        ),
    ],
)
def test_text_paths_refuse_before_using_a_provider(
    client, monkeypatch, message, expected
):
    def unexpected(*args, **kwargs):
        pytest.fail("An evidence-dependent turn reached a text provider")

    monkeypatch.setattr(local_assistant.httpx, "post", unexpected)
    monkeypatch.setattr(provider_router, "select_provider", unexpected)
    monkeypatch.setattr(ai_settings, "streaming_enabled", True)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", "http://localhost:8819")
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "fixture")
    app = FastAPI()
    app.include_router(local_assistant.router)
    with TestClient(
        app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000)
    ) as guest:
        response = guest.post(
            "/api/local-assistant",
            json={"message": message},
            headers={"Origin": "http://localhost:8819"},
        )
    assert response.json()["reply"] == expected
    assert (
        client.post("/api/assistant/message", json={"message": message}).json()["reply"]
        == expected
    )
    stream = client.post("/api/assistant/stream", json={"message": message})
    chunk = next(
        event
        for event in stream.text.split("\n\n")
        if event.startswith("event: chunk\n")
    )
    assert json.loads(chunk.split("data: ", 1)[1])["text"] == expected
