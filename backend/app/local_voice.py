"""Opt-in, loopback-only voice bench. No microphone or transcript is stored."""

import asyncio
import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from backend.app.offline_wake import COMMAND_FRAMES, SAMPLE_RATE, check_results
from backend.app.voice_receipt import issue

router = APIRouter()
_model: Any = None
_connected = False


def _load_factory():
    from vosk import KaldiRecognizer, Model, SetLogLevel

    global _model
    if _model is None:
        path = Path(os.environ["MIRRAGE_LOCAL_VOICE_MODEL"])
        if not (path / "am" / "final.mdl").is_file():
            raise ValueError("Local speech model is missing.")
        SetLogLevel(-1)
        _model = Model(model_path=str(path))

    def new():
        recognizer = KaldiRecognizer(_model, SAMPLE_RATE)
        recognizer.SetWords(True)
        return recognizer

    return new


class LocalVoice:
    def __init__(self, create):
        self.create = create
        self.reset()

    def reset(self, command=False):
        self.recognizer = self.create()
        self.remaining = COMMAND_FRAMES if command else 0
        self.idle_frames = 0

    def finish(self, result):
        text = str(result.get("text", "")).strip()[:400]
        self.command_confidence = _minimum_confidence(text, result.get("result"))
        self.reset()
        return {"event": "command", "text": text} if text else {"event": "timeout"}

    def control(self, message):
        if message == "capture":
            self.reset(command=True)
            return {"event": "listening"}
        if message == "finish" and self.remaining:
            return self.finish(json.loads(self.recognizer.FinalResult()))
        if message == "cancel":
            self.reset()
            return {"event": "idle"}
        return None

    def feed(self, pcm):
        frames = len(pcm) // 2
        if self.remaining:
            frames = min(frames, self.remaining)
            self.remaining -= frames
            complete = self.recognizer.AcceptWaveform(pcm[: frames * 2])
            if complete or self.remaining == 0:
                result = (
                    self.recognizer.Result()
                    if complete
                    else self.recognizer.FinalResult()
                )
                return self.finish(json.loads(result))
            return None

        self.idle_frames += frames
        if self.recognizer.AcceptWaveform(pcm):
            result = json.loads(self.recognizer.Result())
            self.idle_frames = 0
            words = result.get("result") or []
            # Require a confident wake at the START, never in the middle of speech.
            if (
                words
                and check_results(
                    [{"text": words[0].get("word", ""), "result": words[:1]}],
                    0.8,
                    single_word=True,
                ).matched
            ):
                rest = " ".join(str(result.get("text", "")).split()[1:])[:400]
                if rest:
                    self.command_confidence = _minimum_confidence(rest, words[1:])
                    self.reset()
                    return {"event": "command", "text": rest}
                self.reset(command=True)
                return {"event": "listening"}
        # Don't hold an unbroken stream of conversation in a long-lived recognizer.
        if self.idle_frames >= 20 * SAMPLE_RATE:
            self.reset()
        return None


def _minimum_confidence(text: str, words) -> float | None:
    if not words or not all(isinstance(word, dict) for word in words):
        return None
    if text.split() != [word.get("word") for word in words]:
        return None
    scores = [word.get("conf") for word in words]
    if not all(type(score) in (float, int) and 0 <= score <= 1 for score in scores):
        return None
    return min(scores)


def is_local_voice_socket(socket: WebSocket | Request) -> bool:
    allowed_origin = os.environ.get("MIRRAGE_LOCAL_VOICE_ORIGIN")
    return bool(
        allowed_origin
        and os.environ.get("MIRRAGE_LOCAL_VOICE_MODEL")
        and socket.client
        and socket.client.host == "127.0.0.1"
        and socket.headers.get("origin") == allowed_origin
        and socket.url.hostname == "127.0.0.1"
    )


@router.websocket("/api/local-voice")
async def local_voice(socket: WebSocket):
    global _connected
    if not is_local_voice_socket(socket):
        await socket.close(code=1008)
        return

    await socket.accept()
    if _connected:
        await socket.send_json({"event": "unavailable", "reason": "another_tab"})
        await socket.close()
        return
    _connected = True
    try:
        try:
            voice = await run_in_threadpool(lambda: LocalVoice(_load_factory()))
        except (KeyError, ValueError, RuntimeError, OSError, ImportError):
            await socket.send_json({"event": "unavailable", "reason": "model"})
            await socket.close()
            return
        await socket.send_json({"event": "ready"})
        while True:
            data = await asyncio.wait_for(socket.receive(), timeout=25)
            if data["type"] == "websocket.disconnect":
                return
            pcm = data.get("bytes")
            if pcm is not None:
                if not 0 < len(pcm) <= 8000 or len(pcm) % 2:
                    await socket.close(code=1008)
                    return
                result = await run_in_threadpool(voice.feed, pcm)
            else:
                message = data.get("text")
                if message not in {"capture", "finish", "cancel"}:
                    await socket.close(code=1008)
                    return
                result = await run_in_threadpool(voice.control, message)
            if result:
                if (
                    result["event"] == "command"
                    and os.getenv("MIRRAGE_CORE_ENABLED") == "true"
                ):
                    result["voice_receipt"] = issue(
                        result["text"], voice.command_confidence
                    )
                await socket.send_json(result)
    except TimeoutError:
        await socket.close(code=1000)
    except WebSocketDisconnect:
        pass
    finally:
        _connected = False
