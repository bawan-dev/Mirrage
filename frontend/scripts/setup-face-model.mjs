// Installs only explicitly selected browser assets; no package code is executed by this script.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const host = 'https://registry.npmjs.org';
const version = '1.7.15';
const expectedSha512 =
  'WDMmK3CfNLo8jylWqMoQgf4nIst3M0fzx1dnac96wv/dvMTN4DxC/Pq1DGtduDk1lktCamQ3MIDXFnvrdHTXDw==';
const models = [
  'tiny_face_detector',
  'face_landmark_68_tiny',
  'face_recognition',
];
const paths = [
  'package/dist/face-api.esm.js',
  'package/LICENSE',
  ...models.flatMap((model) => [
    `package/model/${model}_model-weights_manifest.json`,
    `package/model/${model}_model.bin`,
  ]),
];
const target = fileURLToPath(
  new URL('../public/face-models/', import.meta.url),
);
const temporary = await mkdtemp(join(tmpdir(), 'mirrage-face-model-'));

try {
  const archive = join(temporary, 'model-pack.tgz');
  const url = `${host}/@vladmandic/face-api/-/face-api-${version}.tgz`;
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok)
    throw new Error(`Download failed (HTTP ${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha512').update(bytes).digest('base64') !== expectedSha512) {
    throw new Error(
      'The downloaded asset pack did not match the pinned SHA-512 integrity value.',
    );
  }
  await writeFile(archive, bytes);
  execFileSync('tar', ['-xf', archive, '-C', temporary, ...paths], {
    stdio: 'inherit',
  });
  await mkdir(target, { recursive: true });
  for (const path of paths)
    await copyFile(join(temporary, path), join(target, basename(path)));
  console.log(
    `Installed the pinned face model pack at ${target}. Run the usual frontend build afterwards.`,
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
