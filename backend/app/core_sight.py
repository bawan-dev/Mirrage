"""Opt-in native sight. Keep one expiring in-memory frame and no archive."""

from __future__ import annotations

import asyncio
import base64
import sqlite3
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import aclosing, closing
from pathlib import Path
from time import monotonic
from typing import Literal, Protocol

from fastapi import HTTPException

SightState = Literal["off", "starting", "ready", "unavailable"]
_FRAME_MAX_AGE = 4.0


class Frame(Protocol):
    @property
    def jpeg(self) -> bytes: ...
    @property
    def visible_faces(self) -> int | None: ...
    @property
    def lighting(self) -> Literal["low", "usable"] | None: ...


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
        self._latest: tuple[float, Frame] | None = None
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
                    self._latest = (self._clock(), frame)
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

    def _fresh(self) -> Frame | None:
        if self._latest and self._clock() - self._latest[0] <= _FRAME_MAX_AGE:
            return self._latest[1]
        return None

    def status(self) -> dict[str, object]:
        frame = self._fresh()
        state = "starting" if self._state == "ready" and frame is None else self._state
        return {
            "enabled": self._enabled,
            "state": state,
            "visible_faces": frame.visible_faces if frame else None,
            "lighting": frame.lighting if frame else None,
        }

    def recall(self) -> str | None:
        if (
            self._fresh()
            and self._last_label
            and self._clock() - self._last_label[0] <= 60
        ):
            return self._last_label[1]
        return None

    async def look(self) -> str:
        sample = self._latest
        if sample is None or self._clock() - sample[0] > _FRAME_MAX_AGE:
            raise HTTPException(409, "No fresh camera view.")
        received_at, frame = sample
        if self._inference is not None:
            raise HTTPException(429, "Mirrage is already looking.")
        generation = self._generation
        encoded = base64.b64encode(frame.jpeg).decode("ascii")
        task = asyncio.create_task(self._identify(encoded))
        self._inference = task
        try:
            label = await task
            if (
                generation != self._generation
                or self._latest is None
                or self._clock() - received_at > _FRAME_MAX_AGE
            ):
                raise HTTPException(409, "No fresh camera view.")
            if label != "unknown object":
                self._last_label = (self._clock(), label)
            return label
        except asyncio.CancelledError:
            if generation == self._generation:
                raise
            raise HTTPException(409, "The camera is off.") from None
        finally:
            if self._inference is task:
                self._inference = None
