import assert from 'node:assert/strict';
import test from 'node:test';

import { requestedFact } from '../src/householdRecall.ts';

test('typed and transcribed name queries select profile lookup without accepting introductions', () => {
  for (const question of [
    "What's my name?",
    'What’s my name?',
    'what s my name',
  ])
    assert.equal(requestedFact(question), 'name');
  assert.equal(requestedFact('my name is bill when'), null);
});
