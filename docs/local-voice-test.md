# Windows hands-free mirror test

Install the optional local microphone recogniser with `Install-Mirrage-Voice.ps1`, then open
`Mirrage Local AI.cmd`. Close the previous test window before relaunching so the browser
keeps the same localhost port and permissions. Allow microphone access in your browser.
When the edge lights up after “Mirrage,” say your request.

- **Play a reply:** say “Mirrage,” pause for the edge, then say “show me the weather” or ask a
  general question. The laptop speaks via its system audio, not the browser's speech service.
  The optional British male Piper voice has a Windows voice fallback. “Silent mode on” stops
  spoken replies; “silent mode off” restores them. “Mic off” stops microphone input.
- **Weather:** allow the browser's separate location prompt for approximate local weather.
  Mirrage rounds the coordinates before sending them to Open-Meteo. If permission is blocked,
  say “change my location,” name the city after the spoken question, and then say “confirm location” after
  hearing the proposed city and region. This saves the choice in this browser at this localhost
  port. The browser does not infer a city from your account or assume Auckland.
- **Local news:** after selecting a supported UK city or county, ask for local news. News comes
  from live attributed BBC regional feeds in this non-commercial prototype. Approximate weather
  alone does not select a news edition. Currently supported: London, Surrey, Kent, Manchester,
  Birmingham and Black Country, Berkshire. News and weather need an internet connection;
  the microphone, local AI, and Windows voice do not. A retail news provider needs its own licence.
- **Windows Hello:** ordinary voice and guest AI do not use the phone. For private access in the
  disposable test, connect the mirror and unlock it once with the approved test phone. Open
  Mirror controls, choose “Set up Windows Hello,” then choose this Windows device and follow
  the Windows prompt. Lock it and use “Mirrage, unlock” or the “Unlock with Windows Hello”
  button. Windows chooses face if enrolled, or its PIN fallback. This doesn't enrol faces into
  Mirrage or silently grant full access on sight. The passkey registration is for the current
  launcher run and needs setup again after restarting it.

Audio input and answer synthesis stay on the Windows PC. No personal provider accounts are
connected by the plain launcher. Only the on-screen listening edge is driven by this build.
The wake detector is a test recogniser, not a tuned retail model.
