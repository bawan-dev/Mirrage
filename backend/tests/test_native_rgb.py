"""Exercise native capture protocol and process lifetimes without a camera."""

import asyncio
import os
import subprocess
import sys
from contextlib import aclosing

import pytest

from backend.app import native_rgb

_JPEG = b"\xff\xd8example\xff\xd9"


def test_rgb_ipc_yields_only_bounded_valid_metadata_and_jpeg():
    async def run():
        stream = asyncio.StreamReader()
        stream.feed_data(native_rgb._HEADER.pack(len(_JPEG), 2, 1, 123) + _JPEG)
        stream.feed_data(native_rgb._HEADER.pack(len(_JPEG), 255, 255, 0) + _JPEG)
        stream.feed_eof()
        assert await native_rgb._read_frame(stream) == native_rgb.RgbFrame(
            _JPEG, 2, "usable", 123
        )
        assert await native_rgb._read_frame(stream) == native_rgb.RgbFrame(
            _JPEG, None, None
        )

    asyncio.run(run())


@pytest.mark.parametrize(
    ("size", "face_count", "lighting", "data"),
    [
        (0, 0, 1, b""),
        (2**32 - 1, 0, 1, b""),
        (4, 33, 1, b""),
        (4, 0, 9, b""),
        (4, 0, 1, b"oops"),
    ],
)
def test_rgb_headers_reject_invalid_metadata_before_waiting_for_data(
    size, face_count, lighting, data
):
    async def run():
        stream = asyncio.StreamReader()
        stream.feed_data(native_rgb._HEADER.pack(size, face_count, lighting, 0) + data)
        with pytest.raises(native_rgb.RgbUnavailable):
            await asyncio.wait_for(native_rgb._read_frame(stream), 0.2)

    asyncio.run(run())


def _fake_worker(monkeypatch, content, *, hang=True):
    workers = []
    ready = asyncio.Event()

    async def start():
        code = (
            f"import sys, time; sys.stdout.buffer.write({content!r}); "
            "sys.stdout.buffer.flush()"
        )
        if hang:
            code += "; time.sleep(60)"
        worker = await asyncio.create_subprocess_exec(
            sys.executable,
            "-u",
            "-c",
            code,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        workers.append(worker)
        ready.set()
        return worker

    monkeypatch.setattr(native_rgb, "_start_worker", start)
    return workers, ready


def test_closing_after_first_frame_reaps_process(monkeypatch):
    async def run():
        packet = native_rgb._HEADER.pack(len(_JPEG), 0, 0, 0) + _JPEG
        workers, _ = _fake_worker(monkeypatch, packet)
        async with aclosing(native_rgb.iter_rgb()) as frames:
            assert await anext(frames) == native_rgb.RgbFrame(_JPEG, 0, "low")
            assert workers[0].returncode is None
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_cancel_reaps_blocked_camera_process(monkeypatch):
    async def run():
        workers, ready = _fake_worker(monkeypatch, b"")
        async with aclosing(native_rgb.iter_rgb()) as frames:
            reader = asyncio.create_task(anext(frames))
            await asyncio.wait_for(ready.wait(), 6)
            reader.cancel()
            with pytest.raises(asyncio.CancelledError):
                await asyncio.wait_for(reader, 6)
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_timeout_reaps_blocked_camera_process(monkeypatch):
    async def run():
        workers, _ = _fake_worker(monkeypatch, b"")
        monkeypatch.setattr(native_rgb, "_FIRST_FRAME_TIMEOUT", 0.15)
        async with aclosing(native_rgb.iter_rgb()) as frames:
            with pytest.raises(native_rgb.RgbUnavailable, match="stopped supplying"):
                await anext(frames)
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_unavailable_camera_reports_failure_and_reaps_process(monkeypatch):
    async def run():
        workers, _ = _fake_worker(monkeypatch, b"", hang=False)
        async with aclosing(native_rgb.iter_rgb()) as frames:
            with pytest.raises(native_rgb.RgbUnavailable, match="unavailable"):
                await anext(frames)
        assert workers[0].returncode is not None

    asyncio.run(run())
