# Voice And Presence

Voice is now split into two layers:

- the backend-owned presence engine
- browser-based speech recognition and speech synthesis

The presence engine tracks the assistant lifecycle even when the browser is the
piece handling microphone capture.

## Current State

What exists now:

- `GET /api/voice/status` reports voice and wake-word readiness
- `GET /api/presence/status` returns the current assistant lifecycle state
- `GET /api/presence/events` streams lifecycle changes with Server-Sent Events
- `PATCH /api/presence/settings` updates wake/presence configuration in memory
- `POST /api/wake-word/detect` accepts detection events from a local wake engine
- `GET /api/wake-word/status` reports local wake engine readiness
- `POST /api/wake-word/start` and `/api/wake-word/stop` control the local engine
- the frontend subscribes to presence events instead of polling
- wake detection moves the UI into Conversation Mode
- listening, processing, speaking, returning, idle, and sleeping states are shown
- push-to-talk still works as a fallback

## Important Limitation

Mirrage does not ship a trained or hardware-tested wake-word model file yet.

The backend now includes a local wake engine boundary and OpenWakeWord provider
support. Until a real `Hey Mirrage` model and microphone are installed, wake
detection can be tested by calling the detect endpoint manually.

There is also an optional browser wake listener behind:

```text
VITE_EXPERIMENTAL_BROWSER_WAKE_WORD=true
```

Leave it off by default. Browser speech recognition may use browser or operating
system services, so it is not the privacy-first production path.

## Ambient commands

With the mirror’s existing microphone control, or by typing in the assistant,
try “Mirrage, give me my daily briefing,” “Show weather,” “Open calendar,”
“Show what’s playing,” or “Back to the mirror.” An opening command requests a
panel, not an action: it does not start music, change a light, or share data.
Email is not connected and Mirrage does not claim to have read it. Guest and
personal permissions apply the same way as when using the screen.

“Silent mode on” mutes Mirrage’s spoken replies; “Silent mode off” allows replies
again. Neither phrase activates or disables a physical microphone. A typed or
spoken “Hey Mirrage” on its own is not a request.

## Offline voice release requirements

A local wake engine keeps pre-wake audio on the device; it does not make the
browser’s command recognition offline. A fully offline mode also needs a
bundled or installed local recognizer, a visible per-device opt-in, a clear
listening indicator, and a way to turn listening off. If the local recognizer
or the approved model is missing, use typed controls rather than silently
falling back to cloud recognition. Do not advertise hands-free or fully
offline voice until the relevant model, consent controls, and hardware have
been verified. See [the local wake bench](openwakeword.md) for the current
model and licensing limits.


## Presence States

```text
sleeping
idle
wake_detected
listening
processing
speaking
returning_to_idle
```

The frontend treats the backend presence snapshot as the primary state source.
Local browser voice state is only a fallback if the backend is unavailable.

## Wake Word Flow

Production path:

```text
microphone
  -> local wake engine
  -> local model file
  -> hears "Hey Mirrage"
  -> backend emits wake_detected
  -> frontend receives SSE event
  -> browser starts speech recognition
  -> transcript goes to assistant route
  -> assistant response is spoken
  -> backend returns to idle
```

Wake audio should stay inside the local wake engine. Mirrage receives only the
detection event.

## Configuration

Backend:

```text
MIRRAGE_WAKE_WORD_ENABLED=true
MIRRAGE_WAKE_PHRASE="Hey Mirrage"
MIRRAGE_WAKE_WORD_ENGINE=adapter
MIRRAGE_WAKE_WORD_SENSITIVITY=0.55
MIRRAGE_VOICE_MICROPHONE_DEVICE=
MIRRAGE_PRESENCE_INACTIVITY_TIMEOUT_SECONDS=25
MIRRAGE_PRESENCE_AUTOMATIC_SLEEP=true
MIRRAGE_WAKE_ENGINE_ENABLED=false
MIRRAGE_WAKE_ENGINE_PROVIDER=openwakeword
MIRRAGE_WAKE_ENGINE_MODEL_PATH=
MIRRAGE_WAKE_ENGINE_PHRASE="Hey Mirrage"
MIRRAGE_WAKE_ENGINE_SENSITIVITY=0.5
MIRRAGE_WAKE_ENGINE_MICROPHONE=
MIRRAGE_WAKE_ENGINE_SAMPLE_RATE=16000
MIRRAGE_WAKE_ENGINE_FRAME_MS=80
MIRRAGE_WAKE_ENGINE_COOLDOWN_SECONDS=3
```

Frontend:

```text
VITE_EXPERIMENTAL_BROWSER_WAKE_WORD=false
```

## Manual Test

Check wake engine status:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/wake-word/status
```

Default expected status is `disabled`.

Start backend and frontend, then run:

```powershell
$body = @{ phrase = "Hey Mirrage"; engine = "manual-test"; confidence = 0.9 } | ConvertTo-Json
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/wake-word/detect" -Method Post -ContentType "application/json" -Body $body
```

Expected result:

- backend returns `state: wake_detected`
- frontend receives the presence event
- Assistant focus opens
- browser asks for microphone permission if needed
- transcript is sent through the existing assistant endpoint

## Supported Wake Engines

Planned local engines:

| Engine | Notes |
| --- | --- |
| OpenWakeWord | Local, open source, good candidate for Linux mini PC/Raspberry Pi testing |
| Porcupine | Local engine, strong performance, usually needs generated keyword assets |
| Custom adapter | Any local process can call `/api/wake-word/detect` after local detection |

No external audio streaming should happen before wake detection.

More detail:

- [wake-engine.md](wake-engine.md)
- [openwakeword.md](openwakeword.md)
