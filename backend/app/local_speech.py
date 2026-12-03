"""Speak a local test reply through Windows, independent of browser autoplay."""

import asyncio
import base64
import os
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from backend.app.local_voice import is_local_voice_socket
from backend.app.warm_voice import warm_voice_command

router = APIRouter()
_speaking = False

# Text is supplied as data through stdin. SAPI flag 16 treats it as plain text.
_SAPI = r"""
$ErrorActionPreference = 'Stop'
$encoded = [Console]::ReadLine()
$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded))
$voice = New-Object -ComObject SAPI.SpVoice
$british = $voice.GetVoices('Language=809')
if ($british.Count -gt 0) { $voice.Voice = $british.Item(0) }
$voice.Speak($text, 16) | Out-Null
"""


async def _start_speech(command=None):
    powershell = Path(os.environ["SystemRoot"]) / (
        "System32/WindowsPowerShell/v1.0/powershell.exe"
    )
    if command is None:
        command = (
            str(powershell),
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            _SAPI,
        )
    return await asyncio.create_subprocess_exec(
        *command,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


@router.websocket("/api/local-speech")
async def local_speech(socket: WebSocket):
    global _speaking
    if sys.platform != "win32" or not is_local_voice_socket(socket):
        await socket.close(code=1008)
        return
    await socket.accept()
    if _speaking:
        await socket.send_json({"event": "error"})
        await socket.close()
        return
    _speaking = True
    process = done = disconnected = None
    try:
        text = (await asyncio.wait_for(socket.receive_text(), timeout=3)).strip()
        if not 0 < len(text) <= 1400:
            await socket.close(code=1008)
            return
        payload = base64.b64encode(text.encode("utf-8")) + b"\n"
        disconnected = asyncio.create_task(socket.receive())
        warm_voice = warm_voice_command()
        success = False
        for command in (warm_voice, None) if warm_voice else (None,):
            try:
                process = await _start_speech(command)
            except OSError:
                continue
            done = asyncio.create_task(process.communicate(payload))
            finished, _ = await asyncio.wait(
                (done, disconnected), timeout=65, return_when=asyncio.FIRST_COMPLETED
            )
            if disconnected in finished:
                return
            success = done in finished and process.returncode == 0
            if success or done not in finished:
                break
        await socket.send_json({"event": "done" if success else "error"})
        await socket.close()
    except (TimeoutError, OSError, RuntimeError, KeyError):
        await socket.send_json({"event": "error"})
        await socket.close()
    except WebSocketDisconnect:
        pass
    finally:
        if disconnected is not None and not disconnected.done():
            disconnected.cancel()
        if process is not None and process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.wait()
        if done is not None:
            await asyncio.gather(done, return_exceptions=True)
        _speaking = False
