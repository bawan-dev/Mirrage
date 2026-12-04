"""Opt-in native sight. Keep one expiring in-memory frame and no archive."""

from __future__ import annotations

import asyncio
import base64
import sqlite3
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import aclosing, closing
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic, time_ns
from typing import Literal, Protocol
from uuid import UUID, uuid4

from fastapi import HTTPException

SightState = Literal["off", "starting", "ready", "unavailable"]
_FRAME_MAX_AGE = 4.0


class SightUnavailable(HTTPException):
    def __init__(
        self,
        reason: Literal["no_frame", "stale_frame", "capture_stopped", "inference_busy"],
    ) -> None:
        self.reason = reason
        super().__init__(
            429 if reason == "inference_busy" else 409,
            {
                "no_frame": "No fresh camera view.",
                "stale_frame": "No fresh camera view.",
                "capture_stopped": "The camera is off.",
                "inference_busy": "Mirrage is already looking.",
            }[reason],
        )


class Frame(Protocol):
    @property
    def jpeg(self) -> bytes: ...
    @property
    def visible_faces(self) -> int | None: ...
    @property
    def lighting(self) -> Literal["low", "usable"] | None: ...


@dataclass(frozen=True, slots=True)
class SightSample:
    frame_id: UUID
    captured_at: datetime
    observed_clock: float
    frame: Frame


class Sight:
    def __init__(
        self,
        directory: Path,
        capture: Callable[[], AsyncGenerator[Frame, None]],
        identify: Callable[[str], Awaitable[str]],
        *,
        clock: Callable[[], float] = monotonic,
    ) -> None:
        self._capture = capture
        self._identify = identify
        self._clock = clock
        self._db = directory / "core-preferences.sqlite3"
        self._admin = asyncio.Lock()
        self._task: asyncio.Task[None] | None = None
        self._inference: asyncio.Task[str] | None = None
        self._latest: SightSample | None = None
        self._last_label: tuple[float, str] | None = None
        self._generation = 0
        self._state: SightState = "off"
        self._enabled = False

    def _connect(self) -> sqlite3.Connection:
        if self._db.is_symlink():
            raise OSError("Refusing redirected Core preferences")
        return sqlite3.connect(self._db, timeout=1)

    def _stored(self, enabled: bool | None = None) -> bool:
        with closing(self._connect()) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS sight ("
                "id INTEGER PRIMARY KEY CHECK (id = 1), "
                "enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)))"
            )
            if enabled is not None:
                db.execute(
                    "INSERT OR REPLACE INTO sight VALUES (1, ?)", (int(enabled),)
                )
            entry = db.execute("SELECT enabled FROM sight WHERE id = 1").fetchone()
            return entry is not None and entry[0] == 1

    def start(self) -> None:
        try:
            self._enabled = self._stored()
        except (OSError, sqlite3.Error):
            self._state = "unavailable"
            return
        if self._enabled:
            self._launch()

    def _launch(self) -> None:
        self._state = "starting"
        self._task = asyncio.create_task(self._consume(self._generation))

    async def _consume(self, generation: int) -> None:
        try:
            async with aclosing(self._capture()) as frames:
                async for frame in frames:
                    if generation != self._generation:
                        return
                    if not 0 < len(frame.jpeg) <= 250 * 1024:
                        continue
                    current_ns = time_ns()
                    captured_ns = getattr(frame, "captured_ns", 0) or current_ns
                    age = (current_ns - captured_ns) / 1e9
                    if not 0 <= age <= _FRAME_MAX_AGE:
                        continue
                    self._latest = SightSample(
                        uuid4(),
                        datetime.fromtimestamp(captured_ns / 1e9, UTC),
                        self._clock() - age,
                        frame,
                    )
                    self._state = "ready"
        except Exception:
            # Device errors must not affect Core or reveal native device details.
            pass
        finally:
            if generation == self._generation:
                self._latest = None
                self._last_label = None
                self._state = "unavailable"

    async def stop(self) -> None:
        async with self._admin:
            await self._stop_capture()

    async def _stop_capture(self) -> None:
        self._generation += 1
        self._state = "off"
        self._latest = self._last_label = None
        tasks = [task for task in (self._task, self._inference) if task is not None]
        self._task, self._inference = None, None
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def change(self, enabled: bool) -> dict[str, object]:
        async with self._admin:
            if not enabled:
                self._enabled = False
            try:
                self._enabled = self._stored(enabled)
            except (OSError, sqlite3.Error) as exc:
                detail = (
                    "Could not save the camera setting."
                    if enabled
                    else "The camera was stopped but the preference could not be saved."
                )
                raise HTTPException(503, detail) from exc
            finally:
                if not enabled:
                    # Even a full or inaccessible disk must not prevent stopping.
                    await self._stop_capture()
            if enabled and (self._task is None or self._task.done()):
                self._launch()
            return self.status()

    @property
    def generation(self) -> int:
        return self._generation

    def fresh_sample(self) -> SightSample | None:
        if self._latest and self._is_fresh(self._latest):
            return self._latest
        return None

    def _is_fresh(self, sample: SightSample) -> bool:
        return self._clock() - sample.observed_clock <= _FRAME_MAX_AGE

    def status(self) -> dict[str, object]:
        sample = self.fresh_sample()
        frame = sample.frame if sample else None
        state = "starting" if self._state == "ready" and frame is None else self._state
        return {
            "enabled": self._enabled,
            "state": state,
            "visible_faces": frame.visible_faces if frame else None,
            "lighting": frame.lighting if frame else None,
        }

    def recall(self) -> str | None:
        if (
            self.fresh_sample()
            and self._last_label
            and self._clock() - self._last_label[0] <= 60
        ):
            return self._last_label[1]
        return None

    async def look(self) -> str:
        label, _ = await self.infer(self._identify)
        if label != "unknown object":
            self._last_label = (self._clock(), label)
        return label

    async def infer(
        self, operation: Callable[[str], Awaitable[str]]
    ) -> tuple[str, SightSample]:
        sample = self.fresh_sample()
        if sample is None:
            raise SightUnavailable("stale_frame" if self._latest else "no_frame")
        if self._inference is not None:
            raise SightUnavailable("inference_busy")
        generation = self._generation
        encoded = base64.b64encode(sample.frame.jpeg).decode("ascii")
        task = asyncio.create_task(operation(encoded))
        self._inference = task
        try:
            label = await task
            if generation != self._generation or self._latest is None:
                raise SightUnavailable("capture_stopped")
            if not self._is_fresh(sample):
                raise SightUnavailable("stale_frame")
            return label, sample
        except asyncio.CancelledError:
            if generation == self._generation:
                raise
            raise SightUnavailable("capture_stopped") from None
        finally:
            if self._inference is task:
                self._inference = None
