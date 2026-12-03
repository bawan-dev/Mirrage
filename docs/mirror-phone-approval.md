# Approve private mirror access from a phone

Mirrage starts with Guest view. The public clock and weather do not require a
personal session. An explicitly approved human session is required to expose
private context on the mirror. This is not Bluetooth or biometric recognition.

1. Using a separate enrolled owner admin device or local provisioning, register
   a **trusted mirror** and a separate **trusted phone**, both belonging to the
   same Mirrage user. Keep their tokens separate and secret.
2. Use a live (not demo) frontend and a single backend process. For actual
   cross-device use, serve the frontend and API over HTTPS on your trusted
   network, configure the frontend API URL to reach that same backend from
   both devices (not localhost), and allow only your trusted frontend origin
   in CORS. Do not expose development bypass or a Vite dev server to the
   public internet.
3. On the mirror in mirror mode, open **Set up enrolled mirror** and enter the
   mirror token. Select **Unlock with phone**. This shows a 90-second code and
   the phone approval address. The URL contains neither credentials nor the code.
4. On your phone, open that address and enter the dedicated phone token.
   Enter a code only when you can see it on your own mirror. Select
   **Approve mirror**, and then **Finish unlock** back at that mirror.
5. **Lock display** clears the mirror locally and requests immediate server
   revocation. The server expires the five-minute session even when the mirror
   is disconnected. Refreshing the page discards browser-memory tokens.

Codes are single-use and stored only in the local backend process. Restarting
the backend invalidates pending codes. Do not use multiple workers for this
workflow until a shared atomic challenge store is implemented. Phone credential
enrollment is an admin operation: a mirror cannot issue or change admin
credentials. The approval is not proof of physical proximity and no phone
hardware or operating system security API is required.

If upgrading a deployment with existing manually created mirror sessions,
end or revoke those sessions before relying on the new policy. The change
blocks new direct mirror sessions; it does not migrate or relabel old sessions.
