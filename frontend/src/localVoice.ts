import pcmWorklet from './local-voice-pcm.js?url';

export const localVoiceEnabled =
  import.meta.env.VITE_MIRRAGE_DEMO_MODE !== 'true' &&
  import.meta.env.VITE_MIRRAGE_LOCAL_VOICE === 'true' &&
  !window.location.search.includes('phone-approval=1') &&
  ['127.0.0.1', 'localhost'].includes(window.location.hostname);

export type LocalVoiceEvent =
  | { event: 'ready' | 'listening' | 'timeout' | 'idle' | 'gesture' }
  | { event: 'command'; text: string; voice_receipt?: string }
  | { event: 'error'; reason: string };

export class LocalVoiceInput {
  private stream?: MediaStream;
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private socket?: WebSocket;
  private closed = false;
  private started = false;
  private gestureTimer?: number;
  private startTimer?: number;
  private running = false;
  private suppressUntil = 0;
  private readonly silence = new ArrayBuffer(3200);

  constructor(private emit: (status: LocalVoiceEvent) => void) {}

  async open() {
    try {
      const endpoint = new URL(import.meta.env.VITE_API_BASE_URL ?? '');
      if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1')
        throw new Error('Voice test requires a local Mirrage server.');
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error('This browser does not expose the microphone here.');

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      if (this.closed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      stream
        .getAudioTracks()
        .forEach((track) =>
          track.addEventListener('ended', () =>
            this.fail('The microphone disconnected.'),
          ),
        );
      const context = new AudioContext({ sampleRate: 16000 });
      this.context = context;
      await context.audioWorklet.addModule(pcmWorklet);
      if (this.closed) return;
      const node = new AudioWorkletNode(context, 'mirrage-local-pcm', {
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      this.node = node;
      const muted = context.createGain();
      muted.gain.value = 0;
      context
        .createMediaStreamSource(stream)
        .connect(node)
        .connect(muted)
        .connect(context.destination);
      void context
        .resume()
        .catch(() => this.fail('The browser could not start the microphone.'));

      this.gestureTimer = window.setTimeout(() => {
        if (context.state === 'suspended') this.emit({ event: 'gesture' });
      }, 1600);
      this.startTimer = window.setTimeout(
        () =>
          this.fail(
            'The local speech model did not start. Restart Mirrage Local AI.',
          ),
        15000,
      );

      endpoint.protocol = 'ws:';
      endpoint.pathname = '/api/local-voice';
      endpoint.search = '';
      endpoint.hash = '';
      const socket = new WebSocket(endpoint);
      this.socket = socket;
      socket.onclose = () =>
        this.fail(
          'The local speech engine stopped. Restart Mirrage Local AI or retry the mic.',
        );
      socket.onmessage = ({ data }) => {
        if (this.closed) return;
        const status = JSON.parse(String(data));
        if (status.event === 'ready') {
          this.running = true;
          window.clearTimeout(this.startTimer);
        } else if (status.event === 'unavailable') {
          this.fail(
            status.reason === 'another_tab'
              ? 'Another tab is using this test’s microphone. Close that tab and retry.'
              : 'The local speech model is unavailable. Restart Mirrage Local AI.',
          );
        } else {
          this.emit(status as LocalVoiceEvent);
        }
      };
      node.port.onmessage = ({ data }) => {
        if (!this.running || socket.readyState !== WebSocket.OPEN) return;
        if (!this.started) {
          this.started = true;
          window.clearTimeout(this.gestureTimer);
          this.emit({ event: 'ready' });
        }
        if (socket.bufferedAmount > 16000) {
          this.fail(
            'The laptop could not keep up with speech input. Retry the mic.',
          );
          return;
        }
        socket.send(
          performance.now() < this.suppressUntil ? this.silence : data,
        );
      };
    } catch (error) {
      const reason =
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Microphone is blocked. Allow it for this local tab in your browser, then retry.'
          : error instanceof DOMException && error.name === 'NotFoundError'
            ? 'No microphone was found. Check Windows sound input, then retry.'
            : error instanceof Error
              ? error.message
              : 'Could not start the local microphone.';
      this.fail(reason);
    }
  }

  resume() {
    void this.context
      ?.resume()
      .catch(() => this.fail('The browser could not start the microphone.'));
  }

  control(command: 'capture' | 'finish' | 'cancel') {
    if (!this.started || this.socket?.readyState !== WebSocket.OPEN)
      return false;
    this.socket.send(command);
    return true;
  }

  preventEcho(ms: number) {
    this.suppressUntil = performance.now() + ms;
    if (ms > 250) this.control('cancel');
  }

  private fail(reason: string) {
    if (this.closed) return;
    this.close();
    this.emit({ event: 'error', reason });
  }

  close() {
    this.closed = true;
    this.running = false;
    window.clearTimeout(this.gestureTimer);
    window.clearTimeout(this.startTimer);
    this.node?.disconnect();
    this.node?.port.close();
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close().catch(() => undefined);
    this.socket?.close();
  }
}
