# Mirrage premium product brief

**Decision:** Treat £1,000 as a candidate retail price for the finished physical product, not a price for the application alone. Design one plug-in mirror for a dry dressing room or entryway, one size and one finish. The new Jarvis direction is camera-capable, but the early software and glass bench can be tested with all sensing off. Hardware, delivery, support and proof of weekly use have to earn the price.

## What the customer is buying

**A beautifully made mirror that quietly gets you ready for the day.** It should look like furniture when idle, remain a useful mirror with no internet, and show personal information only in a deliberately unlocked personal session. Keep core routines subscription-free as a product goal. Optional online services must be distinguishable from core functions. Do not sell hands-free wake, offline AI, microphone disconnection, water resistance or an update term as shipped until individually verified.

- **Object:** neutral reflection, display that disappears when off, robust frame with a flush fit, serviceable electronics, concealed but serviceable cable routing, and an independently assessed mount.
- **Experience:** a minimal clock, then one meaningful briefing. Personal calendar and context stay behind an authenticated session. Guest view hides them; returning home or locking never exposes a personal detail.
- **Trust:** any production camera must be opt-in and process locally by default, with a visible sensing indicator and accessible physical shutter. The mirror must still be usable with the camera off. If a mic ships, provide a tested physical disconnect and visible mic state. Software mute and a physical disconnect are different promises. Document exactly what stays on the device, what leaves and why.
- **Ownership:** clear mounting instructions, supported repair or replacement path, tracked collection for heavy returns, and a funded, published security-update commitment before sales.

See [physical build](../hardware/physical-build.md), [mirror glass](../hardware/mirror-glass.md), [thermal design](../hardware/thermal-design.md) and [deployment](deployment.md) for the existing engineering notes. The premium prototype is software; these physical targets remain unverified.

The [Jarvis architecture audit](jarvis-architecture-audit.md) tracks the native perception, consent and independent household gates. The camera-capable direction is not proof of a working native infrared sensor or a retail-ready biometric system.

## What makes £1,000 plausible

UK price anchors checked 3 December 2026. Product listings and promotions can change.

| Adjacent product | Observed price | What the comparison establishes |
| --- | ---: | --- |
| [ProofVision 32-inch mirrored bathroom television](https://www.klbbathrooms.co.uk/product/proofvision-premium-32-waterproof-smart-bathroom-tv-with-webos-mirror/) | £967.50 | Buyers can see mirror-finish electronics near this price; this is an entertainment product, not a private daily assistant. |
| [MAGIC AI Fitness Smart Mirror](https://magic.fit/products/magic-ai-fitness-smart-mirror) | £999 promotional listing | A smart mirror can have a clear reason to exist at this price. Its proposition is camera-based coaching, not general mirror automation. |
| [Echo Show 15 at John Lewis](https://www.johnlewis.com/amazon-echo-show-15-2nd-gen-smart-speaker-with-15-6-inch-full-hd-screen-alexa-early-access-voice-recognition-control-with-alexa-voice-remote-white/p112963562) | £299.99 | Software widgets and general voice controls are much cheaper. Mirrage must win on the physical object, private daily routine and ownership experience. |

None of these establish demand for Mirrage. Show prospects a working unit and the actual price, not a render with a hypothetical price. Aim for at least 3 of 10 qualified prospects to make a concrete reservation decision before funding a batch; do not take money until readiness, terms and refunds are in place.

## Unit economics to test

Illustrative direct-to-consumer model for £1,000 including [20% VAT](https://www.gov.uk/vat-rates), if applicable. These are assumptions, not supplier quotes or financial forecasts.

| Per unit | Model |
| --- | ---: |
| Revenue excluding VAT | £833.33 |
| Landed hardware, assembly and protective packaging | £350.00 |
| Outbound delivery | £45.00 |
| Payment costs | £22.00 |
| Expected warranty and return reserve | £65.00 |
| Support and online-service reserve | £30.00 |
| Total variable cost | £512.00 |
| Contribution before acquisition and fixed costs | £321.33 |
| Contribution after illustrative £100 acquisition cost | £221.33 |

Target **under £380 landed and boxed** to retain about 35% contribution before acquisition at the other assumptions above. Run sensitivities for breakage, heavy-item return collection and support hours. Compliance, tooling, insurance, software maintenance and other fixed costs still have to be funded. Do not use a packaging assumption to justify an initial production order.

## Evidence required before saying it earns the price

| Gate | Proposed acceptance target | Evidence to save |
| --- | --- | --- |
| Glass and display | Core UI readable at 1 m in representative daylight; at least 8 of 10 testers fail to pick out the powered-off panel outline under tested lighting. Reflection stays neutral and undistorted over the useful area. | Same-angle photos of prototype powered on and off; tester score sheet with lighting and position. |
| Audio and privacy | At least 90% of a small fixed prompt set understood at 1 m under typical background noise. Guest and post-lock tests expose no private names or calendar events. If fitted, hardware mic cutoff captures no audio. | Prompt outcomes, auth/session regression tests, hardware mic verification from the prototype. |
| Offline and recovery | Clock and baseline mirror functions remain usable over 24 hours without WAN; network-only data explicitly indicates unavailable or stale. Verify 100 interrupted power/network cycles without boot loops or data loss, plus update rollback. | Fault log, recovery timing and unrecovered failure counts. |
| Hardware and service | Independent safety review covers the finished product and its mounting, not just one supplied component. Validate protective packaging and heavy returns; treat early parcel tests as an engineering fault screen, not a breakage-rate estimate. | Assessment and reports, supplier quotes, packaging trials, service and collection rehearsal. |
| Small home trial | Ten suitable homes for 30 days before volume production. Track daily use, privacy failures, crash recovery, real support time and actual purchase intent. | Consent-based trial measurements, issue log, close-out interviews and price responses. |

Before offering a connected finished unit for sale, obtain assessment for applicable electrical, radio/EMC, mechanical, data and connected-product requirements in the intended territory. Start with [GOV.UK electrical equipment guidance](https://www.gov.uk/government/publications/electrical-equipment-safety-regulations-2016/electrical-equipment-safety-regulations-2016-great-britain) and [connectable-product security guidance](https://www.gov.uk/guidance/regulations-consumer-connectable-product-security). Do not imply certification, waterproofing, bathroom installation or a warranty term before they are supported.

## Build order

1. Reproduce the software demo on a screen with fake people and calendars. Record one briefing, one guest transition and one offline fallback. Separate the mock demo from any real provider evidence.
2. Bench-test an existing display behind representative glass before choosing the final panel or ordering a frame. Measure readability, mic pickup and temperature before making the enclosure permanent. Use the [optical bench kit](../hardware/optical-bench.md) for the first screen and sample comparison.
3. Build and assess one complete dry-room unit. Then test delivery, returns and a small home trial. Move to paid production only when the evidence, quoted costs and supported service model agree.
