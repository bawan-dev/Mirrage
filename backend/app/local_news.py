"""Verified BBC regional headlines for the opt-in, local Mirrage test."""

import re
import time
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.local_voice import is_local_voice_socket

router = APIRouter()

_FEEDS = {
    "London": "england/london",
    "Surrey": "england/surrey",
    "Kent": "england/kent",
    "Manchester": "england/manchester",
    "Birmingham & Black Country": "england/birmingham_and_black_country",
    "Berkshire": "england/berkshire",
}
_ALIASES = {
    "london": "London",
    "greater london": "London",
    "city of london": "London",
    "surrey": "Surrey",
    "kent": "Kent",
    "manchester": "Manchester",
    "greater manchester": "Manchester",
    "birmingham": "Birmingham & Black Country",
    "black country": "Birmingham & Black Country",
    "berkshire": "Berkshire",
    "reading": "Berkshire",
}
_UK = {"united kingdom", "uk", "great britain", "gb", "england"}
_SOURCE = "BBC News"
_MAX_FEED_BYTES = 512 * 1024
_LIMIT = 3
_CACHE_SECONDS = 300
_cache: dict[str, tuple[float, list["Headline"]]] = {}


class NewsQuery(BaseModel):
    location: str | None = Field(default=None, max_length=180)


class Headline(BaseModel):
    title: str
    url: str


class NewsResponse(BaseModel):
    status: str
    region: str | None = None
    source: str | None = None
    message: str
    headlines: list[Headline] = Field(default_factory=list)


def _region_for(label: str) -> str | None:
    parts = [
        " ".join(part.casefold().split()) for part in label.split(",") if part.strip()
    ]
    if not parts or (len(parts) > 1 and parts[-1] not in _UK):
        return None
    for part in parts:
        if part in _ALIASES:
            return _ALIASES[part]
    return None


def _headline_url(value: str) -> str | None:
    try:
        url = urlsplit(value)
        if (
            url.scheme == "https"
            and url.hostname in {"www.bbc.co.uk", "www.bbc.com"}
            and url.port in {443, None}
            and not url.username
            and not url.password
            and url.path.startswith("/news/")
        ):
            return url._replace(query="", fragment="").geturl()
    except ValueError:
        pass
    return None


def _parse_feed(raw: bytes, region: str) -> list[Headline]:
    if re.search(rb"<!\s*(?:DOCTYPE|ENTITY)", raw, re.IGNORECASE):
        raise ValueError("Unexpected BBC feed markup")
    tree = ET.fromstring(raw)
    channel = tree.find("channel")
    expected = f"https://www.bbc.co.uk/news/{_FEEDS[region]}"
    if channel is None or channel.findtext("link", "").strip() != expected:
        raise ValueError("Unexpected BBC regional channel")
    result: list[Headline] = []
    urls = set()
    for item in channel.findall("item"):
        title = " ".join(item.findtext("title", "").split())
        url = _headline_url(item.findtext("link", "").strip())
        if title and len(title) <= 240 and url and url not in urls:
            result.append(Headline(title=title, url=url))
            urls.add(url)
        if len(result) == _LIMIT:
            break
    return result


def _headlines(region: str) -> list[Headline]:
    now = time.monotonic()
    previous = _cache.get(region)
    if previous and now - previous[0] < _CACHE_SECONDS:
        return previous[1]
    url = f"https://feeds.bbci.co.uk/news/{_FEEDS[region]}/rss.xml"
    raw = bytearray()
    with httpx.stream(
        "GET",
        url,
        headers={"Accept": "application/rss+xml", "Accept-Encoding": "identity"},
        timeout=6,
        follow_redirects=False,
    ) as response:
        response.raise_for_status()
        for chunk in response.iter_bytes(chunk_size=8192):
            if len(raw) + len(chunk) > _MAX_FEED_BYTES:
                raise ValueError("BBC news feed too large")
            raw.extend(chunk)
    results = _parse_feed(bytes(raw), region)
    _cache[region] = (now, results)
    return results


@router.post("/api/local-news", response_model=NewsResponse)
def local_news(request: Request, query: NewsQuery) -> NewsResponse:
    if not is_local_voice_socket(request):
        raise HTTPException(404)
    location = (query.location or "").strip()
    if not location:
        return NewsResponse(
            status="needs_location",
            message="Set your weather location first so I know which headlines to use.",
        )
    region = _region_for(location)
    if not region:
        return NewsResponse(
            status="unsupported",
            message="I don't have a verified local news feed for that location yet.",
        )
    try:
        headlines = _headlines(region)
        if not headlines:
            raise ValueError("No valid BBC headlines")
    except (httpx.HTTPError, ValueError, ET.ParseError):
        return NewsResponse(
            status="unavailable",
            region=region,
            source=_SOURCE,
            message=f"I can't reach the BBC News feed for {region} right now.",
        )
    return NewsResponse(
        status="online",
        region=region,
        source=_SOURCE,
        message=f"Here are the latest headlines for {region}, from BBC News.",
        headlines=headlines,
    )
