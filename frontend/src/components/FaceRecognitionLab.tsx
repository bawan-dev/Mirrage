import { useEffect, useRef, useState } from 'react';
import { isFaceDescriptor, locallyResembles } from '../faceMatchDecision';
import {
  describeLocalFace,
  loadLocalFaceRuntime,
  takeFaceFrame,
} from '../localFaceMatch';

// This intentionally accepts no auth or session props and exposes no match callback.
export default function FaceRecognitionLab() {
  const [enabled, setEnabled] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const template = useRef<Float32Array | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    function stopWhenHidden() {
      if (!document.hidden || !pending.current) return;
      pending.current.abort();
      pending.current = null;
      setBusy(false);
      setMessage(
        'Camera check cancelled because the mirror page is not visible.',
      );
    }
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      pending.current?.abort();
      pending.current = null;
      template.current?.fill(0);
      template.current = null;
    };
  }, []);
  function cancelCapture() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }

  function forget() {
    cancelCapture();
    template.current?.fill(0);
    template.current = null;
    setEnrolled(false);
    setMessage('Session face template removed.');
  }

  async function capture(mode: 'enroll' | 'check') {
    if (!enabled || pending.current || (mode === 'check' && !template.current))
      return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('Preparing local models, then taking one camera frame…');
    let descriptor: Float32Array | null = null;
    try {
      const runtime = await loadLocalFaceRuntime();
      if (controller.signal.aborted) return;
      const frame = await takeFaceFrame(controller.signal);
      if (controller.signal.aborted) {
        frame.width = 0;
        frame.height = 0;
        return;
      }
      descriptor = await describeLocalFace(runtime, frame);
      if (controller.signal.aborted) return;
      if (!isFaceDescriptor(descriptor))
        throw new Error('The local model returned an unusable result.');
      if (mode === 'enroll') {
        template.current?.fill(0);
        template.current = descriptor;
        descriptor = null;
        setEnrolled(true);
        setMessage('Face template created for this browser tab only.');
      } else {
        setMessage(
          template.current && locallyResembles(template.current, descriptor)
            ? 'Looks like the enrolled face. The privacy lock is unchanged.'
            : 'No match. The privacy lock is unchanged.',
        );
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const friendly =
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' ||
            err.name === 'NotFoundError' ||
            err.name === 'NotReadableError');
        setMessage(
          friendly
            ? 'Camera unavailable. Check the shutter, connection and browser permission.'
            : err instanceof Error
              ? err.message
              : 'The local camera test did not complete.',
        );
      }
    } finally {
      descriptor?.fill(0);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open && enabled) {
          forget();
          setEnabled(false);
        }
      }}
    >
      <summary>Face recognition lab</summary>
      <p>
        Optional local prototype. A face match cannot unlock the mirror or show
        private details.
      </p>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            if (event.target.checked) {
              setEnabled(true);
              setMessage('');
            } else {
              forget();
              setEnabled(false);
            }
          }}
        />{' '}
        I agree to a one-frame camera check when I press a button.
      </label>
      {enabled && (
        <>
          <p>
            No recording or upload. A face template lives only in this open
            panel.
          </p>
          <button
            type="button"
            disabled={busy || enrolled}
            onClick={() => void capture('enroll')}
          >
            Enrol my face
          </button>{' '}
          <button
            type="button"
            disabled={busy || !enrolled}
            onClick={() => void capture('check')}
          >
            Check my face
          </button>{' '}
          {busy && (
            <button
              type="button"
              onClick={() => {
                cancelCapture();
                setMessage('Camera check cancelled.');
              }}
            >
              Cancel camera check
            </button>
          )}
          {enrolled && (
            <button type="button" onClick={forget}>
              Forget my face
            </button>
          )}
        </>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
