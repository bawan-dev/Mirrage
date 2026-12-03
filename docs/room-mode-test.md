# Room mode Windows test

Open the latest Mirrage Household launcher. Say “Mirrage, room mode” or
choose Room mode under Mirror controls. Tell everyone present before starting,
then choose Turn on room camera. This is one visible session: closing the panel
does not turn off the camera. The indicator remains and its Camera off button
is always available. “Mirrage, camera off” also stops it. It stops when the
tab is hidden, closed, or the camera disconnects, and never starts on reload.

- “Mirrage, how many people can you see?” counts visible faces, not everyone in
  the room. Someone turned away, outside the frame, or in poor light may be missed.
- “Mirrage, who’s in the room?” names only stable matches whose introductions
  separately allowed Room greetings. Two people can appear in the same frame.
  Unknown or ambiguous faces stay unnamed. Re-enrol with the separate checkbox
  if an older greeting was saved for one-shot checks only. Remove a greeting
  to withdraw name recognition. No match authenticates, selects or unlocks a profile.
- Hold one object in the centre without showing private materials, then ask
  “Mirrage, what am I holding?” That single cropped frame goes to the local
  Windows backend and local Ollama vision model; continuous frames do not.
  This takes longer than the face count, particularly on the first request.
  No camera frames or clips are stored or sent to an outside service.

This is an RGB webcam prototype. The laptop exposes a native Windows IR source
in metadata, but its continuous stream has not been opened or tested. Windows
Hello remains separate and is the trusted owner authentication path.
