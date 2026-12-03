"""Weather location changes for the isolated local Windows test."""

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.local_voice import is_local_voice_socket
from backend.app.schemas import WeatherResponse
from backend.app.services.weather import _describe

router = APIRouter()


class CityQuery(BaseModel):
    city: str = Field(min_length=2, max_length=100)


class Location(BaseModel):
    label: str = Field(min_length=2, max_length=180)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


@router.post("/api/local-weather/find", response_model=Location | None)
def find_city(request: Request, query: CityQuery):
    if not is_local_voice_socket(request):
        raise HTTPException(404)
    try:
        response = httpx.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": query.city.strip(), "count": 1, "language": "en"},
            timeout=6,
        )
        response.raise_for_status()
        results = response.json().get("results") or []
        if not results:
            return None
        city = results[0]
        place = dict.fromkeys(
            str(city[key])
            for key in ("name", "admin2", "admin1", "country")
            if city.get(key)
        )
        return Location(
            label=", ".join(place),
            latitude=city["latitude"],
            longitude=city["longitude"],
        )
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(502, "Location search unavailable") from exc


@router.post("/api/local-weather/current", response_model=WeatherResponse)
def city_weather(request: Request, location: Location):
    if not is_local_voice_socket(request):
        raise HTTPException(404)
    try:
        response = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": location.latitude,
                "longitude": location.longitude,
                "current": "temperature_2m,weather_code",
                "timezone": "auto",
            },
            timeout=8,
        )
        response.raise_for_status()
        current = response.json()["current"]
        return WeatherResponse(
            status="online",
            location=location.label,
            temperature_c=current["temperature_2m"],
            condition=_describe(current.get("weather_code")),
            updated=current.get("time"),
        )
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return WeatherResponse(
            status="unavailable",
            location=location.label,
            temperature_c=None,
            condition="Weather unavailable",
            updated=None,
        )
