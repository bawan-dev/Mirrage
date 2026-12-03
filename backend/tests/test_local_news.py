import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app import local_news as news

_ORIGIN = "http://127.0.0.1:8779"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", _ORIGIN)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "bench")
    app = FastAPI()
    app.include_router(news.router)
    with TestClient(
        app,
        base_url="http://127.0.0.1:8778",
        client=("127.0.0.1", 50000),
    ) as test_client:
        yield test_client


def test_maps_only_supported_regions():
    assert news._region_for("Woking, Surrey, United Kingdom") == "Surrey"
    assert news._region_for("London, England, United Kingdom") == "London"
    assert news._region_for("Greater Manchester, England") == "Manchester"
    assert news._region_for("London, Ontario, Canada") is None
    assert news._region_for("Auckland, New Zealand") is None


def test_feed_rejects_unexpected_channels_and_external_links():
    raw = b"""<rss><channel>
    <link>https://www.bbc.co.uk/news/england/london</link>
    <item><title> Test   story </title>
    <link>https://www.bbc.co.uk/news/articles/abc?tracking=1</link></item>
    <item><title>Duplicate</title>
    <link>https://www.bbc.co.uk/news/articles/abc?tracking=2</link></item>
    <item><title>External</title>
    <link>https://www.bbc.co.uk.evil.test/news/a</link></item>
    </channel></rss>"""
    result = news._parse_feed(raw, "London")
    assert [item.model_dump() for item in result] == [
        {"title": "Test story", "url": "https://www.bbc.co.uk/news/articles/abc"}
    ]
    with pytest.raises(ValueError, match="Unexpected BBC regional channel"):
        news._parse_feed(raw, "Kent")
    with pytest.raises(ValueError, match="Unexpected BBC feed markup"):
        news._parse_feed(b"<!DOCTYPE rss><rss/>", "London")


def test_endpoint_checks_origin_before_any_network(client, monkeypatch):
    def reject_fetch(_region):
        pytest.fail("An unauthorized or unsupported location reached the provider")

    monkeypatch.setattr(news, "_headlines", reject_fetch)
    assert (
        client.post("/api/local-news", json={"location": "London"}).status_code == 404
    )
    headers = {"Origin": _ORIGIN}
    missing = client.post("/api/local-news", json={}, headers=headers)
    assert missing.json()["status"] == "needs_location"
    invalid = client.post(
        "/api/local-news", json={"location": "London, Ontario, Canada"}, headers=headers
    )
    assert invalid.json()["status"] == "unsupported"


def test_endpoint_returns_verified_region_and_reports_outage(client, monkeypatch):
    def stub(region):
        assert region == "London"
        return [news.Headline(title="Example", url="https://www.bbc.co.uk/news/test")]

    monkeypatch.setattr(news, "_headlines", stub)
    headers = {"Origin": _ORIGIN}
    payload = {"location": "London, England, United Kingdom"}
    live = client.post("/api/local-news", json=payload, headers=headers)
    assert live.status_code == 200
    assert live.json()["status"] == "online"
    assert live.json()["source"] == "BBC News"
    assert live.json()["region"] == "London"
    assert live.json()["headlines"][0]["title"] == "Example"

    def timeout(_region):
        raise httpx.ReadTimeout("Simulated outage")

    monkeypatch.setattr(news, "_headlines", timeout)
    offline = client.post("/api/local-news", json=payload, headers=headers)
    assert offline.json()["status"] == "unavailable"
    assert offline.json()["headlines"] == []
