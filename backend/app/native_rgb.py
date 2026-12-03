"""Optional device-local webcam worker with a bounded binary pipe.

Only iter_rgb() launches a child. No frame is uploaded, printed, or written to
disk. The child accepts no commands; its stdin is only a parent-lifetime pipe.
This adapter does not enumerate or verify infrared or depth capabilities.
"""

from __future__ import annotations

import asyncio
import os
import struct
import subprocess
import sys
import threading
import time
from collections.abc import AsyncIterator
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

_MAX_JPEG = 160 * 1024
_HEADER = struct.Struct("!IBB")
_UNKNOWN = 255
_FIRST_FRAME_TIMEOUT = 12.0
_FRAME_TIMEOUT = 5.0
_SAMPLE_SECONDS = 1.0
_MAX_FACES = 32


class RgbUnavailable(RuntimeError):
    """Local capture or its worker is unavailable."""


@dataclass(frozen=True, slots=True)
class RgbFrame:
    """Latest frame crop and coarse anonymous observations, not identity evidence."""

    jpeg: bytes
    visible_faces: int | None
    lighting: Literal["low", "usable"] | None


async def _read_frame(stream: asyncio.StreamReader) -> RgbFrame:
    size, count, light = _HEADER.unpack(await stream.readexactly(_HEADER.size))
    if (
        not 4 <= size <= _MAX_JPEG
        or (count != _UNKNOWN and count > _MAX_FACES)
        or light not in (0, 1, _UNKNOWN)
    ):
        raise RgbUnavailable("Local camera returned an invalid sample.")
    jpeg = await stream.readexactly(size)
    if not jpeg.startswith(b"\xff\xd8") or not jpeg.endswith(b"\xff\xd9"):
        raise RgbUnavailable("Local camera returned an invalid image.")
    return RgbFrame(
        jpeg=jpeg,
        visible_faces=None if count == _UNKNOWN else count,
        lighting={0: "low", 1: "usable", _UNKNOWN: None}[light],
    )


async def _start_worker() -> asyncio.subprocess.Process:
    permitted = {
        "systemroot",
        "windir",
        "path",
        "temp",
        "tmp",
        "tmpdir",
        "userprofile",
        "appdata",
        "localappdata",
        "home",
        "lang",
        "lc_all",
    }
    return await asyncio.create_subprocess_exec(
        sys.executable,
        "-u",
        str(Path(__file__).resolve()),
        "--worker",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        limit=_MAX_JPEG + _HEADER.size,
        env={key: val for key, val in os.environ.items() if key.lower() in permitted},
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    )


async def _stop_worker(worker: asyncio.subprocess.Process) -> None:
    # Close the lifetime pipe as well as killing the child; the child watchdog
    # also exits if the OS terminates the backend before this cleanup can run.
    if worker.stdin:
        worker.stdin.close()
    with suppress(ProcessLookupError):
        worker.kill()
    if worker.stdout:
        # Drain any already-buffered frame before awaiting the subprocess; a
        # paused pipe transport can otherwise hold exit completion open.
        while await worker.stdout.read(_MAX_JPEG):
            pass
    await worker.wait()


async def iter_rgb() -> AsyncIterator[RgbFrame]:
    """Read bounded, approximately 1 Hz camera observations until closed.

    Call using contextlib.aclosing to guarantee deterministic cleanup when
    stopping early. Startup and stalled reads fail within a fixed timeout.
    """
    try:
        launch = asyncio.create_task(_start_worker())
        try:
            worker = await asyncio.shield(launch)
        except asyncio.CancelledError:
            # If cancellation races creation, still reap the child we started.
            try:
                worker = await launch
            except (OSError, NotImplementedError):
                pass
            else:
                await _stop_worker(worker)
            raise
    except (OSError, NotImplementedError) as exc:
        raise RgbUnavailable("Local camera worker could not start.") from exc
    try:
        if worker.stdout is None:
            raise RgbUnavailable("Local camera worker did not provide samples.")
        deadline = _FIRST_FRAME_TIMEOUT
        while True:
            try:
                sample = await asyncio.wait_for(_read_frame(worker.stdout), deadline)
            except asyncio.IncompleteReadError as exc:
                raise RgbUnavailable("Local camera or OpenCV is unavailable.") from exc
            except TimeoutError as exc:
                raise RgbUnavailable("Local camera stopped supplying samples.") from exc
            yield sample
            deadline = _FRAME_TIMEOUT
    finally:
        await _stop_worker(worker)


def _parent_guard() -> None:
    # The supervisor never writes to stdin. When the parent or pipe exits,
    # release native device handles via process exit, even if cv2.read is stuck.
    with suppress(OSError):
        sys.stdin.buffer.read(1)
    os._exit(0)


def _worker() -> int:
    try:
        import cv2
    except ImportError:
        return 2

    # Load OpenCV before blocking on the Windows parent-lifetime pipe.
    threading.Thread(target=_parent_guard, daemon=True).start()

    # Zero is the normal desktop camera, not an IR enumeration or selection.
    # Do not switch across devices silently if this one is disabled or busy.
    api = cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY
    capture = cv2.VideoCapture(0, api)
    try:
        if not capture.isOpened():
            return 3
        # Keep the driver's negotiated format. Some DirectShow webcams open
        # successfully but stall their first read after a redundant set().
        # Face analysis and IPC are downscaled and bounded below instead.
        cascade = cv2.CascadeClassifier(
            os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        )
        failures = 0
        while True:
            ok, frame = capture.read()
            if not ok or frame is None or len(frame.shape) != 3 or frame.shape[2] != 3:
                failures += 1
                if failures == 3:
                    return 4
                time.sleep(_SAMPLE_SECONDS)
                continue
            failures = 0
            height, width = frame.shape[:2]
            if min(height, width) < 32:
                return 4
            scale = min(1.0, 480 / max(height, width))
            small = cv2.resize(
                frame,
                (max(1, int(width * scale)), max(1, int(height * scale))),
                interpolation=cv2.INTER_AREA,
            )
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            brightness = float(gray.mean())
            lighting = 0 if brightness < 35 else 1 if brightness <= 230 else _UNKNOWN
            faces = _UNKNOWN
            if lighting == 1 and not cascade.empty():
                detections = cascade.detectMultiScale(
                    gray, scaleFactor=1.15, minNeighbors=5, minSize=(26, 26)
                )
                if len(detections) <= _MAX_FACES:
                    faces = len(detections)

            # Share only a downscaled centered square with the local reasoning
            # consumer. No full frame or identifying features leave the worker.
            side = min(height, width) * 2 // 3
            x0, y0 = (width - side) // 2, (height - side) // 2
            crop = frame[y0 : y0 + side, x0 : x0 + side]
            if side > 384:
                crop = cv2.resize(crop, (384, 384), interpolation=cv2.INTER_AREA)
            success, encoded = cv2.imencode(
                ".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 72]
            )
            if success and 4 <= encoded.nbytes <= _MAX_JPEG:
                data = encoded.tobytes()
                sys.stdout.buffer.write(_HEADER.pack(len(data), faces, lighting))
                sys.stdout.buffer.write(data)
                sys.stdout.buffer.flush()
            time.sleep(_SAMPLE_SECONDS)
    finally:
        capture.release()


if __name__ == "__main__" and sys.argv[1:] == ["--worker"]:
    # Do not run Python finalizers while the watchdog is blocked on its pipe.
    os._exit(_worker())
