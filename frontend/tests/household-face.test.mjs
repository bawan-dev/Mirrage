import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkHouseholdFace,
  householdSalutation,
  normaliseGreetingName,
} from '../src/householdFaceDecision.ts';
const vector = (value) => new Float32Array(128).fill(value);
const sample = (id, value) => ({ id, name: id, descriptor: vector(value) });

test('matches a single close synthetic template', () => {
  const alice = sample('Alice', 0.12);
  assert.deepEqual(
    checkHouseholdFace(vector(0.13), [alice, sample('Brian', -0.11)]),
    { kind: 'known', profile: alice },
  );
});

test('empty, invalid or distant candidates produce Guest', () => {
  assert.deepEqual(checkHouseholdFace(vector(0.14), []), { kind: 'guest' });
  assert.deepEqual(checkHouseholdFace(vector(0.14), [sample('Alice', -0.16)]), {
    kind: 'guest',
  });
  assert.deepEqual(checkHouseholdFace(vector(NaN), [sample('Alice', 0.14)]), {
    kind: 'guest',
  });
});

test('similar profiles fail closed, even with a near-threshold runner-up', () => {
  assert.deepEqual(
    checkHouseholdFace(vector(0.15), [
      sample('Alice', 0.147),
      sample('Brian', 0.151),
    ]),
    { kind: 'ambiguous' },
  );
  assert.deepEqual(
    checkHouseholdFace(vector(0.15), [
      sample('Alice', 0.117),
      sample('Brian', 0.111),
    ]),
    { kind: 'ambiguous' },
  );
});

test('plain, bounded names and British greetings', () => {
  assert.equal(normaliseGreetingName('  Élodie  '), 'Élodie');
  assert.equal(
    normaliseGreetingName('Anne-Marie O’Neill'),
    'Anne-Marie O’Neill',
  );
  assert.equal(normaliseGreetingName('<img>'), null);
  assert.equal(normaliseGreetingName('A'.repeat(31)), null);
  assert.equal(householdSalutation(18), 'Good evening');
});
