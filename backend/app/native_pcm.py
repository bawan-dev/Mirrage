"""Explicit optional microphone capture, independent of the browser.

The worker sends fixed-size PCM over a private bounded pipe, never audio files,
logs, or sockets. This module does not start itself or implement acoustic echo
cancellation. Callers own consent and must close the iterator on shutdown.
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
import threading
from collections.abc import AsyncIterator
from contextlib import suppress
from pathlib import Path

SAMPLE_RATE = 16_000
BLOCK_FRAMES = 1_600
BLOCK_BYTES = BLOCK_FRAMES * 2
_FIRST_TIMEOUT = 8.0
_READ_TIMEOUT = 2.0


class PcmUnavailable(RuntimeError):
    """Local microphone worker or audio input is unavailable."""


async def _start_worker() -> asyncio.subprocess.Process:
    allowed = {
        "systemroot",
        "windir",
        "path",
        "temp",
        "tmp",
        "userprofile",
        "appdata",
        "localappdata",
        "home",
    }
    return await asyncio.create_subprocess_exec(
        sys.executable,
        "-u",
        str(Path(__file__).resolve()),
        "--worker",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env={key: value for key, value in os.environ.items() if key.lower() in allowed},
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        limit=BLOCK_BYTES * 2,
    )


async def _reap(worker: asyncio.subprocess.Process) -> None:
    if worker.stdin:
        worker.stdin.close()
    with suppress(ProcessLookupError):
        worker.kill()
    if worker.stdout:
        while await worker.stdout.read(BLOCK_BYTES):
            pass
    await worker.wait()


async def iter_pcm() -> AsyncIterator[bytes]:
    """Yield little-endian signed int16 mono blocks at 16 kHz for LocalVoice.feed.

    Use with contextlib.aclosing to release the native process on an early exit.
    Overrun fails the stream instead of silently concatenating disjoint audio.
    """
    launch = asyncio.create_task(_start_worker())
    try:
        worker = await asyncio.shield(launch)
    except asyncio.CancelledError:
        # A cancellation during process creation must not leave the child alive.
        try:
            worker = await launch
        except (OSError, NotImplementedError):
            pass
        else:
            await _reap(worker)
        raise
    except (OSError, NotImplementedError) as exc:
        raise PcmUnavailable("Could not start local microphone worker.") from exc

    try:
        if worker.stdout is None:
            raise PcmUnavailable("Local microphone worker has no stream.")
        deadline = _FIRST_TIMEOUT
        while True:
            try:
                pcm = await asyncio.wait_for(
                    worker.stdout.readexactly(BLOCK_BYTES), deadline
                )
            except asyncio.IncompleteReadError as exc:
                raise PcmUnavailable(
                    "Local microphone or audio adapter unavailable."
                ) from exc
            except TimeoutError as exc:
                raise PcmUnavailable(
                    "Local microphone stopped supplying audio."
                ) from exc
            yield pcm
            deadline = _READ_TIMEOUT
    finally:
        await _reap(worker)


def _watch_parent() -> None:
    with suppress(OSError):
        sys.stdin.buffer.read(1)
    os._exit(0)


def _worker() -> int:
    if os.name != "nt" or sys.byteorder != "little":
        return 2
    threading.Thread(target=_watch_parent, daemon=True).start()
    try:
        import sounddevice as sd
    except (ImportError, OSError):
        return 3

    # No callback queue. A slow reader backpressures the pipe; PortAudio
    # reports an overrun and the worker exits rather than using stale audio.
    try:
        with sd.RawInputStream(
            samplerate=SAMPLE_RATE, blocksize=BLOCK_FRAMES, channels=1, dtype="int16"
        ) as microphone:
            while True:
                samples, overflow = microphone.read(BLOCK_FRAMES)
                if overflow or len(samples) != BLOCK_BYTES:
                    return 4
                sys.stdout.buffer.write(samples)
                sys.stdout.buffer.flush()
    except (OSError, sd.PortAudioError):
        return 5


if __name__ == "__main__" and sys.argv[1:] == ["--worker"]:
    raise SystemExit(_worker())
