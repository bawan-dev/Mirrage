"""Opt-in, file-only experiment for matching a Mirrage wake phrase locally."""

from __future__ import annotations

import argparse
import json
import wave
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

SAMPLE_RATE = 16_000
MAX_SECONDS = 20
FRAME_COUNT = 4_000
COMMAND_FRAMES = SAMPLE_RATE * 5
WAKE_PHRASES = (("hey", "mirage"), ("hey", "mirrage"))
SINGLE_WORD_WAKE_PHRASES = (("mirage",), ("mirrage",))


@dataclass(frozen=True)
class WakeResult:
    matched: bool
    minimum_confidence: float | None


def check_results(
    results: Sequence[dict[str, Any]], threshold: float, *, single_word: bool = False
) -> WakeResult:
    """Accept only the selected exact phrase; never partial hypotheses."""
    if not 0.0 < threshold <= 1.0:
        raise ValueError("Confidence must be between 0 (exclusive) and 1.")
    phrases = SINGLE_WORD_WAKE_PHRASES if single_word else WAKE_PHRASES
    for result in results:
        if tuple(str(result.get("text", "")).lower().split()) not in phrases:
            continue
        words = result.get("result", [])
        if len(words) != len(phrases[0]):
            continue
        if tuple(word.get("word") for word in words) not in phrases:
            continue
        confidences = [word.get("conf") for word in words]
        if any(
            not isinstance(confidence, (int, float))
            or not threshold <= confidence <= 1.0
            for confidence in confidences
        ):
            continue
        return WakeResult(True, min(confidences))
    return WakeResult(False, None)


def detect(
    wav_path: Path, model_path: Path, confidence: float, *, single_word: bool = False
) -> WakeResult:
    """Read a short local WAV without loading a microphone or downloading a model."""
    if not 0.0 < confidence <= 1.0:
        raise ValueError("Confidence must be between 0 (exclusive) and 1.")
    if not (model_path / "am" / "final.mdl").is_file():
        raise ValueError("Select an unpacked local Vosk model with am/final.mdl.")
    with wave.open(str(wav_path), "rb") as audio:
        if (
            audio.getnchannels() != 1
            or audio.getsampwidth() != 2
            or audio.getcomptype() != "NONE"
            or audio.getframerate() != SAMPLE_RATE
        ):
            raise ValueError("Expected 16 kHz, mono, signed 16-bit PCM WAV audio.")
        if not 0 < audio.getnframes() <= SAMPLE_RATE * MAX_SECONDS:
            raise ValueError(f"Expected a non-empty WAV no longer than {MAX_SECONDS}s.")

        try:
            from vosk import KaldiRecognizer, Model, SetLogLevel
        except ImportError as exc:
            raise RuntimeError("Install the optional vosk==0.3.45 dependency.") from exc

        SetLogLevel(-1)
        # Explicit local path: Vosk language selection can download weights.
        model = Model(model_path=str(model_path.resolve()))
        recognizer = KaldiRecognizer(model, SAMPLE_RATE)
        recognizer.SetWords(True)
        results = []
        while chunk := audio.readframes(FRAME_COUNT):
            if recognizer.AcceptWaveform(chunk):
                results.append(json.loads(recognizer.Result()))
        results.append(json.loads(recognizer.FinalResult()))
        return check_results(results, confidence, single_word=single_word)


class _Recognizer(Protocol):
    def AcceptWaveform(self, pcm: bytes) -> bool: ...
    def Result(self) -> str: ...
    def FinalResult(self) -> str: ...


def stream_events(
    chunks: Iterable[bytes],
    recognizer_factory: Callable[[], _Recognizer],
    confidence: float,
    *,
    single_word: bool = False,
) -> Iterator[dict[str, str]]:
    """Recognize wake, then a single command in an isolated five-second window."""
    if not 0.0 < confidence <= 1.0:
        raise ValueError("Confidence must be between 0 (exclusive) and 1.")
    recognizer = recognizer_factory()
    command_frames_left = 0
    for pcm in chunks:
        if not 0 < len(pcm) <= FRAME_COUNT * 2 or len(pcm) % 2:
            raise ValueError("Expected bounded, non-empty signed 16-bit PCM frames.")
        if command_frames_left:
            # The wake-ending chunk is never retained or sent to this recognizer.
            frames = min(len(pcm) // 2, command_frames_left)
            command_frames_left -= frames
            complete = recognizer.AcceptWaveform(pcm[: frames * 2])
            if complete or not command_frames_left:
                result = recognizer.Result() if complete else recognizer.FinalResult()
                command = str(json.loads(result).get("text", "")).strip()
                recognizer = recognizer_factory()
                command_frames_left = 0
                del pcm
                if command:
                    yield {"event": "command", "text": command}
                else:
                    yield {"event": "command_timeout"}
        elif recognizer.AcceptWaveform(pcm):
            result = check_results(
                [json.loads(recognizer.Result())], confidence, single_word=single_word
            )
            if result.matched:
                recognizer = recognizer_factory()
                command_frames_left = COMMAND_FRAMES
                del pcm
                yield {"event": "wake"}


def listen(
    model_path: Path,
    confidence: float,
    device: int | None,
    *,
    single_word: bool = False,
) -> None:
    """Explicit local microphone mode, with no Assistant or network actions."""
    if not (model_path / "am" / "final.mdl").is_file():
        raise ValueError("Select an unpacked local Vosk model with am/final.mdl.")
    if not 0.0 < confidence <= 1.0:
        raise ValueError("Confidence must be between 0 (exclusive) and 1.")
    try:
        import sounddevice
        from vosk import KaldiRecognizer, Model, SetLogLevel
    except ImportError as exc:
        raise RuntimeError("Install optional vosk==0.3.45 and sounddevice.") from exc

    SetLogLevel(-1)
    model = Model(model_path=str(model_path.resolve()))

    def create_recognizer() -> _Recognizer:
        recognizer = KaldiRecognizer(model, SAMPLE_RATE)
        recognizer.SetWords(True)
        return recognizer

    try:
        with sounddevice.RawInputStream(
            samplerate=SAMPLE_RATE,
            blocksize=FRAME_COUNT,
            channels=1,
            dtype="int16",
            device=device,
        ) as stream:
            print(json.dumps({"event": "listening"}), flush=True)

            def read_pcm() -> Iterator[bytes]:
                while True:
                    pcm, overflowed = stream.read(FRAME_COUNT)
                    if overflowed:
                        raise RuntimeError("Audio input overflow; stopped listening.")
                    yield bytes(pcm)

            for event in stream_events(
                read_pcm(), create_recognizer, confidence, single_word=single_word
            ):
                print(json.dumps(event), flush=True)
    except sounddevice.PortAudioError as exc:
        raise RuntimeError(f"Microphone input unavailable: {exc}") from exc
    except KeyboardInterrupt:
        print(json.dumps({"event": "stopped"}), flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument(
        "--wav", type=Path, help="Test a local WAV without a microphone."
    )
    source.add_argument(
        "--mic",
        action="store_true",
        help="Explicitly turn on local input and print post-wake commands to stdout.",
    )
    parser.add_argument("--device", type=int, help="Optional microphone device index.")
    parser.add_argument("--confidence", type=float, default=0.8)
    parser.add_argument(
        "--single-word",
        action="store_true",
        help="Experimental: match standalone Mirrage instead of Hey Mirrage.",
    )
    args = parser.parse_args()

    if args.device is not None and not args.mic:
        parser.error("--device requires --mic.")

    try:
        if args.mic:
            listen(
                args.model, args.confidence, args.device, single_word=args.single_word
            )
            return 0
        result = detect(
            args.wav, args.model, args.confidence, single_word=args.single_word
        )
    except (OSError, ValueError, RuntimeError, wave.Error, EOFError) as exc:
        parser.exit(2, f"Mirrage offline wake: {exc}\n")
    print(
        json.dumps(
            {
                "matched": result.matched,
                "minimum_confidence": result.minimum_confidence,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
