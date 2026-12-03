import { useState, type FormEvent } from 'react';
import {
  approveMirrorUnlock,
  getIdentityMe,
  setTrustedDeviceToken,
} from '../api';
import { demoModeConfig } from '../config';

export default function PhoneApproval() {
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const normalized = code.trim().toLowerCase().replaceAll(' ', '');

  async function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^[a-f0-9]{12}$/.test(normalized) || busy) return;
    setBusy(true);
    try {
      await approveMirrorUnlock(normalized);
      setMessage('Approved. Select Finish unlock on your mirror.');
      setCode('');
    } catch {
      setMessage(
        'This approval could not be confirmed. Check you are using the requested code and the matching enrolled phone.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ambient-identity-current">
      <p className="text-xs uppercase tracking-widest">Private access</p>
      <h2>Approve your mirror</h2>
      <p>Copy the short code shown on your own mirror.</p>
      <form onSubmit={approve} className="mt-4 grid gap-3">
        <label
          htmlFor="mirrage-mirror-code"
          className="text-sm font-semibold text-white"
        >
          Mirror code (12 characters)
        </label>
        <input
          id="mirrage-mirror-code"
          className="min-h-11 w-full rounded border border-white/60 bg-white/10 px-3 font-mono text-white placeholder:text-white/60 focus-visible:outline-2 focus-visible:outline-white"
          placeholder="abcd 1234 ef56"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          maxLength={14}
        />
        <button
          className="min-h-11 rounded-full border border-white/50 px-4 disabled:opacity-50"
          type="submit"
          disabled={busy || !/^[a-f0-9]{12}$/.test(normalized)}
        >
          Approve mirror
        </button>
      </form>
      <p role="status">{message}</p>
    </section>
  );
}

export function PhoneApprovalPage() {
  const [token, setToken] = useState('');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !token.trim() ||
      busy ||
      !window.isSecureContext ||
      demoModeConfig.enabled
    )
      return;
    setBusy(true);
    setMessage('');
    setTrustedDeviceToken(token);
    setToken('');
    try {
      const identity = await getIdentityMe();
      if (
        identity.device_type !== 'phone' ||
        identity.authentication_method !== 'trusted_device'
      ) {
        throw new Error('Enrolled phone is required.');
      }
      setConnected(true);
    } catch {
      setTrustedDeviceToken(null);
      setMessage(
        'Could not verify this enrolled phone. Check its token and the Mirrage connection.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-screen max-w-xl content-center gap-5 px-6 py-12 text-white">
      <p className="text-xs font-semibold uppercase tracking-widest text-white/60">
        Mirrage · Private access
      </p>
      <h1 className="text-4xl font-semibold">Approve a mirror unlock</h1>
      {!window.isSecureContext || demoModeConfig.enabled ? (
        <p>
          Use the secure live Mirrage address to approve an unlock. This page
          does not accept credentials in demo mode or over an insecure
          connection.
        </p>
      ) : connected ? (
        <PhoneApproval />
      ) : (
        <form className="grid gap-3" onSubmit={connect}>
          <label htmlFor="mirrage-phone-token">Enrolled phone token</label>
          <input
            id="mirrage-phone-token"
            className="min-h-11 rounded border border-white/30 bg-black/40 px-3"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <button
            className="min-h-11 rounded-full border border-white/30 px-4"
            type="submit"
            disabled={busy || !token.trim()}
          >
            Connect phone
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {connected && (
        <button
          className="min-h-11 text-left underline"
          type="button"
          onClick={() => {
            setTrustedDeviceToken(null);
            setConnected(false);
            setMessage('');
          }}
        >
          Disconnect phone
        </button>
      )}
    </main>
  );
}
