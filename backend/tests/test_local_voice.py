import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.app.local_voice import LocalVoice, router
from backend.app.offline_wake import COMMAND_FRAMES


class Recognizer:
    def __init__(self):
        self.next_result = None
        self.final_result = {}

    def AcceptWaveform(self, pcm):
        return self.next_result is not None

    def Result(self):
        result, self.next_result = self.next_result, None
        return json.dumps(result)

    def FinalResult(self):
        return json.dumps(self.final_result)


def utterance(text, confidence=0.9):
    return {
        "text": text,
        "result": [{"word": word, "conf": confidence} for word in text.split()],
    }


def test_wake_requires_leading_confident_name():
    voice = LocalVoice(Recognizer)
    voice.recognizer.next_result = utterance("a mirage in the desert")
    assert voice.feed(bytes(3200)) is None
    voice.recognizer.next_result = utterance("mirage", confidence=0.5)
    assert voice.feed(bytes(3200)) is None
    voice.recognizer.next_result = utterance("mirage")
    assert voice.feed(bytes(3200)) == {"event": "listening"}
    voice.recognizer.next_result = utterance("show me the weather")
    assert voice.feed(bytes(3200)) == {
        "event": "command",
        "text": "show me the weather",
    }
    assert voice.remaining == 0


def test_wake_plus_command_in_one_utterance():
    voice = LocalVoice(Recognizer)
    voice.recognizer.next_result = utterance("mirage silent mode")
    assert voice.feed(bytes(3200)) == {"event": "command", "text": "silent mode"}


def test_push_to_talk_finishes_or_times_out():
    voice = LocalVoice(Recognizer)
    assert voice.control("capture") == {"event": "listening"}
    voice.recognizer.final_result = {"text": "weather"}
    assert voice.control("finish") == {"event": "command", "text": "weather"}
    assert voice.control("capture") == {"event": "listening"}
    for _ in range(COMMAND_FRAMES // 4000 - 1):
        assert voice.feed(bytes(8000)) is None
    assert voice.feed(bytes(8000)) == {"event": "timeout"}
    assert voice.control("cancel") == {"event": "idle"}


@pytest.mark.parametrize(
    ("enabled", "origin", "remote"),
    [
        (False, "http://127.0.0.1:8779", "127.0.0.1"),
        (True, "https://example.com", "127.0.0.1"),
        (True, "http://127.0.0.1:8779", "192.0.2.1"),
    ],
)
def test_voice_route_rejects_unapproved_context(monkeypatch, enabled, origin, remote):
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "unused")
    monkeypatch.delenv("MIRRAGE_LOCAL_VOICE_ORIGIN", raising=False)
    if enabled:
        monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", "http://127.0.0.1:8779")
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app, client=(remote, 10000), base_url="http://127.0.0.1")
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect("/api/local-voice", headers={"Origin": origin}),
    ):
        pass
