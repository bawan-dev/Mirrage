import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAmbientGreeting,
  newAmbientGreetingState,
} from '../src/ambientGreeting.ts';

const source = 'configured-occupancy';
const start = 100_000;
const known = {
  source: 'explicit-trusted-session',
  allowName: true,
  confirmedName: 'Alex',
  approvedArrivalMs: start,
  verifiedAtMs: start - 1000,
  expiresAtMs: start + 10_000,
};
function attempt(
  state,
  occupied = true,
  now = start,
  overrides = {},
  eventOverrides = {},
) {
  return evaluateAmbientGreeting(
    state,
    { source, occupied, observedAtMs: now, ...eventOverrides },
    {
      optedIn: true,
      silent: false,
      source,
      nowMs: now,
      localHour: 8,
      ...overrides,
    },
  );
}

test('fresh entry greets a guest according to local time', () => {
  for (const [localHour, greeting] of [
    [2, 'Hello.'],
    [5, 'Good morning.'],
    [12, 'Good afternoon.'],
    [18, 'Good evening.'],
  ]) {
    assert.equal(
      attempt(newAmbientGreetingState(), true, start, { localHour }).greeting,
      greeting,
    );
  }
});

test('only explicit valid consented identity permits a name; preview stays anonymous', () => {
  assert.equal(
    attempt(newAmbientGreetingState(), true, start, { identity: known })
      .greeting,
    'Good morning, Alex.',
  );
  for (const identity of [
    { ...known, source: 'face-match' },
    { ...known, source: 'bluetooth' },
    { ...known, allowName: false },
    { ...known, expiresAtMs: start },
    { ...known, approvedArrivalMs: start - 10 },
    { ...known, confirmedName: '<private>' },
    { ...known, verifiedAtMs: start + 1000 },
  ]) {
    assert.equal(
      attempt(newAmbientGreetingState(), true, start, { identity }).greeting,
      'Good morning.',
    );
  }
  const preview = 'synthetic-preview';
  assert.equal(
    attempt(
      newAmbientGreetingState(),
      true,
      start,
      { source: preview, identity: known },
      { source: preview },
    ).greeting,
    'Good morning.',
  );
});

test('silent or opted-out arrivals never queue a greeting after a setting change', () => {
  for (const policy of [
    { silent: true },
    { silent: undefined },
    { optedIn: false },
  ]) {
    const result = attempt(newAmbientGreetingState(), true, start, policy);
    assert.equal(result.greeting, null);
    assert.equal(attempt(result.state, true, start + 1000).greeting, null);
  }
});

test('does not repeat on continuing occupation; requires departure and cooldown', () => {
  const entry = attempt(newAmbientGreetingState());
  assert.equal(attempt(entry.state, true, start + 1000).reason, 'no-arrival');
  const dep = attempt(entry.state, false, start + 2000);
  const early = attempt(dep.state, true, start + 3000);
  assert.equal(early.reason, 'cooldown');
  const depAgain = attempt(early.state, false, start + 4000);
  assert.equal(attempt(depAgain.state, true, start + 90_000).reason, 'greeted');
});

test('ignores wrong sources, stale or future times, duplicates, and invalid hours', () => {
  const current = attempt(newAmbientGreetingState());
  for (const event of [
    { source: 'face-match' },
    { observedAtMs: start - 1 },
    { observedAtMs: start + 1001 },
    { observedAtMs: NaN },
  ]) {
    assert.equal(
      attempt(current.state, false, start + 1000, {}, event).reason,
      'invalid',
    );
  }
  assert.equal(
    attempt(
      newAmbientGreetingState(),
      true,
      start,
      {},
      { observedAtMs: start - 5001 },
    ).reason,
    'invalid',
  );
  assert.equal(
    attempt(newAmbientGreetingState(), true, start, { localHour: 25 }).reason,
    'invalid',
  );
  assert.equal(attempt(current.state, false, start).reason, 'invalid');
});
