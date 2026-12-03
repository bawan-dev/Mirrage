# Light brightness through Home Assistant

Mirrage can dim a Shelly dimmer or another dimmable light **when Home Assistant already exposes it as a dimmable `light.*` entity**. An on/off-only switch is not a dimmer; Mirrage won’t show brightness controls for it. Follow the manufacturer’s requirements for dimmer and LED compatibility. Mirrage does not wire, configure, or bypass the safety features of the device.

1. Connect the dimmer to Home Assistant and verify the brightness slider works in Home Assistant first.
2. Use Mirrage’s existing backend-only Home Assistant configuration. Do not put the Home Assistant token in browser settings or demo configuration.
3. Open **Home**, then **Lights and Switches**, choose 1–100%, and press **Apply brightness**. Applying brightness to an off light turns it on. To turn it off, use **Off** instead.
4. Mirrage shows the last level Home Assistant reports. If the command was sent but that level wasn’t observed, refresh and check the light before retrying.

The dedicated API endpoint is `POST /api/smart-home/entities/{entity_id}/brightness`, with body `{"brightness_pct":35}`. It uses the existing low-risk smart-home permission and audit path, requires trusted-device authentication, and requires an active human session on a mirror device. Only an available, dimmable light qualifies. The backend sends one fixed `light.turn_on` action with `brightness_pct`; it never accepts arbitrary Home Assistant actions or a free-form payload. Device state is checked before and after the action. Demo changes stay in the browser and affect no device.

References: [Light integration](https://www.home-assistant.io/integrations/light/), [Light entity capabilities](https://contributors.home-assistant.io/core/entities/light/).
