"""OpenWakeWord provider boundary for local wake detection.

The optional OpenWakeWord and audio packages are imported only when the provider
starts. CI and normal development can run without them installed.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from datetime import UTC, datetime
from math import isfinite
from numbers import Real
from pathlib import Path
from typing import Any

from backend.app.services.wake_engine_models import (
    WakeEngineConfig,
    WakeEngineRuntimeError,
)

logger = logging.getLogger(__name__)


class OpenWakeWordEngine:
    """Runs OpenWakeWord against a local microphone stream."""

    name = "openwakeword"

    def listen(
        self,
        config: WakeEngineConfig,
        stop_event: threading.Event,
        on_detection: Callable[[float, str], None],
    ) -> None:
        try:
            import numpy as np  # type: ignore[import-not-found]
            import sounddevice as sd  # type: ignore[import-not-found]
        except ImportError as exc:
            raise WakeEngineRuntimeError(
                "OpenWakeWord microphone dependencies are not installed."
            ) from exc

        model = load_openwakeword_model(Path(config.model_path or "").expanduser())

        device = _parse_microphone_device(config.microphone)
        logger.info(
            "OpenWakeWord listener started.",
            extra={
                "event": "wake_engine_openwakeword_started",
                "subsystem": "wake_engine",
                "provider": self.name,
            },
        )

        try:
            with sd.InputStream(
                channels=1,
                dtype="int16",
                samplerate=config.sample_rate,
                blocksize=config.frame_samples,
                device=device,
            ) as stream:
                while not stop_event.is_set():
                    audio, overflowed = stream.read(config.frame_samples)
                    if overflowed:
                        logger.warning(
                            "Wake engine audio input overflow.",
                            extra={
                                "event": "wake_engine_audio_overflow",
                                "subsystem": "wake_engine",
                                "provider": self.name,
                            },
                        )

                    mono_audio = np.asarray(audio).reshape(-1)
                    prediction = model.predict(mono_audio)
                    score = _extract_score(prediction)
                    if score > 0 and score >= config.sensitivity:
                        on_detection(score, datetime.now(UTC).isoformat())
        except Exception as exc:
            raise WakeEngineRuntimeError(
                "OpenWakeWord microphone listener failed."
            ) from exc


def load_openwakeword_model(model_path: Path) -> Any:
    """Load a single wake classifier and its features locally, never downloading."""
    if not model_path.is_file():
        raise WakeEngineRuntimeError("OpenWakeWord model file was not found.")
    format_by_suffix = {".onnx": "onnx", ".tflite": "tflite"}
    suffix = model_path.suffix.lower()
    framework = format_by_suffix.get(suffix)
    if framework is None:
        raise WakeEngineRuntimeError("OpenWakeWord model must be ONNX or TFLite.")

    try:
        import openwakeword  # type: ignore[import-not-found]
        from openwakeword.model import Model  # type: ignore[import-not-found]
    except ImportError as exc:
        raise WakeEngineRuntimeError(
            "OpenWakeWord runtime is not installed. See docs/openwakeword.md."
        ) from exc

    default_dir = Path(openwakeword.__file__).resolve().parent / "resources" / "models"
    features = {}
    for key, filename in {
        "melspec_model_path": f"melspectrogram{suffix}",
        "embedding_model_path": f"embedding_model{suffix}",
    }.items():
        adjacent = model_path.with_name(filename)
        path = adjacent if adjacent.is_file() else default_dir / filename
        if not path.is_file():
            raise WakeEngineRuntimeError(
                f"OpenWakeWord feature model {filename} is missing. "
                "Place the matching feature files alongside the classifier."
            )
        features[key] = str(path)
    try:
        return Model(
            wakeword_models=[str(model_path)],
            inference_framework=framework,
            **features,
        )
    except Exception as exc:
        raise WakeEngineRuntimeError(
            f"OpenWakeWord could not load the {framework.upper()} classifier. "
            "Check the matching runtime and feature files."
        ) from exc


def _parse_microphone_device(value: str | None) -> int | str | None:
    if value is None:
        return None

    cleaned = value.strip()
    if cleaned.isdigit():
        return int(cleaned)
    return cleaned or None


def _extract_score(prediction: Any) -> float:
    values = prediction.values() if isinstance(prediction, dict) else [prediction]
    return max(
        (
            float(value)
            for value in values
            if isinstance(value, Real)
            and not isinstance(value, bool)
            and isfinite(value)
            and 0 <= value <= 1
        ),
        default=0.0,
    )
