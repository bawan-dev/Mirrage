const THRESHOLD = 0.43;
const CLEAR_MARGIN = 0.08;
const SIZE = 128;
export const HOUSEHOLD_FACE_LIMIT = 12;

export type HouseholdFace = Readonly<{
  id: string;
  name: string;
  descriptor: Float32Array;
}>;

export type HouseholdMatch =
  | { kind: 'known'; profile: HouseholdFace }
  | { kind: 'guest' }
  | { kind: 'ambiguous' };

export function normaliseGreetingName(input: string): string | null {
  const name = input.trim().replace(/\s+/gu, ' ').normalize('NFC');
  return /^[\p{L}\p{M}][\p{L}\p{M} '’.-]{0,29}$/u.test(name) ? name : null;
}

export function validHouseholdDescriptor(
  value: unknown,
): value is Float32Array {
  return (
    value instanceof Float32Array &&
    value.length === SIZE &&
    value.every((entry) => Number.isFinite(entry)) &&
    value.some((entry) => entry !== 0)
  );
}

function distance(left: Float32Array, right: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < SIZE; index++) {
    sum += (left[index]! - right[index]!) ** 2;
  }
  return Math.sqrt(sum);
}

// These are lab thresholds, not calibrated or suitable for authentication.
export function checkHouseholdFace(
  probe: Float32Array,
  candidates: readonly HouseholdFace[],
): HouseholdMatch {
  if (!validHouseholdDescriptor(probe)) return { kind: 'guest' };
  const matches = candidates
    .filter(({ descriptor }) => validHouseholdDescriptor(descriptor))
    .map((profile) => ({
      profile,
      distance: distance(probe, profile.descriptor),
    }))
    .sort((a, b) => a.distance - b.distance);
  const [best, runnerUp] = matches;
  if (!best || best.distance >= THRESHOLD) return { kind: 'guest' };
  if (runnerUp && runnerUp.distance - best.distance < CLEAR_MARGIN)
    return { kind: 'ambiguous' };
  return { kind: 'known', profile: best.profile };
}

export function householdSalutation(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  if (hour >= 18 && hour < 23) return 'Good evening';
  return 'Hello';
}
