import assert from 'node:assert/strict';
import test from 'node:test';

import { coreSightCommand } from '../src/coreSightCommands.ts';

test('matches deliberate vision commands without a mode switch', () => {
  assert.equal(coreSightCommand('Please stop looking!'), 'off');
  assert.equal(coreSightCommand('Camera off'), 'off');
  assert.equal(coreSightCommand('What am I holding?'), 'look');
  assert.equal(
    coreSightCommand('What was the object I showed you a moment ago?'),
    'recent',
  );
  assert.equal(coreSightCommand('How many people can you see?'), 'count');
  assert.equal(coreSightCommand('Who’s in the room?'), 'count');
});

test('voice never turns on the camera or mistakes quoted/chained commands for opt-out', () => {
  assert.equal(coreSightCommand('Turn on the camera'), null);
  assert.equal(coreSightCommand('What does stop looking mean?'), null);
  assert.equal(coreSightCommand('Stop looking and play music'), null);
  assert.equal(coreSightCommand('Do not stop looking'), null);
});
