import test from 'node:test';
import assert from 'node:assert/strict';
import { identifyRoomFaces } from '../src/roomFaces.ts';

const vec = (n) => new Float32Array(128).fill(n);
const person = (id, name, n, roomGreetingConsent = true) => ({
  id,
  name,
  descriptor: vec(n),
  roomGreetingConsent,
});

test('recognizes distinct and explicitly opted-in people; unknowns are counted without a name', () => {
  const result = identifyRoomFaces(
    [vec(0.11), vec(-0.11), vec(0.35)],
    [person('1', 'Fiona', 0.1), person('2', 'Sam', -0.1)],
  );
  assert.deepEqual(result, {
    count: 3,
    names: ['Fiona', 'Sam'],
    unknownCount: 1,
  });
});

test('old single-check or opted-out rows never contribute a name', () => {
  const old = { id: 'old', name: 'Alex', descriptor: vec(0.1) };
  const noConsent = person('no', 'Fiona', -0.1, false);
  assert.deepEqual(identifyRoomFaces([vec(0.1), vec(-0.1)], [old, noConsent]), {
    count: 2,
    names: [],
    unknownCount: 2,
  });
});

test('does not assign one identity to more than one visible face', () => {
  const enrolled = [person('1', 'Sam', 0.1)];
  assert.deepEqual(identifyRoomFaces([vec(0.1), vec(0.095)], enrolled), {
    count: 2,
    names: [],
    unknownCount: 2,
  });
});

test('ambiguous candidate, duplicate names, or malformed vectors fall back to generic', () => {
  assert.deepEqual(
    identifyRoomFaces(
      [vec(0.101), vec(NaN)],
      [person('1', 'Sam', 0.1), person('2', 'Alex', 0.102)],
    ),
    { count: 2, names: [], unknownCount: 2 },
  );
  assert.deepEqual(
    identifyRoomFaces(
      [vec(0.1), vec(-0.1)],
      [person('1', 'Sam', 0.1), person('2', 'sam', -0.1)],
    ),
    { count: 2, names: [], unknownCount: 2 },
  );
});

test('count-only analysis never requests landmarks or descriptors and clears the canvas', async () => {
  const { analyseRoomFrame } = await import('../src/roomFaces.ts');
  let drew = 0;
  const frame = {
    width: -1,
    height: -1,
    getContext: () => ({
      drawImage() {
        drew += 1;
      },
    }),
  };
  const realDocument = globalThis.document;
  globalThis.document = { hidden: false, createElement: () => frame };
  try {
    const fake = {
      TinyFaceDetectorOptions: class {},
      detectAllFaces() {
        return {
          then(resolve) {
            resolve([{}, {}]);
          },
          withFaceLandmarks() {
            assert.fail('Count-only must not infer landmarks');
          },
        };
      },
    };
    assert.deepEqual(
      await analyseRoomFrame(
        { readyState: 2, videoWidth: 1280, videoHeight: 720 },
        fake,
      ),
      {
        count: 2,
        names: [],
        unknownCount: 2,
      },
    );
    assert.equal(drew, 1);
    assert.deepEqual([frame.width, frame.height], [0, 0]);
  } finally {
    if (realDocument === undefined) delete globalThis.document;
    else globalThis.document = realDocument;
  }
});

test('a hidden page or an aborted caller cannot start sampling', async () => {
  const { analyseRoomFrame } = await import('../src/roomFaces.ts');
  const realDocument = globalThis.document;
  globalThis.document = {
    hidden: true,
    createElement: () => assert.fail('Must not draw a frame'),
  };
  try {
    await assert.rejects(analyseRoomFrame({}, {}), { name: 'AbortError' });
    globalThis.document.hidden = false;
    const stopped = new AbortController();
    stopped.abort();
    await assert.rejects(analyseRoomFrame({}, {}, [], stopped.signal), {
      name: 'AbortError',
    });
  } finally {
    if (realDocument === undefined) delete globalThis.document;
    else globalThis.document = realDocument;
  }
});
