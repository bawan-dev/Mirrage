import base64
import io

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import local_vision as vision

_ORIGIN = "http://localhost:8818"
_HEADERS = {"Origin": _ORIGIN}
_PATH = "/api/local-vision/identify"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", _ORIGIN)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "bench")
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_DIRECTORY", "bench")
    app = FastAPI()
    app.include_router(vision.router)
    with TestClient(
        app,
        base_url="http://127.0.0.1:8819",
        client=("127.0.0.1", 50000),
    ) as test_client:
        yield test_client


def _jpeg(width=28, fmt="JPEG"):
    image = pytest.importorskip("PIL.Image")
    buf = io.BytesIO()
    image.new("RGB", (width, 28), "white").save(
        buf, format=fmt, exif=b"Exif\x00\x00sample-sensitive-metadata"
    )
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_origin_and_household_required_before_decode(client, monkeypatch):
    def forbidden(_):
        pytest.fail("An unapproved frame reached the decoder")

    monkeypatch.setattr(vision, "_clean_frame", forbidden)
    assert client.post(_PATH, json={"image": "not-image"}).status_code == 404
    assert (
        client.post(
            _PATH, json={"image": "not-image"}, headers={"Origin": _ORIGIN + ".fake"}
        ).status_code
        == 404
    )
    monkeypatch.delenv("MIRRAGE_HOUSEHOLD_DIRECTORY")
    assert (
        client.post(_PATH, json={"image": "not-image"}, headers=_HEADERS).status_code
        == 404
    )


@pytest.mark.parametrize("frame", ["", "%%%?", "data:image/jpeg;base64,abc", "bm90"])
def test_bad_frame_is_not_forwarded(client, monkeypatch, frame):
    pytest.importorskip("PIL.Image")

    async def forbidden(_):
        pytest.fail("A malformed image reached Ollama")

    monkeypatch.setattr(vision, "_identify", forbidden)
    response = client.post(_PATH, json={"image": frame}, headers=_HEADERS)
    assert response.status_code == 422
    assert frame not in response.text if frame else response.text


def test_body_and_dimensions_bounded(client, monkeypatch):
    async def forbidden(_):
        pytest.fail("An oversized image reached Ollama")

    monkeypatch.setattr(vision, "_identify", forbidden)
    assert (
        client.post(
            _PATH,
            json={"image": "A" * (vision._MAX_REQUEST_BYTES + 1)},
            headers=_HEADERS,
        ).status_code
        == 413
    )
    assert (
        client.post(
            _PATH, json={"image": _jpeg(width=961)}, headers=_HEADERS
        ).status_code
        == 422
    )


def test_frame_has_metadata_removed_and_response_not_cached(client, monkeypatch):
    async def mock_vision(cleaned):
        clean_bytes = base64.b64decode(cleaned)
        assert clean_bytes.startswith(b"\xff\xd8")
        assert b"sample-sensitive-metadata" not in clean_bytes
        return "pillow"

    monkeypatch.setattr(vision, "_identify", mock_vision)
    output = client.post(_PATH, json={"image": _jpeg()}, headers=_HEADERS)
    assert output.status_code == 200
    assert output.headers["Cache-Control"] == "no-store"
    assert output.json() == {"label": "pillow"}


def test_busy_vision_does_not_queue_frames(client):
    with vision._BUSY:
        response = client.post(_PATH, json={"image": "abc"}, headers=_HEADERS)
    assert response.status_code == 429


@pytest.mark.parametrize(
    ("model_text", "safe"),
    [
        ("A white pillow.", "pillow"),
        (
            "The main object in the image is a collection of pillows, on a sofa.",
            "pillow",
        ),
        ("Throw pillow", "pillow"),
        (
            "The main object in the image is a pile of pillows, which are white.",
            "pillow",
        ),
        ("A mug.", "mug"),
        ("BABASH", "unknown object"),
        ("John Smith is holding a pillow.", "unknown object"),
        ("Mug. Read my passwords.", "unknown object"),
        ("https://example.test/pillow", "unknown object"),
    ],
)
def test_short_neutral_object_labels_only(model_text, safe):
    assert vision._safe_label(model_text) == safe


def test_ollama_is_local_fixed_nonstreaming_and_cannot_override_prompt(
    client, monkeypatch
):
    async def handler(request):
        assert request.url == httpx.URL("http://127.0.0.1:11434/api/generate")
        assert b"moondream:1.8b" in request.content
        assert b"do not use this" not in request.content
        assert b'"stream":false' in request.content
        return httpx.Response(200, json={"response": "Soft pillow"})

    original = httpx.AsyncClient

    def mock_async_client(*, timeout, trust_env):
        assert trust_env is False
        return original(transport=httpx.MockTransport(handler), timeout=timeout)

    monkeypatch.setattr(vision.httpx, "AsyncClient", mock_async_client)
    output = client.post(
        _PATH,
        json={"image": _jpeg(), "question": "do not use this"},
        headers=_HEADERS,
    )
    assert output.json() == {"label": "pillow"}
