"""Opt-in real-photo VQA bench. Photos are cached locally, never committed."""

import asyncio
import base64
import io
import math
import os
import re
from pathlib import Path
from time import monotonic

import pytest

from backend.app.core_conversation import VISION_MODEL, answer_image

PHOTO_DIR = os.getenv("MIRRAGE_EVAL_PHOTOS")
LONG_SIDE = int(os.getenv("MIRRAGE_EVAL_LONG_SIDE", "480"))
HAND_MODEL = os.getenv("MIRRAGE_EVAL_HAND_MODEL")
pytestmark = pytest.mark.skipif(
    not PHOTO_DIR, reason="Requires local public-photo fixtures"
)

# Pexels photo IDs. See docs/jarvis-intelligence-bench.md for attribution.
# Expected concepts were labelled from the photos before running the model.
CASES = (
    (
        "pillows",
        "21302329",
        "What soft objects are lined up on the sofa?",
        r"pillow|cushion",
        None,
    ),
    (
        "sofa",
        "21302329",
        "What kind of furniture is below the framed art?",
        r"sofa|couch|settee",
        None,
    ),
    (
        "off-centre phone",
        "4765366",
        "What is resting on the book towards the lower right?",
        r"phone",
        None,
    ),
    (
        "cup colour",
        "4765366",
        "What colour is the mug at the back of the table?",
        r"white|cream",
        None,
    ),
    (
        "relative position",
        "9029751",
        "Is the mug to the left or right of the laptop?",
        r"\bright\b",
        None,
    ),
    (
        "cluttered desktop",
        "9029751",
        "Name the coffee vessel and the other electronics visible.",
        r"(?=.*(?:cup|mug))(?=.*(?:phone|laptop))",
        None,
    ),
    (
        "dark sign",
        "375888",
        "What word does the illuminated sign say?",
        r"\bopen\b",
        None,
    ),
    (
        "clothing",
        "8473783",
        "What colour is the person's shirt?",
        r"brown|tan|beige",
        None,
    ),
    (
        "action",
        "8473783",
        "What is the person doing with their hands?",
        r"(?:hold|us|look).*phone",
        None,
    ),
    (
        "occluded phone",
        "8473783",
        "What is written on the screen of the phone being held?",
        "",
        None,
    ),
    (
        "follow-up",
        "8473783",
        "What colour is it?",
        r"white|cream|beige",
        "What are they holding? A phone.",
    ),
    (
        "bare hand",
        "9017564",
        "How many fingers are extended on the raised hand?",
        r"^\s*(?:two|2)\b",
        None,
    ),
    (
        "gloved hand",
        "5218012",
        "How many fingers are extended on the raised hand?",
        r"^\s*(?:two|2)\b",
        None,
    ),
    (
        "open palm",
        "9017588",
        "How many fingers are extended on the raised hand, including the thumb?",
        r"^\s*(?:five|5)\b",
        None,
    ),
    (
        "second open palm",
        "8058729",
        "How many fingers are extended on the raised hand, including the thumb?",
        r"^\s*(?:five|5)\b",
        None,
    ),
    (
        "social scene",
        "8111273",
        "Where are these people sitting in relation to each other?",
        r"around|together|beside|next to|across|at (?:a |the )?table",
        None,
    ),
)


def test_real_photo_vqa_scorecard():
    from PIL import Image, ImageOps

    async def run(model):
        matches = 0
        for label, photo, question, expected, previous in CASES:
            with Image.open(Path(PHOTO_DIR) / f"{photo}.jpg") as original:
                frame = ImageOps.exif_transpose(original).convert("RGB")
                frame.thumbnail((LONG_SIDE, LONG_SIDE), Image.Resampling.BOX)
            with io.BytesIO() as buffer:
                frame.save(buffer, format="JPEG", quality=72)
                encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
            started = monotonic()
            answer = await answer_image(encoded, question, previous, model=model)
            matched = (
                bool(re.search(expected, answer, re.I)) if expected else not answer
            )
            matches += matched
            print(
                f"{label}: {answer!r} | expected {expected or 'abstain'} | "
                f"{'match' if matched else 'miss'} | {monotonic() - started:.2f}s"
            )
        print(f"{model} photo concept checks: {matches}/{len(CASES)}")

    for model in os.getenv("MIRRAGE_EVAL_VISION_MODELS", VISION_MODEL).split(","):
        asyncio.run(run(model.strip()))


@pytest.mark.skipif(not HAND_MODEL, reason="Requires a local MediaPipe hand model")
def test_hand_landmark_probes():
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions, vision
    from PIL import Image

    def angle(a, b, c):
        u = np.array([a.x - b.x, a.y - b.y, a.z - b.z])
        v = np.array([c.x - b.x, c.y - b.y, c.z - b.z])
        return math.degrees(
            math.acos(
                float(
                    np.clip(np.dot(u, v) / np.linalg.norm(u) / np.linalg.norm(v), -1, 1)
                )
            )
        )

    options = vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=HAND_MODEL), num_hands=4
    )
    with vision.HandLandmarker.create_from_options(options) as detector:
        for photo in (
            "9017564",
            "5218012",
            "9017588",
            "8058729",
            "8473783",
            "8111273",
            "21302329",
        ):
            with Image.open(Path(PHOTO_DIR) / f"{photo}.jpg") as original:
                frame = original.convert("RGB")
                frame.thumbnail((480, 480))
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(frame))
            started = monotonic()
            result = detector.detect(image)
            angles = [
                [
                    round(angle(hand[i], hand[i + 1], hand[i + 2]))
                    for i in (2, 5, 9, 13, 17)
                ]
                for hand in result.hand_landmarks
            ]
            elapsed_ms = (monotonic() - started) * 1000
            print(f"{photo}: thumb and PIP angles {angles}, {elapsed_ms:.1f} ms")
