# Original British butler voice on the Windows bench

The optional British male voice is a local Piper model, not an imitation of an
actor or a cloud voice. The trained speaker has a Northern English accent;
the original butler character comes from measured pacing, brief sentence
pauses, and understated British phrasing rather than a claim to reproduce
Received Pronunciation or a named actor. Example: “Good evening. I’m Mirrage.
At your service, without the fuss.” Run `Install-Mirrage-WarmVoice.ps1` to install it in the
ignored `models/warm-voice/` directory and run a silent synthesis check. It
does not capture audio, change Windows settings or use your speakers during
setup. Installation needs internet; synthesising speech after that does not.
Private replies are passed to the local child over stdin, synthesised in
memory, and not written to WAV files or sent to a network service.

- [Pinned Piper 1.4.1 runtime](https://pypi.org/project/piper-tts/1.4.1/)
  is GPL-3.0-or-later.
- [Pinned British male model card](https://huggingface.co/rhasspy/piper-voices/blob/5512791644e2148e4be301d4c7fc2a4bf51a5057/en/en_GB/northern_english_male/medium/MODEL_CARD)
  lists the OpenSLR 83 training dataset as CC-BY-SA 4.0. The voice collection
  repository label is MIT; that is not a replacement for the model-specific
  dataset terms. Review attribution, share-alike and runtime distribution
  obligations before bundling these assets into a product. Do not commit the
  runtime or weights.
- If the optional setup is not installed, keep the existing Windows voice.
