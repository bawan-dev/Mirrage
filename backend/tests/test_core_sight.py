"""Privacy and lifecycle checks for camera service; no physical hardware."""

import asyncio
from dataclasses import dataclass

import pytest
from fastapi import HTTPException

from backend.app.core_sight import Sight


@dataclass(frozen=True)
class Sample:
    jpeg: bytes = b"fixture-frame-which-is-never-written"
    visible_faces: int | None = 2
    lighting: str | None = "usable"


def test_camera_off_is_durable_and_shutdown_releases_source(tmp_path):
    async def run():
        joined = asyncio.Event()
        released = asyncio.Event()

        async def source():
            joined.set()
            try:
                yield Sample()
                await asyncio.Future()
            finally:
                released.set()

        async def label(_):
            return "pillow"

        first = Sight(tmp_path, source, label)
        first.start()
        await asyncio.sleep(0)
        assert not joined.is_set()
        await first.change(True)
        await joined.wait()
        assert first.status()["visible_faces"] == 2
        assert await first.look() == "pillow"
        assert first.recall() == "pillow"
        await first.stop()
        assert released.is_set()

        joined.clear()
        released.clear()
        restored = Sight(tmp_path, source, label)
        restored.start()
        await joined.wait()
        assert restored.recall() is None
        assert restored.status()["enabled"]
        off = await restored.change(False)
        assert released.is_set()
        assert off == {
            "enabled": False,
            "state": "off",
            "visible_faces": None,
            "lighting": None,
        }
        await restored.stop()

        joined.clear()
        disabled = Sight(tmp_path, source, label)
        disabled.start()
        await asyncio.sleep(0)
        assert not joined.is_set()
        assert not disabled.status()["enabled"]
        assert (
            b"fixture-frame" not in (tmp_path / "core-preferences.sqlite3").read_bytes()
        )

    asyncio.run(run())


def test_stale_frames_do_not_answer_and_off_cancels_inference(tmp_path):
    async def run():
        now = 10.0
        claimed = asyncio.Event()
        release = asyncio.Event()
        second_frame = asyncio.Event()

        async def source():
            yield Sample()
            await second_frame.wait()
            yield Sample()
            await asyncio.Future()

        async def identify(_):
            claimed.set()
            try:
                await asyncio.Future()
            finally:
                release.set()

        sight = Sight(tmp_path, source, identify, clock=lambda: now)
        sight.start()
        await sight.change(True)
        await asyncio.sleep(0)
        now = 15.0
        assert sight.status()["visible_faces"] is None
        with pytest.raises(HTTPException) as error:
            await sight.look()
        assert error.value.status_code == 409
        second_frame.set()
        await asyncio.sleep(0)
        result = asyncio.create_task(sight.look())
        await claimed.wait()
        await sight.change(False)
        assert release.is_set()
        with pytest.raises(HTTPException) as error:
            await result
        assert error.value.status_code == 409
        assert sight.recall() is None

    asyncio.run(run())


def test_failed_adapter_isolated_from_core_and_never_invents_view(tmp_path):
    async def run():
        async def broken():
            raise OSError("Internal fixture detail")
            yield Sample()

        async def not_used(_):
            raise AssertionError("no inference without a fresh frame")

        sight = Sight(tmp_path, broken, not_used)
        sight.start()
        await sight.change(True)
        await asyncio.sleep(0)
        assert sight.status()["state"] == "unavailable"
        assert sight.status()["visible_faces"] is None
        with pytest.raises(HTTPException):
            await sight.look()
        await sight.change(False)

    asyncio.run(run())


def test_new_frame_cannot_make_expired_inference_fresh(tmp_path):
    async def run():
        now = 0.0
        received = asyncio.Event()
        release = asyncio.Event()
        frames = asyncio.Queue()

        async def source():
            while True:
                yield await frames.get()

        async def label(encoded):
            received.set()
            await release.wait()
            return "pillow"

        sight = Sight(tmp_path, source, label, clock=lambda: now)
        await sight.change(True)
        try:
            await frames.put(Sample())
            await asyncio.sleep(0)
            task = asyncio.create_task(sight.look())
            await received.wait()
            now = 5.0
            await frames.put(Sample(visible_faces=1))
            await asyncio.sleep(0)
            assert sight.status()["visible_faces"] == 1
            release.set()
            with pytest.raises(HTTPException) as error:
                await task
            assert error.value.status_code == 409
            assert sight.recall() is None
            assert await sight.look() == "pillow"
        finally:
            await sight.stop()

    asyncio.run(run())
