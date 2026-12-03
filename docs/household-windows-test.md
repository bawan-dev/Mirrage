# Household mode on Windows

Open **Mirrage Household.cmd**. The older **Mirrage Local AI.cmd** remains a
disposable test. Household mode uses the same local browser address every time.
It stores identity and structured memories in SQLite under
`%LOCALAPPDATA%\Mirrage\Household`, not in the checkout or a cloud service.
Device pairing credentials there are protected with Windows DPAPI under the
current Windows account. The launcher opens a locked mirror; the one-time
startup handoff identifies the device, not the human standing in front of it.

## Try it in this order

1. **Owner.** On first setup, complete the phone approval using the test
   console's phone page and credentials, then open Mirror controls > Set up
   Windows Hello. In the Windows prompt choose this Windows device. Later starts
   remain locked, but the registered Windows passkey persists and can be
   requested with “Mirrage, unlock”. Your Windows face or PIN is proof; speaking
   any name, choosing a greeting, or matching a camera image is not.
2. **Memory.** While verified, open Household and select **Allow automatic
   memory**. Say “Mirrage” and then naturally say a direct fact like “I work as
   a plumber” or “I’m twenty three years old”. No remember command is needed.
   Ask “What do you remember about me?” to view saved facts on screen. Pause
   learning or forget a field from Household. Nothing is stored from sleeping,
   unverified or background conversation. This build understands a limited
   set of clear statements about name, age, work and routine; it does not save
   full conversations or silently guess new facts.
3. **Guest greeting.** In Guest, say “Mirrage, introduce myself” or “Mirrage,
   my name is Sam”. Choose whether to use the camera to save a greeting.
   Later use Household > Check who's here, or ask “Mirrage, who's here”, and
   accept the camera check. An unknown or ambiguous face stays Guest and is
   offered an introduction. The browser prototype takes one webcam frame after
   consent. Only the chosen greeting name and local face template are retained
   in browser IndexedDB, under that browser profile; not the frame, not a private
   household login. It is not an always-on detector, native IR authentication,
   or liveness verification. Browser-data deletion removes the templates.
4. **Review.** Unlock as the owner and go to Household > Review household
   activity. The prototype shows app-saved facts and memory actions, not
   background audio, entire conversations, inboxes or event contents. Manage
   Introductions lists and removes greetings from this browser.
5. **Voice.** Use Hear Mirrage’s voice in Household. The offline speaker and
   phrasing are an original British butler style, not the film recording.

Guest greeting enrollment does not create a verified member account. The
backend supports separately verified family profiles; their browser onboarding
is a different step. No mailboxes are connected by this launcher.
