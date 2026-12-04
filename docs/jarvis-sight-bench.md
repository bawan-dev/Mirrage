# Jarvis Phase B: sight and voice bench

Core now has an opt-in native camera path for the Windows development profile. Its lifetime is independent of the display. The browser asks Core for observations; it does not get a video feed. Ordinary Core interaction does not expose Room mode. The older Household launcher still contains the original tests.

## Camera setup and acceptance

1. Start and stop Core once. Install the optional camera wheel in the Core worktree's dedicated Python environment, not in your system Python:
   ```powershell
   python -m venv --system-site-packages .venv
   .\.venv\Scripts\python.exe -m pip install --only-binary=:all: opencv-python-headless==4.14.0.94
   ```
   The source is the [OpenCV wheel project](https://pypi.org/project/opencv-python-headless/). For a clean machine, install the normal backend requirements in the venv as well. The optional Moondream model is needed for object questions, not for anonymous face counting.
2. Camera is off by default. For this development build, a signed-in Windows user may run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Set-Mirrage-Core-Camera.ps1 -Action Enable` and enter the confirmation while Core is stopped. The verified owner can also opt in via the mirror controls once authenticated. There is no need to enable it for each use. On a real bench use the camera's physical indicator or shutter; this build does not simulate a hardware indicator.
3. While the opted-in Core is running, ask “How many people can you see?” or “What am I holding?” Use “What did I just show you?” for the recent object label. Count means detectable faces in view, not room occupancy; low light and sideways faces can produce uncertainty. The prototype does not identify household members through the native adapter or understand every visual question.
4. “Stop looking” or the camera-off control releases the worker and clears the frame and recent label. The off setting survives restart. If the display is unavailable, use the physical shutter or stop Core; use `-Action Disable` to set off while stopped.

Core keeps the latest downscaled full frame in memory. A current visual question that passes capability selection sends that one frame and the actual question to the fixed loopback Moondream provider. Core checks the age of the exact frame at inference completion. A recent visual reply is labelled historical and comes from a short-lived text observation scoped to the mirror, session and conversation. No frames or visual replies are written to disk. Disabling capture cancels in-flight vision and clears recent visual context. The public demo cannot request native capture or its local backend.

Native capture is currently a desktop default-camera probe, not a validated RGB/IR selector. Windows reported separate FHD WebCam and IR Camera devices and a microphone array. No physical frames or audio were acquired during development. Next use [Microsoft's MediaFrameReader interfaces](https://learn.microsoft.com/en-us/windows/apps/develop/camera/process-media-frames-with-mediaframereader) to verify declared RGB/IR/depth sources, stream formats and Windows Hello coexistence before making IR claims.

## Voice

The native PCM worker is tested with synthetic bytes and remains disconnected from automatic startup. The old browser/Vosk path is still the working voice bench. Preserve its one-utterance handling while moving microphone ownership out of the display. Only evaluate echo cancellation and barge-in with a consented real microphone and speaker test; the current browser implementation suppresses input during playback. Candidate components and native capture references: [Vosk mic example](https://github.com/alphacep/vosk-api/blob/master/python/example/test_microphone.py), [sounddevice raw streams](https://python-sounddevice.readthedocs.io/en/latest/api/raw-streams.html), [Silero VAD](https://github.com/snakers4/silero-vad), and [Microsoft acoustic echo cancellation sample](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/acousticechocancellation/). Check wake-model and voice-model distribution licences before retail bundling.

Do not mark Phase B complete until real capture, one-sentence wake and delivery, safe follow-up, interruption, echo, and release have been demonstrated on actual hardware. No consumer enrolment, private memory expansion, or monitored-proactive task implementation is claimed by this slice.
