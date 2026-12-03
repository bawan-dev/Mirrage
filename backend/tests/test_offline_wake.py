"""Safety and format checks for the optional file-only wake experiment."""

import json
import wave
from pathlib import Path

import pytest

from backend.app.offline_wake import check_results, detect, stream_events


def _segment(*words: str, confidence: float = 0.95):
    return {
        "text": " ".join(words),
        "result": [{"word": word, "conf": confidence} for word in words],
    }


def test_wake_requires_an_exact_final_phrase() -> None:
    assert check_results([_segment("hey", "mirage")], 0.8).matched
    assert check_results([_segment("hey", "mirrage")], 0.8).matched
    assert not check_results([_segment("hey", "mirage", "what", "time")], 0.8).matched
    assert not check_results([_segment("mirage")], 0.8).matched
    assert not check_results([{"partial": "hey mirage"}], 0.8).matched
    assert not check_results([_segment("hey", "mirage", confidence=0.79)], 0.8).matched
    assert not check_results(
        [_segment("hey", "mirage", confidence=float("nan"))], 0.8
    ).matched
    assert not check_results([{"text": "hey mirage"}], 0.8).matched


def test_missing_local_model_never_downloads(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="unpacked local Vosk model"):
        detect(tmp_path / "test.wav", tmp_path / "model", 0.8)


@pytest.mark.parametrize("rate,seconds", [(8000, 1), (16000, 21)])
def test_format_and_duration_rejected_before_model_load(
    tmp_path: Path, rate: int, seconds: int
) -> None:
    model = tmp_path / "model"
    (model / "am").mkdir(parents=True)
    (model / "am" / "final.mdl").touch()
    wav_path = tmp_path / "input.wav"
    with wave.open(str(wav_path), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(b"\x00\x00" * rate * seconds)
    with pytest.raises(ValueError, match="16 kHz|no longer than 20"):
        detect(wav_path, model, 0.8)


class _SyntheticRecognizer:
    def __init__(self, text: str, complete: bool = True):
        self.text = text
        self.complete = complete
        self.received = 0

    def AcceptWaveform(self, pcm: bytes) -> bool:
        self.received += len(pcm) // 2
        return self.complete

    def Result(self) -> str:
        return json.dumps(_segment(*self.text.split()))

    def FinalResult(self) -> str:
        return self.Result()


def test_live_stream_discards_wake_and_returns_to_wake_only() -> None:
    wake = _SyntheticRecognizer("hey mirage")
    command = _SyntheticRecognizer("turn on the light")
    ambient = _SyntheticRecognizer("unrelated words")
    recognizers = iter([wake, command, ambient])
    chunk = bytes(8000)
    assert list(
        stream_events([chunk, chunk, chunk], lambda: next(recognizers), 0.8)
    ) == [
        {"event": "wake"},
        {"event": "command", "text": "turn on the light"},
    ]
    assert wake.received == command.received == ambient.received == 4000


def test_live_stream_has_a_hard_five_second_command_limit() -> None:
    wake = _SyntheticRecognizer("hey mirage")
    command = _SyntheticRecognizer("", complete=False)
    ambient = _SyntheticRecognizer("not a wake phrase")
    recognizers = iter([wake, command, ambient])
    assert list(stream_events([bytes(8000)] * 22, lambda: next(recognizers), 0.8)) == [
        {"event": "wake"},
        {"event": "command_timeout"},
    ]
    assert command.received == 80000
    assert ambient.received == 4000


def test_single_word_mode_is_exact_and_opt_in() -> None:
    assert check_results([_segment("mirage")], 0.8, single_word=True).matched
    assert check_results([_segment("mirrage")], 0.8, single_word=True).matched
    assert not check_results([_segment("mirage")], 0.8).matched
    assert not check_results([_segment("hey", "mirage")], 0.8, single_word=True).matched
    assert not check_results([_segment("a", "mirage")], 0.8, single_word=True).matched


def test_single_word_flag_reaches_stream_decoder() -> None:
    wake = _SyntheticRecognizer("mirage")
    command = _SyntheticRecognizer("tell me the time")
    ambient = _SyntheticRecognizer("ambient words")
    recognizers = iter([wake, command, ambient])
    events = stream_events(
        [bytes(8000)] * 2, lambda: next(recognizers), 0.8, single_word=True
    )
    assert list(events) == [
        {"event": "wake"},
        {"event": "command", "text": "tell me the time"},
    ]
