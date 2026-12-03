# Local room-object identification

The Household bench uses Ollama's local `moondream:1.8b` vision model for a
single, requested view of an object. It does not classify a live stream,
share a camera frame with a cloud model, identify people, or unlock anything.

## Install prerequisites on Windows

Install the optional Pillow dependency into the Python environment used by the
launcher, if missing, and pull the local model once (about 1.7 GB):

```powershell
python -m pip install Pillow==12.2.0
ollama pull moondream:1.8b
```

If Ollama is not on PATH, use the `ollama.exe` in the user's existing Ollama
installation. Keep the local Ollama service running. The route uses only
`http://127.0.0.1:11434`, with environmental proxy settings ignored.

## What happens to the image

After the user asks for identification, Mirrage takes a single centred object
view. The local endpoint rejects non-Household requests and any origin other
than the launcher origin. It accepts only bounded JPEGs, re-encodes them
without metadata, and makes one local request. The frame is held in memory,
not in a Mirrage file, cache, or conversation history. It returns a short
common object label or `unknown object`; no face identity, raw model prose,
or text from the image is returned. A non-response is not an identification.

This is a small model with a limited vocabulary. Keep the target centered,
reduce clutter, and use normal light. It may take several seconds on the first
request and is not reliable enough for decisions about safety or access.

Model: [Ollama Moondream](https://ollama.com/library/moondream).
