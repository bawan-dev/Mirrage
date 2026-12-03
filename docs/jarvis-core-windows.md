# Mirrage Core on Windows

This is the first local runtime slice. It is not yet the hands-free perception or multi-person account milestone. The existing Household, Owner, Local AI and public demo paths remain separate.

1. From this checkout, install the frontend dependencies with `npm ci` in `frontend`. Use the existing Python 3.11 backend dependencies. The optional voice/model lab installers are unchanged.
2. Run `Mirrage Core.cmd`. It starts API and display on loopback (8818 and 8819) and opens the local mirror, initially locked. Use the dedicated terminal's Enter key to stop it. Closing the browser doesn't stop Core.
3. Existing Windows users can keep using the old Household directory; Core has separate data in `%LOCALAPPDATA%\Mirrage\Core`. No existing profiles, credentials or pairings are migrated.
4. Sign-in launch is optional. Run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Set-Mirrage-Core-Autostart.ps1 -Action Enable` only after deciding to launch it at sign-in. Use `-Action Status` to check, or `-Action Disable` to remove only this checkout's Startup shortcut. This does not enable sensors. After disabling startup, stop the current Core separately if it is running.

The Core's authenticated status endpoint exposes only coarse runtime health. A paired mirror credential, exact local frontend origin and loopback connection are necessary. There is no media streaming through this endpoint. The camera is off by default. See the separate [native sight bench](jarvis-sight-bench.md) before enabling it. Native mic is not wired into Core. The old launchers keep the explicit browser lab controls. The public demo has no access to Core.

## Acceptance and rollback

- Windows isolated recovery smoke (temporary identities/data; no browser or sensor): `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Start-Mirrage-Test.ps1 -Core -SmokeOnly -CoreRecoverySmoke -ApiPort 18818 -WebPort 18819`.
- This smoke covers headless startup, first boot locked, real device authentication, local health, phone approval and lock revocation, and independent backend/display crash recovery. It does not validate Windows sign-in with a changed Startup configuration, physical wake, native RGB/IR, an extended soak, or physical LEDs.
- To roll back, stop Core, optionally remove its launcher from Windows Startup as above, and start the prior `Mirrage Household.cmd` from the original checkout. Do not delete or overwrite the old household data. No migration rollback is needed.