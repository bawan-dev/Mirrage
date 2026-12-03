import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { loadLocalFaceRuntime } from '../localFaceMatch';
import { analyseRoomFrame, loadRoomFaceTemplates } from '../roomFaces';

type Seen = Awaited<ReturnType<typeof analyseRoomFrame>>;
export type RoomVisionHandle = {
  active: () => boolean;
  report: (includeNames: boolean) => string;
  identify: () => Promise<string>;
  stop: () => void;
};
type Props = { open: boolean; onClose: () => void };

function roomReport(seen: Seen, includeNames: boolean): string {
  if (!seen.count) return 'I don’t see a face right now.';
  const count =
    seen.count === 1 ? 'I can see one face' : `I can see ${seen.count} faces`;
  if (!includeNames || !seen.names.length) return count + '.';
  const names = new Intl.ListFormat('en-GB').format(seen.names);
  return `${count}. It looks like ${names}${seen.unknownCount ? ', with ' + seen.unknownCount + (seen.unknownCount === 1 ? ' face I can’t name' : ' faces I can’t name') : ''}.`;
}

export default forwardRef<RoomVisionHandle, Props>(function RoomVision(
  { open, onClose },
  ref,
) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const run = useRef<AbortController | null>(null);
  const object = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const last = useRef<{ seen: Seen; at: number } | null>(null);
  const [state, setState] = useState<'off' | 'starting' | 'on'>('off');
  const [notice, setNotice] = useState('');
  const [seen, setSeen] = useState<Seen | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const release = useCallback(() => {
    run.current?.abort();
    run.current = null;
    object.current?.abort();
    object.current = null;
    window.clearTimeout(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    last.current = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setState('off');
    setSeen(null);
    setLabel('');
    setBusy(false);
    setNotice('Room camera is off.');
  }, [release]);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', stop);
      document.removeEventListener('visibilitychange', hide);
      release();
    };
  }, [release, stop]);

  async function start() {
    if (run.current || document.hidden) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice('The browser can’t access a webcam here.');
      return;
    }
    const controller = new AbortController();
    run.current = controller;
    setNotice('');
    setState('starting');
    const deadline = window.setTimeout(() => {
      if (run.current !== controller) return;
      stop();
      setNotice(
        'Camera start timed out. Check the camera permission prompt, then try again.',
      );
    }, 25000);
    try {
      const input = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      });
      if (controller.signal.aborted || !video.current || document.hidden) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = input;
      input.getVideoTracks().forEach((track) =>
        track.addEventListener(
          'ended',
          () => {
            if (run.current === controller) stop();
          },
          { once: true },
        ),
      );
      video.current.srcObject = input;
      await video.current.play();
      if (controller.signal.aborted) return;
      setState('on');
      let runtime: Awaited<ReturnType<typeof loadLocalFaceRuntime>>;
      try {
        runtime = await loadLocalFaceRuntime();
      } catch {
        if (!controller.signal.aborted)
          setNotice(
            'Face model unavailable. Object questions can still use the webcam.',
          );
        return;
      }
      if (controller.signal.aborted) return;
      let previous: Seen | null = null;
      async function tick() {
        if (controller.signal.aborted || !video.current || document.hidden)
          return;
        let templates: Awaited<ReturnType<typeof loadRoomFaceTemplates>> = [];
        try {
          templates = await loadRoomFaceTemplates();
          if (controller.signal.aborted || !video.current) return;
          const next = await analyseRoomFrame(
            video.current,
            runtime,
            templates,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          const names = next.names.filter((name) =>
            previous?.names.includes(name),
          );
          previous = next;
          const stable = {
            ...next,
            names,
            unknownCount: Math.max(0, next.count - names.length),
          };
          last.current = { seen: stable, at: Date.now() };
          setSeen(stable);
        } catch {
          if (!controller.signal.aborted) {
            last.current = null;
            previous = null;
            setSeen(null);
          }
        } finally {
          templates.forEach((template) => template.descriptor.fill(0));
          if (!controller.signal.aborted)
            timer.current = window.setTimeout(() => void tick(), 1500);
        }
      }
      void tick();
    } catch (e) {
      if (!controller.signal.aborted) {
        stop();
        setNotice(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Camera permission was declined. Room mode stayed off.'
            : 'Couldn’t start the webcam. Close other camera checks and try again.',
        );
      }
    } finally {
      window.clearTimeout(deadline);
    }
  }

  async function identify() {
    const source = video.current;
    if (
      !stream.current ||
      !source?.videoWidth ||
      source.readyState < 2 ||
      document.hidden
    ) {
      return 'Turn on Room mode and hold the object in the centre of the camera.';
    }
    if (object.current) return 'I’m still looking at the previous object.';
    const base = import.meta.env.VITE_API_BASE_URL;
    if (!base) return 'The local vision server isn’t configured.';
    const endpoint = new URL('/api/local-vision/identify', base);
    if (!['127.0.0.1', 'localhost'].includes(endpoint.hostname))
      return 'Object recognition is local only.';
    const control = new AbortController();
    object.current = control;
    const timeout = window.setTimeout(() => control.abort(), 60000);
    setBusy(true);
    setLabel('');
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 360;
      const side = Math.min(source.videoWidth, source.videoHeight) * 0.66;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Camera image unavailable');
      ctx.drawImage(
        source,
        (source.videoWidth - side) / 2,
        (source.videoHeight - side) / 2,
        side,
        side,
        0,
        0,
        360,
        360,
      );
      const image = canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image }),
        signal: control.signal,
      });
      if (response.status === 503)
        return 'The local object model is unavailable.';
      if (!response.ok) throw new Error('Could not analyse frame.');
      const result = (await response.json()) as { label?: string };
      if (control.signal.aborted) return '';
      const value = result.label?.trim().slice(0, 140);
      const line =
        !value || /^(?:unknown(?: object)?|uncertain|none)$/iu.test(value)
          ? 'I’m not sure. Hold one object in the centre and try again.'
          : `It looks like: ${value}.`;
      setLabel(line);
      return line;
    } catch {
      if (object.current !== control) return '';
      return 'I couldn’t identify that object just now.';
    } finally {
      window.clearTimeout(timeout);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (object.current === control) {
        object.current = null;
        setBusy(false);
      }
    }
  }

  useImperativeHandle(ref, () => ({
    active: () => stream.current !== null,
    report(includeNames) {
      const current = last.current;
      if (!stream.current)
        return 'Room mode is off. Open Room mode to turn it on.';
      if (!current || Date.now() - current.at > 6500)
        return 'I don’t have a fresh face check yet.';
      return roomReport(current.seen, includeNames);
    },
    identify,
    stop,
  }));

  return (
    <>
      <video
        ref={video}
        muted
        playsInline
        aria-hidden="true"
        className="room-vision-video"
      />
      {state !== 'off' && (
        <div className="room-vision-indicator">
          <span role="status">
            {state === 'on' ? 'Room camera on' : 'Starting room camera'}
          </span>
          <button type="button" onClick={stop}>
            Camera off
          </button>
        </div>
      )}
      {open && (
        <aside
          className="mirror-household-panel room-vision-panel"
          aria-label="Room mode"
        >
          <header>
            <h2>Room mode</h2>
            <button type="button" onClick={onClose}>
              Close panel
            </button>
          </header>
          <p>
            Use the webcam while this tab is visible. Tell everyone before
            turning it on. Face matches stay on this laptop and don’t unlock
            anything. No footage is saved.
          </p>
          {state === 'off' && (
            <button type="button" onClick={() => void start()}>
              Turn on room camera
            </button>
          )}
          {state === 'on' && (
            <>
              <p>
                {seen
                  ? roomReport(seen, true)
                  : 'Waiting for a fresh face check.'}
              </p>
              <p>
                Hold one object in the centre, then ask “Mirrage, what am I
                holding?” Only that requested frame goes to the local model.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void identify().then((line) => setLabel(line))}
              >
                {busy ? 'Looking…' : 'Identify object in the centre'}
              </button>
              <p>{label}</p>
              <button type="button" onClick={stop}>
                Stop room camera
              </button>
            </>
          )}
          {notice && <p role="status">{notice}</p>}
        </aside>
      )}
    </>
  );
});
