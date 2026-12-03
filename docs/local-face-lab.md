# Local face recognition lab

This is an opt-in, single-person resemblance experiment. It is not sign-in, liveness
detection, identification of strangers, or permission to display private context.
It never issues an interaction session or sends a result to the server.

## Install and test

1. With Node 22+ and system `tar` available, run
   `node frontend/scripts/setup-face-model.mjs` from the repository root.
   This downloads `@vladmandic/face-api@1.7.15` from the official npm registry,
   checks the pinned SHA-512 archive integrity, and copies the browser runtime
   and exactly three models to `frontend/public/face-models`. The assets are
   not checked into Git. Keep the accompanying upstream license alongside them.
2. Start the development frontend or rebuild the production frontend. Run
   the installer before the frontend build/image copy if you intentionally
   want it in a deployment. The assets are then served at the same origin:
   at inference time no CDN, external provider or camera upload is used.
3. Open the experiment, read the explanation, then explicitly enable the
   check and select **Enrol my face** with only yourself in frame. Use an HTTPS
   origin or localhost; HTTP on a different LAN host won't normally expose a
   usable camera. Open the mechanical shutter before capture. The camera is
   asked for one frame without audio and its stream ends before inference.
4. Use **Check my face** for a second capture. The result is only a local
   educational signal; the mirror's separate privacy lock is unchanged.
   **Forget my face**, disabling consent, closing the panel, or refreshing
   clears the in-memory face template. There is no cross-restart recognition
   and no login identifier is associated with the template.

To test decision logic without a camera or real face:
`cd frontend; node --test tests/face-match.test.mjs`.


In a development build, open `/tests/face-model-smoke.html` after installing
the model pack. The real browser runtime should load the local models,
reject a synthetic blank frame, and clear its canvas. No camera is used in
this check. Switching away from the mirror page during a capture cancels
it rather than continuing in the background.

## Limits before any home trial

The optional libraries and models are third-party prototype assets, not a
security boundary. Confirm ongoing maintenance and model licensing,
and run privacy/legal review before enrolling other people or shipping.
There is no photo/replay resistance or calibrated accuracy claim. Do not
remove the explicit confirmation in front of private information. Do not
treat a camera permission prompt or browser indicator as a physical sensor
disconnect. Use an accessible hardware shutter and the expected secure
kiosk origin.
