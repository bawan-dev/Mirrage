import assert from 'node:assert/strict';
import test from 'node:test';

import {
  interpretAmbientCommand,
  stripAmbientAddress,
} from '../src/ambientVoiceCommands.ts';

test('strip an exact leading address and preserve remaining content', () => {
  assert.equal(
    stripAmbientAddress('  Hey, Mirrage — What is SPF? '),
    'What is SPF?',
  );
  assert.equal(
    stripAmbientAddress('Okay Mirage: Show my inbox.'),
    'Show my inbox.',
  );
  assert.equal(stripAmbientAddress('Ask Mirrage later'), 'Ask Mirrage later');
  assert.equal(stripAmbientAddress('Mirrageous people'), 'Mirrageous people');
  assert.equal(stripAmbientAddress('Mirrage/other'), 'Mirrage/other');
});

test('recognize typed and spoken panel requests without asserting availability', () => {
  const examples = [
    ['Good Morning', 'context'],
    ['Mirrage, give me my daily briefing', 'context'],
    ['Mirrage, please show the weather forecast', 'weather'],
    ['Could you open the calendar, please?', 'calendar'],
    ['What’s on my calendar today?', 'calendar'],
    ['Hey Mirrage, bring up Spotify', 'media'],
    ['Show the lights', 'smart-home'],
    ['Open assistant', 'assistant'],
  ];
  for (const [phrase, target] of examples) {
    assert.deepEqual(
      interpretAmbientCommand(phrase),
      { kind: 'open', target },
      phrase,
    );
  }
});

test('mute, unmute and dismiss are explicit local commands', () => {
  assert.deepEqual(interpretAmbientCommand('Mirrage, Silent Mode On'), {
    kind: 'silent',
    enabled: true,
  });
  assert.deepEqual(interpretAmbientCommand('Mirrage, Silent Mode Off'), {
    kind: 'silent',
    enabled: false,
  });
  assert.deepEqual(interpretAmbientCommand('Please stop speaking'), {
    kind: 'silent',
    enabled: true,
  });
  assert.deepEqual(
    interpretAmbientCommand('Hey Mirrage, back to the mirror.'),
    { kind: 'dismiss' },
  );
});

test('empty address and unavailable inbox are explicit outcomes', () => {
  assert.deepEqual(interpretAmbientCommand('  '), { kind: 'empty' });
  assert.deepEqual(interpretAmbientCommand('Hey Mirrage!'), { kind: 'empty' });
  assert.deepEqual(interpretAmbientCommand('Show my emails'), {
    kind: 'unavailable',
    feature: 'email',
  });
  assert.deepEqual(interpretAmbientCommand('Mirrage, check my inbox.'), {
    kind: 'unavailable',
    feature: 'email',
  });
});

test('never infer controls from chat, negatives, questions, or chained actions', () => {
  for (const phrase of [
    'Is silent mode on?',
    'Don’t mute speech.',
    'Why is silent mode off?',
    'What does back to the mirror mean?',
    'Show weather and then make a payment.',
    'Turn off the lights.',
    'Play Spotify.',
    'Show weather then send email.',
    'Unlock the display.',
    'Email Jordan the schedule.',
    'I think Mirrage should close.',
  ]) {
    assert.deepEqual(interpretAmbientCommand(phrase), {
      kind: 'unrecognized',
      text: phrase,
    });
  }
  assert.deepEqual(interpretAmbientCommand('Mirrage, Explain why it rains.'), {
    kind: 'unrecognized',
    text: 'Explain why it rains.',
  });
});

test('unconnected local news reports it rather than inventing headlines', () => {
  assert.deepEqual(interpretAmbientCommand('Mirrage, show me local news'), {
    kind: 'unavailable',
    feature: 'news',
  });
});

test('route spoken location changes and private unlock explicitly', () => {
  assert.deepEqual(interpretAmbientCommand('Mirrage, changed my location'), {
    kind: 'location',
    city: '',
  });
  assert.deepEqual(
    interpretAmbientCommand('Change my weather location to London.'),
    {
      kind: 'location',
      city: 'London',
    },
  );
  assert.deepEqual(interpretAmbientCommand('Mirrage, unlock'), {
    kind: 'unlock',
  });
  assert.deepEqual(interpretAmbientCommand('Mirrage, lock the mirror'), {
    kind: 'lock',
  });
  assert.equal(
    interpretAmbientCommand('can you change my postcode').kind,
    'unrecognized',
  );
});
