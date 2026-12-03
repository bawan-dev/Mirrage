"""Score local WAV fixtures with Mirrage's wake classifier, without a microphone."""

from __future__ import annotations

import argparse
import sys
import wave
from pathlib import Path

from backend.app.services.openwakeword_engine import (
    _extract_score,
    load_openwakeword_model,
)
from backend.app.services.wake_engine_models import WakeEngineRuntimeError


def score_wav(model_path: Path, clip_path: Path) -> float:
    with wave.open(str(clip_path), "rb") as clip:
        if (clip.getnchannels(), clip.getsampwidth(), clip.getframerate()) != (
            1,
            2,
            16000,
        ):
            raise ValueError("Use a 16 kHz, mono, signed 16-bit PCM WAV fixture.")
        if not 0 < clip.getnframes() <= 960_000:
            raise ValueError("Use a non-empty WAV fixture no longer than 60 seconds.")
    model = load_openwakeword_model(model_path)
    return max(
        (_extract_score(frame) for frame in model.predict_clip(str(clip_path))),
        default=0.0,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--positive", required=True, type=Path)
    parser.add_argument("--negative", required=True, type=Path)
    parser.add_argument("--threshold", default=0.5, type=float)
    args = parser.parse_args()
    if not 0 < args.threshold <= 1:
        parser.error("--threshold must be above 0 and at most 1.")
    try:
        positive_score = score_wav(args.model, args.positive)
        negative_score = score_wav(args.model, args.negative)
    except (WakeEngineRuntimeError, ValueError, OSError, wave.Error) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(
        f"Positive peak: {positive_score:.6f}; negative peak: {negative_score:.6f}; "
        f"threshold: {args.threshold:.3f}"
    )
    return 0 if negative_score < args.threshold <= positive_score else 1


if __name__ == "__main__":
    raise SystemExit(main())
