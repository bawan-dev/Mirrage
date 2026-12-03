# Offline wake phrase experiment

This file-only command checks whether a short local WAV contains a standalone
“Hey Mirrage” utterance. It is an opt-in proof for Windows or the future mirror
host, not integrated with browser speech, an identity system, or a
production wake-word detector. Starting Mirrage
normally does not run this code or import the optional dependency.

## Set up once

1. Install the optional SDK in your project environment:
   `python -m pip install vosk==0.3.45`
2. Download and unpack
   [vosk-model-small-en-us-0.15](https://alphacephei.com/vosk/models)
   (roughly 40 MB download, Apache-2.0). Keep the weights out of source
   control. The [Vosk API](https://github.com/alphacep/vosk-api) is also
   Apache-2.0. Mirror the upstream notices if you ship the model or SDK.
3. Pass the local directory and a **16 kHz, mono, 16-bit PCM WAV** of at
   most 20 seconds. The command does not download anything at runtime.

```powershell
python -m backend.app.offline_wake --model .\models\vosk-model-small-en-us-0.15 --wav .\synthetic.wav
```

For a test without a microphone, FFmpeg builds that include Flite can create a
synthetic file:

```powershell
ffmpeg -f lavfi -i "flite=text='hey mirage':voice=slt" -ar 16000 -ac 1 synthetic.wav
```

The default word-confidence filter is 0.80; this is an experimental model score,
not a probability that the correct person spoke. Recognition uses a full
vocabulary and accepts exact completed two-word segments rather than forcing
unrelated audio into a wake-only grammar. The command prints match status and
the minimum word confidence on a match, not a transcript. It does not support
a wake phrase combined with a command in the same speech segment.

## Optional live mode

Install the optional microphone binding with `python -m pip install sounddevice`.
Launch this mode manually only when you intend to let this terminal listen:

```powershell
python -m backend.app.offline_wake --model .\models\vosk-model-small-en-us-0.15 --mic
```

No environment variable activates this mode. `--device INDEX` is optional for
an explicitly chosen input. The live command prints `listening` only after the
local input opens. Say “Hey Mirrage” on its own, pause for the `wake` event, then
speak a command. After the first completed command segment or five seconds it
discards the recognizer and returns to listening for the next wake. Ctrl+C stops
the loop and closes the input. The microphone remains open between commands
while the process runs, but the command does not write or send raw audio. It
prints only post-wake command text to the terminal; convenience logging or shell
redirection can retain that text. No command controls the mirror, unlocks it,
calls an assistant, or operates any device.

## Experimental single-word wake

Add `--single-word` to either invocation to match a standalone **“Mirrage”**
instead of “Hey Mirrage.” This is an exact alternative, not an alias: single-word
mode does not also accept the two-word phrase. The more distinctive two-word
phrase remains the default. Pause after saying the name so the recognizer can
close the speech segment before listening for the command.

The local model detected a synthetic standalone “mirage” only with the flag.
In single-word mode it rejected synthetic silence, unrelated speech and “hey
mirage.” These fixtures do not establish a real false-wake or miss rate;
single-word detection especially needs evaluation amid conversation and playback.

## What was verified

Windows x64 and Python 3.11: after separately fetching the package and weights,
the actual CLI accepted the local synthetic phrase “hey mirage” (minimum word
confidence 0.812065) and rejected a locally synthesized “turn on the kitchen
light”, “hey there”, and silence. The same live-loop logic accepted synthetic
streaming PCM for “hey mirage” followed by a pause and emitted “tell me the
time” from the gated command window. No microphone or browser dictation was
used. Unit tests cover exact final phrasing, low/missing confidence, a missing
model, WAV format, stream reset and the hard five-second limit.

Before enabling a hands-free path, measure real false wakes and misses across
voices, distances, noise, playback and accented speech, then test hardware
latency, mute controls, visible listening state and short post-wake capture.
