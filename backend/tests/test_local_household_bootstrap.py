from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import local_household_bootstrap as bootstrap

ORIGIN = "http://localhost:8809"
NONCE = "8" * 64
TOKEN = "mrg_0123456789ab_" + "S" * 43
PATH = "/api/local-household-bootstrap"


def _setup(monkeypatch):
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_DIRECTORY", "synthetic")
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", ORIGIN)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "synthetic")
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_BOOTSTRAP_NONCE", NONCE)
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_BOOTSTRAP_TOKEN", TOKEN)
    monkeypatch.setattr(bootstrap, "monotonic", lambda: 42.0)
    monkeypatch.setattr(bootstrap, "_handoff", bootstrap._from_startup())
    app = FastAPI()
    app.include_router(bootstrap.router)
    return TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000))


def test_handoff_clears_env_rejects_wrong_origin_and_is_single_use(monkeypatch):
    client = _setup(monkeypatch)
    assert "MIRRAGE_HOUSEHOLD_BOOTSTRAP_NONCE" not in bootstrap.os.environ
    assert "MIRRAGE_HOUSEHOLD_BOOTSTRAP_TOKEN" not in bootstrap.os.environ
    assert (
        client.post(
            PATH, headers={"Origin": "https://example.com"}, json={"nonce": NONCE}
        ).status_code
        == 404
    )
    headers = {"Origin": ORIGIN}
    assert (
        client.post(PATH, headers=headers, json={"nonce": "9" * 64}).status_code == 403
    )
    first = client.post(PATH, headers=headers, json={"nonce": NONCE})
    assert first.status_code == 200
    assert first.json() == {"token": TOKEN}
    assert first.headers["Cache-Control"] == "no-store"
    assert client.post(PATH, headers=headers, json={"nonce": NONCE}).status_code == 410


def test_expiry_and_non_household_launch(monkeypatch):
    client = _setup(monkeypatch)
    monkeypatch.setattr(bootstrap, "monotonic", lambda: 42.0 + bootstrap._TTL_SECONDS)
    assert (
        client.post(PATH, headers={"Origin": ORIGIN}, json={"nonce": NONCE}).status_code
        == 410
    )
    monkeypatch.delenv("MIRRAGE_HOUSEHOLD_DIRECTORY")
    assert (
        client.post(PATH, headers={"Origin": ORIGIN}, json={"nonce": NONCE}).status_code
        == 404
    )
