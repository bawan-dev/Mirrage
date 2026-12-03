# Ambient arrival greetings

The preview uses synthetic **arrival** and **departure** buttons. It begins disabled, never activates a mic or camera, makes no network requests, and does not unlock anything. Enable the preview, simulate an arrival, then try Silent mode. The preview always uses a generic greeting. A later live integration must use the same privacy policy, without mapping an untrusted signal to identity.

- Match a fresh, explicitly configured occupancy source. Reject replay, stale, future and out-of-order observations.
- React only to an unoccupied-to-occupied transition and wait at least 90 seconds between greetings. Do not greet again while a person remains in the room, or queue a suppressed greeting for later.
- Require opt-in and suppress the entire greeting, including audio, in Silent mode. The preview only shows text; there is no automatic audio path.
- Determine morning, afternoon or evening from mirror-local time. A valid, recently verified session can supply an explicitly permitted name only through an independent trust path, never via presence, Bluetooth or face matching. The policy also requires approval linked to the current arrival timestamp, so a prior visitor's unlocked session does not name the next person. The preview deliberately does not read identity.

## Existing sensor integration and what remains

The [assistant presence service](wake-word-presence.md) is a lifecycle stream: it represents wake, listening, processing and sleep, not whether a human is in the room. Browser input, wake-word events, and the [RGB Face Lab](local-face-lab.md) are not equivalent to anonymous occupancy and are not identity proof.

[Smart home](smart-home.md) can read Home Assistant sensors, including `binary_sensor`, through permission-guarded requests. There is no configured occupancy subscription or allowlisted room-sensor adapter in this implementation. To connect one later, select a single approved room's non-identifying presence sensor, learn its current state quietly at startup/reconnect, emit a fresh transition only after a confirmed absence and arrival, and never send sensor events off-device just for greeting. Test wrong entity, stale and unavailable state, reconnection, repeated motion, pets, and real placements before enabling on hardware. A sensor may be PIR or mmWave depending on the room, but neither supplies identity. No camera, illuminator, night-vision or liveness capability is implied. Do not advertise automatic greetings as shipped until a real sensor source is connected and verified.

Automated synthetic tests: `cd frontend; node --test tests/ambient-greeting.test.mjs`.
