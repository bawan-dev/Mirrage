"""Optional, local Piper voice for the Windows mirror bench."""

from __future__ import annotations

import argparse
import base64
import io
import sys
import wave
from pathlib import Path

HERE = Path(__file__).resolve()
VOICE_DIR = HERE.parents[2] / "models" / "warm-voice"
MODEL = VOICE_DIR / "en_GB-northern_english_male-medium.onnx"
PYTHON = VOICE_DIR / ".venv" / "Scripts" / "python.exe"
MARKER = VOICE_DIR / "ready-v1.4.1"
VOICE_INTRO = "Good evening. I’m Mirrage. At your service, without the fuss."
_SENTENCE_PAUSE_MS = 145


def warm_voice_command() -> tuple[str, ...] | None:
    """Return an isolated player argv, or None for the Windows voice fallback."""
    if not (
        sys.platform == "win32"
        and PYTHON.is_file()
        and MODEL.is_file()
        and MODEL.with_suffix(".onnx.json").is_file()
        and MARKER.is_file()
    ):
        return None
    return str(PYTHON), "-I", str(HERE), "--play"


def _synthesize(text: str) -> bytes:
    from piper import PiperVoice, SynthesisConfig

    voice = PiperVoice.load(str(MODEL), use_cuda=False)
    target = io.BytesIO()
    phrasing = SynthesisConfig(
        volume=0.88, length_scale=1.09, noise_scale=0.48, noise_w_scale=0.67
    )
    with wave.open(target, "wb") as out:
        rate = voice.config.sample_rate
        out.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        silence = bytes(2 * (rate * _SENTENCE_PAUSE_MS // 1000))
        for index, chunk in enumerate(voice.synthesize(text, syn_config=phrasing)):
            if index:
                out.writeframes(silence)
            out.writeframes(chunk.audio_int16_bytes)
    return target.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--play", action="store_true")
    mode.add_argument("--test", action="store_true")
    opts = parser.parse_args()
    if opts.test:
        audio = _synthesize(VOICE_INTRO)
        with wave.open(io.BytesIO(audio), "rb") as result:
            frames = result.readframes(result.getnframes())
            assert result.getframerate() == 22050
            assert result.getnchannels() == 1
            assert len(frames) >= 22050 and any(frames)
            print(f"Piper offline: {len(frames)} PCM bytes at 22,050 Hz; no playback")
        return

    import winsound

    encoded = sys.stdin.buffer.readline(8192).strip()
    text = base64.b64decode(encoded, validate=True).decode("utf-8").strip()
    if not 0 < len(text) <= 1400:
        raise ValueError("Expected a short reply.")
    winsound.PlaySound(_synthesize(text), winsound.SND_MEMORY | winsound.SND_NODEFAULT)


if __name__ == "__main__":
    main()
