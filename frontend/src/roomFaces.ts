import {
  checkHouseholdFace,
  normaliseGreetingName,
} from './householdFaceDecision.ts';
import {
  listRoomGreetingFaces,
  type RoomFaceTemplate,
} from './householdFaceStore.ts';
import type { loadLocalFaceRuntime } from './localFaceMatch';

type FaceRuntime = Awaited<ReturnType<typeof loadLocalFaceRuntime>>;

export type RoomFaceResult = Readonly<{
  count: number; // Detections in this frame, not guaranteed physical occupancy.
  names: readonly string[];
  unknownCount: number;
}>;

export async function loadRoomFaceTemplates(): Promise<RoomFaceTemplate[]> {
  return listRoomGreetingFaces();
}

export function wipeRoomFaceTemplates(templates: readonly RoomFaceTemplate[]) {
  for (const template of templates) template.descriptor.fill(0);
}

function allowlistedTemplates(
  templates: readonly RoomFaceTemplate[],
): RoomFaceTemplate[] {
  return templates.filter(
    ({ id, name, roomGreetingConsent }) =>
      roomGreetingConsent === true &&
      id.length > 0 &&
      normaliseGreetingName(name) === name,
  );
}

/** Returns names only for one-to-one, separately consented, unambiguous matches. */
export function identifyRoomFaces(
  descriptors: readonly Float32Array[],
  templates: readonly RoomFaceTemplate[],
): RoomFaceResult {
  const candidates = allowlistedTemplates(templates);
  const matches = descriptors.map((descriptor) => {
    const match = checkHouseholdFace(descriptor, candidates);
    return match.kind === 'known' ? match.profile : null;
  });
  const ids = new Map<string, number>();
  const namesSeen = new Map<string, number>();
  for (const match of matches) {
    if (!match) continue;
    const name = match.name.toLocaleLowerCase('en-GB');
    ids.set(match.id, (ids.get(match.id) ?? 0) + 1);
    namesSeen.set(name, (namesSeen.get(name) ?? 0) + 1);
  }
  const names = matches.flatMap((match) => {
    if (
      !match ||
      ids.get(match.id) !== 1 ||
      namesSeen.get(match.name.toLocaleLowerCase('en-GB')) !== 1
    )
      return [];
    return [match.name];
  });
  return {
    count: descriptors.length,
    names,
    unknownCount: descriptors.length - names.length,
  };
}

function stillAllowed(signal: AbortSignal | undefined) {
  if (signal?.aborted || document.hidden)
    throw new DOMException('Room check stopped', 'AbortError');
}

/** One bounded sample. This never starts or retains a stream and never sends anything.
 * Pass a fresh listRoomGreetingFaces snapshot per named check, so deletions apply.
 * If Room Mode stops, abort the signal and stop camera tracks in the calling component.
 */
export async function analyseRoomFrame(
  video: HTMLVideoElement,
  runtime: FaceRuntime,
  templates: readonly RoomFaceTemplate[] = [],
  signal?: AbortSignal,
): Promise<RoomFaceResult> {
  stillAllowed(signal);
  if (video.readyState < 2 || video.videoWidth < 1 || video.videoHeight < 1) {
    throw new Error('The camera is not ready for a Room Mode sample.');
  }
  const frame = document.createElement('canvas');
  let descriptors: Array<{ descriptor: Float32Array }> = [];
  try {
    const scale = Math.min(
      1,
      640 / Math.max(video.videoWidth, video.videoHeight),
    );
    frame.width = Math.max(1, Math.round(video.videoWidth * scale));
    frame.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = frame.getContext('2d');
    if (!context)
      throw new Error('The browser could not prepare a local room sample.');
    context.drawImage(video, 0, 0, frame.width, frame.height);
    const detection = runtime.detectAllFaces(
      frame,
      new runtime.TinyFaceDetectorOptions({
        inputSize: 416,
        scoreThreshold: 0.55,
      }),
    );
    const enrolled = allowlistedTemplates(templates);
    if (enrolled.length === 0) {
      // face-api's ComposableTask implements then(); no landmark or descriptor
      // inference runs when using its detect-only path.
      const faces = await (detection as typeof detection &
        PromiseLike<readonly unknown[]>);
      stillAllowed(signal);
      if (!Array.isArray(faces))
        throw new Error('The local detector did not return a face count.');
      return { count: faces.length, names: [], unknownCount: faces.length };
    }
    descriptors = await detection.withFaceLandmarks(true).withFaceDescriptors();
    stillAllowed(signal);
    return identifyRoomFaces(
      descriptors.map(({ descriptor }) => descriptor),
      enrolled,
    );
  } finally {
    descriptors.forEach(({ descriptor }) => descriptor.fill(0));
    frame.width = 0;
    frame.height = 0;
  }
}
