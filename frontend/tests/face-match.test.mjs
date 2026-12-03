import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isFaceDescriptor,
  locallyResembles,
} from '../src/faceMatchDecision.ts';

test('a close 128-element synthetic vector resembles the session template', () => {
  const enrolled = new Float32Array(128).fill(0.1);
  const similar = new Float32Array(128).fill(0.11);
  assert.equal(locallyResembles(enrolled, similar), true);
});

test('a distant vector does not match', () => {
  assert.equal(
    locallyResembles(
      new Float32Array(128).fill(0.1),
      new Float32Array(128).fill(-0.1),
    ),
    false,
  );
});

test('invalid length, cleared vectors, and NaN fail closed', () => {
  const valid = new Float32Array(128).fill(0.1);
  for (const vector of [
    new Float32Array(0),
    new Float32Array(128),
    new Float32Array(128).fill(NaN),
  ]) {
    assert.equal(isFaceDescriptor(vector), false);
    assert.equal(locallyResembles(valid, vector), false);
  }
});
