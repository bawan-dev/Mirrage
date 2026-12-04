"""Synthetic native audio worker tests; do not load PortAudio or a device."""

import asyncio
import os
import subprocess
import sys
from contextlib import aclosing

import pytest

from backend.app import native_pcm


def _worker_fixture(monkeypatch, script):
    workers = []
    ready = asyncio.Event()

    async def spawn():
        worker = await asyncio.create_subprocess_exec(
            sys.executable,
            "-u",
            "-c",
            script,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        workers.append(worker)
        ready.set()
        return worker

    monkeypatch.setattr(native_pcm, "_start_worker", spawn)
    return workers, ready


def test_exact_vosk_sized_block_and_close_reap_worker(monkeypatch):
    async def run():
        pcm = b"\x01\x00" * 1_600
        script = f"import sys, time; sys.stdout.buffer.write({pcm!r}); time.sleep(60)"
        workers, _ = _worker_fixture(monkeypatch, script)
        async with aclosing(native_pcm.iter_pcm()) as blocks:
            assert await anext(blocks) == pcm
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_incomplete_audio_fails_instead_of_emitting_partial_block(monkeypatch):
    async def run():
        workers, _ = _worker_fixture(monkeypatch, "print('partial', end='')")
        async with aclosing(native_pcm.iter_pcm()) as blocks:
            with pytest.raises(native_pcm.PcmUnavailable, match="unavailable"):
                await anext(blocks)
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_cancel_reaps_stalled_worker(monkeypatch):
    async def run():
        workers, ready = _worker_fixture(monkeypatch, "import time; time.sleep(60)")
        async with aclosing(native_pcm.iter_pcm()) as blocks:
            reading = asyncio.create_task(anext(blocks))
            await asyncio.wait_for(ready.wait(), 5)
            reading.cancel()
            with pytest.raises(asyncio.CancelledError):
                await asyncio.wait_for(reading, 5)
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_start_deadline_reaps_blocked_worker(monkeypatch):
    async def run():
        workers, _ = _worker_fixture(monkeypatch, "import time; time.sleep(60)")
        monkeypatch.setattr(native_pcm, "_FIRST_TIMEOUT", 0.15)
        async with aclosing(native_pcm.iter_pcm()) as blocks:
            with pytest.raises(native_pcm.PcmUnavailable, match="stopped supplying"):
                await anext(blocks)
        assert workers[0].returncode is not None

    asyncio.run(run())


def test_spawn_failure_is_unavailable(monkeypatch):
    async def run():
        async def fail():
            raise OSError("private diagnostic")

        monkeypatch.setattr(native_pcm, "_start_worker", fail)
        async with aclosing(native_pcm.iter_pcm()) as blocks:
            with pytest.raises(native_pcm.PcmUnavailable, match="Could not start"):
                await anext(blocks)

    asyncio.run(run())
