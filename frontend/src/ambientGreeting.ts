export const AMBIENT_GREETING_COOLDOWN_MS = 90_000;
export const AMBIENT_PRESENCE_FRESHNESS_MS = 5_000;

export type OccupancySource = 'synthetic-preview' | 'configured-occupancy';
export type OccupancyEvent = Readonly<{
  source: OccupancySource;
  occupied: boolean;
  observedAtMs: number;
}>;

// This type is for a *separate, authenticated* browser-session reader.
// Never construct it from a sensor signal, face result, Bluetooth or a caller-supplied name.
export type ExplicitGreetingIdentity = Readonly<{
  source: 'explicit-trusted-session';
  allowName: boolean;
  confirmedName: string;
  verifiedAtMs: number;
  approvedArrivalMs: number;
  expiresAtMs: number;
}>;

export type AmbientGreetingState = Readonly<{
  occupied: boolean;
  latestEventMs: number | null;
  lastGreetingMs: number | null;
}>;

export function newAmbientGreetingState(): AmbientGreetingState {
  return { occupied: false, latestEventMs: null, lastGreetingMs: null };
}

type Policy = Readonly<{
  optedIn: boolean;
  silent: boolean;
  source: OccupancySource;
  nowMs: number;
  localHour: number;
  identity?: ExplicitGreetingIdentity | null;
}>;

type Verdict = Readonly<{
  state: AmbientGreetingState;
  greeting: string | null;
  reason:
    | 'greeted'
    | 'invalid'
    | 'no-arrival'
    | 'opted-out'
    | 'silent'
    | 'cooldown';
}>;

function getGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  if (hour >= 18 && hour < 23) return 'Good evening';
  return 'Hello';
}

function allowedName(policy: Policy, arrivalMs: number): string {
  const identity = policy.identity;
  if (
    policy.source !== 'configured-occupancy' ||
    identity?.source !== 'explicit-trusted-session' ||
    identity.allowName !== true ||
    identity.approvedArrivalMs !== arrivalMs ||
    typeof identity.confirmedName !== 'string' ||
    !Number.isFinite(identity.verifiedAtMs) ||
    !Number.isFinite(identity.expiresAtMs) ||
    identity.verifiedAtMs > policy.nowMs ||
    identity.expiresAtMs <= policy.nowMs
  )
    return '';
  const name = identity.confirmedName.trim();
  return /^[\p{L}\p{M}][\p{L}\p{M} '’.-]{0,39}$/u.test(name) ? name : '';
}

export function evaluateAmbientGreeting(
  state: AmbientGreetingState,
  event: OccupancyEvent,
  policy: Policy,
): Verdict {
  const noGreeting = (reason: Verdict['reason'], next = state): Verdict => ({
    state: next,
    greeting: null,
    reason,
  });
  if (
    event.source !== policy.source ||
    typeof event.occupied !== 'boolean' ||
    !Number.isInteger(policy.localHour) ||
    policy.localHour < 0 ||
    policy.localHour > 23 ||
    !Number.isFinite(policy.nowMs) ||
    !Number.isFinite(event.observedAtMs) ||
    event.observedAtMs > policy.nowMs ||
    policy.nowMs - event.observedAtMs > AMBIENT_PRESENCE_FRESHNESS_MS ||
    (state.latestEventMs !== null && event.observedAtMs <= state.latestEventMs)
  )
    return noGreeting('invalid');

  const next = {
    ...state,
    occupied: event.occupied,
    latestEventMs: event.observedAtMs,
  };
  if (!event.occupied || state.occupied) return noGreeting('no-arrival', next);
  if (policy.optedIn !== true) return noGreeting('opted-out', next);
  if (policy.silent !== false) return noGreeting('silent', next);
  if (
    state.lastGreetingMs !== null &&
    policy.nowMs - state.lastGreetingMs < AMBIENT_GREETING_COOLDOWN_MS
  ) {
    return noGreeting('cooldown', next);
  }

  const greeting = getGreeting(policy.localHour);
  const name = allowedName(policy, event.observedAtMs);
  return {
    state: { ...next, lastGreetingMs: policy.nowMs },
    greeting: name ? `${greeting}, ${name}.` : `${greeting}.`,
    reason: 'greeted',
  };
}
