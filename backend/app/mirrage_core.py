"""Local Core lifecycle and bounded, non-personal service telemetry."""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import httpx

from backend.app.core_conversation import VISION_MODEL, VISION_MODELS, CoreConversation
from backend.app.core_memory import CoreMemory
from backend.app.core_sight import Sight
from backend.app.local_vision import _identify
from backend.app.native_rgb import iter_rgb

logger = logging.getLogger(__name__)
Service = Literal["local_ai", "camera", "microphone"]
Health = Literal["off", "starting", "ready", "unavailable"]
Probe = Callable[[], Awaitable[bool]]


@dataclass(frozen=True, slots=True)
class CoreSettings:
    directory: Path
    local_model: str | None
    vision_model: str = VISION_MODEL

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> CoreSettings | None:
        if env.get("MIRRAGE_CORE_ENABLED") != "true":
            return None
        path = env.get("MIRRAGE_CORE_DIRECTORY")
        household = env.get("MIRRAGE_HOUSEHOLD_DIRECTORY")
        if not path or not household or not Path(path).is_absolute():
            raise ValueError("Core requires a dedicated absolute household directory")
        directory = Path(path)
        if directory != Path(household) or not directory.is_dir():
            raise ValueError("Core requires an existing matching household directory")
        model = env.get("MIRRAGE_AI_MODEL")
        vision_model = env.get("MIRRAGE_CORE_VISION_MODEL") or VISION_MODEL
        if vision_model not in VISION_MODELS:
            raise ValueError("Unsupported local Core vision model.")
        return cls(
            directory,
            model if env.get("MIRRAGE_AI_PROVIDER") == "ollama" else None,
            vision_model,
        )


@dataclass(frozen=True, slots=True)
class HealthEvent:
    source: Service
    state: Health
    event_id: UUID = field(default_factory=uuid4)
    correlation_id: UUID = field(default_factory=uuid4)
    observed_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    ttl: timedelta = timedelta(seconds=30)
    kind: Literal["service.health"] = "service.health"

    def is_fresh(self, now: datetime) -> bool:
        return self.observed_at <= now < self.observed_at + self.ttl


def ollama_probe(model: str) -> Probe:
    async def check() -> bool:
        # Never inherit a proxy or accept redirect/configured external endpoints.
        async with httpx.AsyncClient(trust_env=False, timeout=2) as client:
            response = await client.get("http://127.0.0.1:11434/api/tags")
            response.raise_for_status()
        entries = response.json().get("models", [])
        return isinstance(entries, list) and any(
            isinstance(entry, dict) and entry.get("name") == model for entry in entries
        )

    return check


class MirrageCore:
    def __init__(
        self,
        config: CoreSettings,
        *,
        model_probe: Probe | None = None,
        interval: float = 8,
        capacity: int = 32,
    ) -> None:
        if interval <= 0 or capacity <= 0:
            raise ValueError("Core limits must be positive")
        self._probe = (
            model_probe or ollama_probe(config.local_model)
            if config.local_model
            else None
        )
        self.sight = Sight(config.directory, iter_rgb, _identify)
        self.conversation = CoreConversation(
            self.sight,
            config.local_model,
            CoreMemory(config.directory),
            config.vision_model,
        )
        self._interval = interval
        self._events: asyncio.Queue[HealthEvent] = asyncio.Queue(maxsize=capacity)
        self._latest: dict[Service, HealthEvent] = {}
        self._tasks: list[asyncio.Task[None]] = []
        self._started_at: datetime | None = None
        self._dropped_events = 0

    def start(self) -> None:
        if self._started_at is not None:
            raise RuntimeError("Core is already running")
        self._started_at = datetime.now(UTC)
        self._tasks = [asyncio.create_task(self._consume())]
        self.sight.start()
        if self._probe:
            self._tasks.append(asyncio.create_task(self._monitor_local_ai(self._probe)))

    async def stop(self) -> None:
        self._started_at = None
        self.conversation.clear()
        await self.sight.stop()
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        self._latest.clear()
        while not self._events.empty():
            self._events.get_nowait()
            self._events.task_done()

    def publish(self, event: HealthEvent) -> bool:
        if self._started_at is None or not event.is_fresh(datetime.now(UTC)):
            return False
        try:
            self._events.put_nowait(event)
        except asyncio.QueueFull:
            self._dropped_events += 1
            return False
        return True

    async def _consume(self) -> None:
        while True:
            event = await self._events.get()
            try:
                previous = self._latest.get(event.source)
                if event.is_fresh(datetime.now(UTC)) and (
                    previous is None or event.observed_at >= previous.observed_at
                ):
                    self._latest[event.source] = event
            finally:
                self._events.task_done()

    async def _monitor_local_ai(self, probe: Probe) -> None:
        correlation_id = uuid4()
        delay = self._interval
        previous: Health | None = None
        while True:
            try:
                running = await asyncio.wait_for(probe(), 3)
            except Exception:
                # Health is coarse by design: never log provider responses or secrets.
                running = False
            state: Health = "ready" if running else "unavailable"
            if state != previous:
                logger.info("Mirrage local AI health: %s", state)
                previous = state
            delay = self._interval if running else min(30, delay * 2)
            self.publish(
                HealthEvent(
                    "local_ai",
                    state,
                    correlation_id=correlation_id,
                    ttl=timedelta(seconds=delay + 6),
                )
            )
            await asyncio.sleep(delay)

    def status(self) -> dict[str, object]:
        now = datetime.now(UTC)
        latest = self._latest.get("local_ai")
        model_state: Health = "off"
        if self._probe and self._started_at:
            model_state = (
                latest.state
                if latest and latest.is_fresh(now)
                else "unavailable"
                if latest
                else "starting"
            )
        return {
            "state": "running" if self._started_at else "stopped",
            "started_at": self._started_at,
            "services": {
                "camera": self.sight.status()["state"],
                "microphone": "off",
                "local_ai": model_state,
            },
            "dropped_health_events": self._dropped_events,
        }


def configured_core() -> MirrageCore | None:
    config = CoreSettings.from_env(os.environ)
    return MirrageCore(config) if config else None
