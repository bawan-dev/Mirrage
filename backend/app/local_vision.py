"""On-demand, loopback-only object recognition for the Household bench."""

from __future__ import annotations

import base64
import binascii
import io
import json
import os
import re
from threading import Lock

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from backend.app.local_voice import is_local_voice_socket

router = APIRouter()

_OLLAMA_URL = "http://127.0.0.1:11434/api/generate"
_MODEL = "moondream:1.8b"
_MAX_JPEG_BYTES = 250 * 1024
_MAX_REQUEST_BYTES = (_MAX_JPEG_BYTES + 2) // 3 * 4 + 128
_MAX_SIDE = 960
_BUSY = Lock()
_UNKNOWN = "unknown object"
_PROMPT = "What is the main object in the image?"
_LABELS = frozenset(
    """
    bag|backpack|basket|bed|belt|blanket|book|bookshelf|bottle|bowl|box|broom|
    brush|bucket|cabinet|calendar|camera|candle|can|card|carpet|chair|clock|
    coat|comb|computer|couch|cup|curtain|cushion|desk|drawer|dumbbell|envelope|
    eraser|fan|flashlight|flower|fork|fridge|glasses|glove|hairbrush|hat|
    headphones|jar|jacket|jug|kettle|keyboard|lamp|laptop|laundry basket|
    light bulb|magazine|microphone|mirror|monitor|mouse|mug|necklace|notebook|
    oven|pan|paper|pen|pencil|phone|photo frame|picture frame|pillow|plant|
    plate|pocket watch|pot|printer|rabbit toy|remote control|rug|ruler|scarf|
    scissors|screen|shirt|shoe|shoes|sink|slipper|soap|sock|sofa|speaker|
    spoon|stool|suitcase|sunglasses|table|tablet|teapot|teddy bear|television|
    tissue box|toaster|toothbrush|toothpaste|torch|towel|toy|toy car|tray|
    umbrella|vase|watch|water bottle|window
    """.replace("\n", "")
    .replace("    ", "")
    .split("|")
)
_ALIASES = {
    "cell phone": "phone",
    "cellphone": "phone",
    "computer monitor": "monitor",
    "cooking pot": "pot",
    "decorative pillow": "pillow",
    "desk lamp": "lamp",
    "mobile phone": "phone",
    "pillows": "pillow",
    "remote": "remote control",
    "smartphone": "phone",
    "stuffed animal": "toy",
    "throw pillow": "pillow",
    "tv": "television",
}


def _safe_label(reply: str) -> str:
    text = reply.strip().lower()
    for prefix in ("the main object in the image is ", "the main object is "):
        if text.startswith(prefix):
            text = text[len(prefix) :].partition(",")[0]
            break
    text = text.removeprefix("a ").removeprefix("an ").removeprefix("the ")
    text = (
        text.removeprefix("collection of ")
        .removeprefix("group of ")
        .removeprefix("pile of ")
    )
    text = text.rstrip(".").strip()
    text = re.sub(
        r"^(?:(?:small|large|white|black|brown|blue|green|red|yellow|grey|gray|"
        r"orange|pink|purple|wooden|metal|plastic|soft|fluffy|round|square) )+",
        "",
        text,
    )
    label = _ALIASES.get(text, text)
    return label if label in _LABELS else _UNKNOWN


def _clean_frame(encoded: str) -> str:
    # Pillow is optional for the general app; only this feature requires it.
    try:
        from PIL import Image
    except ImportError as exc:
        raise HTTPException(503, "Image support is not installed on this PC.") from exc

    try:
        raw = base64.b64decode(encoded, validate=True)
        if not 0 < len(raw) <= _MAX_JPEG_BYTES or not raw.startswith(b"\xff\xd8"):
            raise ValueError("Not a small JPEG.")
        with Image.open(io.BytesIO(raw), formats=("JPEG",)) as frame:
            width, height = frame.size
            if not (0 < width <= _MAX_SIDE and 0 < height <= _MAX_SIDE):
                raise ValueError("Unsupported image size.")
            # Re-encode a freshly converted image to remove all input metadata.
            output = io.BytesIO()
            frame.convert("RGB").save(output, format="JPEG", quality=82)
        return base64.b64encode(output.getvalue()).decode("ascii")
    except (OSError, ValueError, binascii.Error, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "A valid JPEG under 250 KB is required.") from exc


async def _identify(encoded: str) -> str:
    try:
        # The local destination is fixed and environmental proxies are ignored.
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(45, connect=3), trust_env=False
        ) as client:
            response = await client.post(
                _OLLAMA_URL,
                json={
                    "model": _MODEL,
                    "prompt": _PROMPT,
                    "images": [encoded],
                    "stream": False,
                    "keep_alive": "2m",
                    "options": {"temperature": 0, "num_predict": 30},
                },
            )
        response.raise_for_status()
        reply = response.json()["response"]
        if not isinstance(reply, str):
            raise ValueError("Invalid result")
        return _safe_label(reply)
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(
            503, "Local vision is unavailable. Check Ollama and the Moondream model."
        ) from exc


@router.post("/api/local-vision/identify")
async def identify_object(request: Request):
    if not os.getenv("MIRRAGE_HOUSEHOLD_DIRECTORY") or not is_local_voice_socket(
        request
    ):
        raise HTTPException(404)
    if request.headers.get("content-type", "").split(";", 1)[0] != "application/json":
        raise HTTPException(415, "Expected an application/json JPEG request.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > _MAX_REQUEST_BYTES:
            raise HTTPException(413, "The camera frame is too large.")
        body.extend(chunk)
    try:
        payload = json.loads(body)
    except (ValueError, UnicodeError) as exc:
        raise HTTPException(422, "A base64 JPEG is required.") from exc
    encoded = payload.get("image") if isinstance(payload, dict) else None
    if not isinstance(encoded, str) or not encoded:
        raise HTTPException(422, "A base64 JPEG is required.")
    if not _BUSY.acquire(blocking=False):
        raise HTTPException(429, "Mirrage is already looking at an object.")
    try:
        frame = await run_in_threadpool(_clean_frame, encoded)
        return JSONResponse(
            {"label": await _identify(frame)}, headers={"Cache-Control": "no-store"}
        )
    finally:
        _BUSY.release()
