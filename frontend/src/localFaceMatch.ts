type Nets = {
  tinyFaceDetector: { loadFromUri(path: string): Promise<void> };
  faceLandmark68TinyNet: { loadFromUri(path: string): Promise<void> };
  faceRecognitionNet: { loadFromUri(path: string): Promise<void> };
};

type RecognitionRuntime = {
  nets: Nets;
  TinyFaceDetectorOptions: new (options: {
    inputSize: number;
    scoreThreshold: number;
  }) => unknown;
  detectAllFaces(
    input: HTMLCanvasElement,
    options: unknown,
  ): {
    withFaceLandmarks(tiny: boolean): {
      withFaceDescriptors(): Promise<Array<{ descriptor: Float32Array }>>;
    };
  };
};

let runtime: Promise<RecognitionRuntime> | undefined;

export function loadLocalFaceRuntime(): Promise<RecognitionRuntime> {
  if (runtime) return runtime;
  runtime = (async () => {
    const folder = new URL(
      `${import.meta.env.BASE_URL}face-models/`,
      location.origin,
    );
    if (folder.origin !== location.origin)
      throw new Error('Face model must be hosted locally.');
    const url = new URL('face-api.esm.js', folder).href;
    const local = (await import(/* @vite-ignore */ url)) as RecognitionRuntime;
    await Promise.all([
      local.nets.tinyFaceDetector.loadFromUri(folder.href),
      local.nets.faceLandmark68TinyNet.loadFromUri(folder.href),
      local.nets.faceRecognitionNet.loadFromUri(folder.href),
    ]);
    return local;
  })().catch(() => {
    runtime = undefined;
    throw new Error(
      'Local face models are unavailable. Install the optional model pack first.',
    );
  });
  return runtime;
}

function waitUntilFrame(
  video: HTMLVideoElement,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted)
    return Promise.reject(new DOMException('Capture stopped', 'AbortError'));
  if (video.readyState >= 2 && video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const dispose = () => {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', ready);
      video.removeEventListener('error', broken);
      signal.removeEventListener('abort', abort);
    };
    const ready = () => {
      dispose();
      resolve();
    };
    const broken = () => {
      dispose();
      reject(new Error('Could not read a camera frame.'));
    };
    const abort = () => {
      dispose();
      reject(new DOMException('Capture stopped', 'AbortError'));
    };
    const timer = setTimeout(broken, 4000);
    video.addEventListener('loadeddata', ready, { once: true });
    video.addEventListener('error', broken, { once: true });
    signal.addEventListener('abort', abort, { once: true });
  });
}

function requestCamera(signal: AbortSignal): Promise<MediaStream> {
  if (signal.aborted)
    return Promise.reject(new DOMException('Capture stopped', 'AbortError'));
  return new Promise((resolve, reject) => {
    let closed = false;
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      closed = true;
    };
    const abort = () => {
      finish();
      reject(new DOMException('Capture stopped', 'AbortError'));
    };
    const timer = setTimeout(() => {
      finish();
      reject(
        new Error(
          'Camera permission timed out. Try again and respond to the browser prompt.',
        ),
      );
    }, 20000);
    signal.addEventListener('abort', abort, { once: true });
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      })
      .then(
        (stream) => {
          if (closed || signal.aborted) {
            stream.getTracks().forEach((track) => track.stop());
            finish();
            reject(new Error('Camera request expired.'));
            return;
          }
          finish();
          resolve(stream);
        },
        (err: unknown) => {
          finish();
          reject(err);
        },
      );
  });
}

export async function takeFaceFrame(
  signal: AbortSignal,
): Promise<HTMLCanvasElement> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      'Camera capture requires HTTPS or this device’s localhost.',
    );
  }
  const stream = await requestCamera(signal);
  const video = document.createElement('video');
  try {
    if (signal.aborted) throw new DOMException('Capture stopped', 'AbortError');
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    await waitUntilFrame(video, signal);
    if (signal.aborted) throw new DOMException('Capture stopped', 'AbortError');
    if (!video.videoWidth || !video.videoHeight)
      throw new Error('The camera returned no usable frame.');
    const frame = document.createElement('canvas');
    const scale = Math.min(
      1,
      640 / Math.max(video.videoWidth, video.videoHeight),
    );
    frame.width = Math.max(1, Math.round(scale * video.videoWidth));
    frame.height = Math.max(1, Math.round(scale * video.videoHeight));
    const ctx = frame.getContext('2d');
    if (!ctx)
      throw new Error('The browser could not prepare the camera frame.');
    ctx.drawImage(video, 0, 0, frame.width, frame.height);
    return frame;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    video.pause();
    video.srcObject = null;
  }
}

export async function describeLocalFace(
  local: RecognitionRuntime,
  frame: HTMLCanvasElement,
): Promise<Float32Array> {
  try {
    const detections = await local
      .detectAllFaces(
        frame,
        new local.TinyFaceDetectorOptions({
          inputSize: 416,
          scoreThreshold: 0.55,
        }),
      )
      .withFaceLandmarks(true)
      .withFaceDescriptors();
    if (detections.length !== 1) {
      for (const item of detections) item.descriptor.fill(0);
      throw new Error(
        detections.length === 0
          ? 'No face found. Look at the camera in even light.'
          : 'More than one face found. Try again with only you in frame.',
      );
    }
    return detections[0]!.descriptor;
  } finally {
    frame.width = 0;
    frame.height = 0;
  }
}
