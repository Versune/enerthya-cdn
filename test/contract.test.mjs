// What installers and panels already rely on: every address other than `/`, with
// its exact status, headers and bytes. A change here breaks servers in use.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { beforeEach, test } from 'node:test';
import worker from '../src/worker.js';

const HOST = 'https://cdn.example';
const RAW = 'https://raw.githubusercontent.com/Versune/enerthya-cdn';
const FILES = new URL('../files/', import.meta.url);
const SAFE = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
};
const kept = (type, length, cache = 'public, max-age=300') => ({
  ...SAFE,
  'access-control-allow-origin': '*',
  'cache-control': cache,
  'content-length': String(length),
  'content-type': type,
});
const TEXT = { ...SAFE, 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8' };
const MISSING = 'There is no such file here.\n';
const GZ = Buffer.from([31, 139, 8, 0, 255, 0, 13, 10]);
let calls;
let stored;

beforeEach(() => {
  calls = [];
  stored = new Map();
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const path = String(url).slice(RAW.length);
    let body;
    if (path.startsWith('/main/files/')) {
      body = await readFile(new URL(path.slice('/main/files/'.length), FILES)).catch(() => null);
    } else if (path.startsWith('/packages/v1.2.3/')) body = GZ;
    return body
      ? new Response(body, { headers: { 'content-length': String(body.length) } })
      : new Response('404: Not Found', { status: 404 });
  };
  globalThis.caches = {
    default: {
      match: async (key) => stored.get(key.url)?.clone(),
      put: async (key, response) => void stored.set(key.url, response),
    },
  };
});

async function get(path, init) {
  const pending = [];
  const context = { waitUntil: (work) => pending.push(work) };
  const response = await worker.fetch(new Request(HOST + path, init), {}, context);
  await Promise.all(pending);
  return response;
}

async function same(path, status, headers, body, init) {
  const response = await get(path, init);
  assert.equal(response.status, status, path);
  assert.deepEqual(Object.fromEntries(response.headers), headers, path);
  const got = Buffer.from(await response.arrayBuffer());
  assert.ok(got.equals(Buffer.from(body)), `${path}: other bytes`);
}

const JSON_TYPE = 'application/json; charset=utf-8';
const templates = await readdir(new URL('enerthya-host/templates/', FILES));
const SERVED = [
  ['/install.sh', 'install.sh', 'text/x-shellscript; charset=utf-8'],
  ['/versions.json', 'versions.json', JSON_TYPE],
  ['/releases.json', 'releases.json', JSON_TYPE],
  ['/images/logo.png', 'images/logo.png', 'image/png'],
  ['/images/enerthya-host.png', 'images/enerthya-host.png', 'image/png'],
  ['/enerthya-host/templates', 'enerthya-host/templates/index.json', JSON_TYPE],
  ['/enerthya-host/templates/', 'enerthya-host/templates/index.json', JSON_TYPE],
  ...templates.map((name) => [
    `/enerthya-host/templates/${name}`,
    `enerthya-host/templates/${name}`,
    JSON_TYPE,
  ]),
];

test('each file keeps its address, its headers and every byte', async () => {
  for (const [path, file, type] of SERVED) {
    const body = await readFile(new URL(file, FILES));
    await same(path, 200, kept(type, body.length), body);
    // Again from the cache, with a query string, and as HEAD.
    await same(`${path}?asset=hero.avif`, 200, kept(type, body.length), body);
    await same(path, 200, kept(type, body.length), '', { method: 'HEAD' });
  }
  assert.equal(calls.length, SERVED.length);
});

test('the installer is a shell script read from files/install.sh', async () => {
  const script = await (await get('/install.sh')).text();
  assert.ok(script.startsWith('#!/'));
  assert.deepEqual(calls, [`${RAW}/main/files/install.sh`]);
  assert.deepEqual([...stored.keys()], [`${HOST}/install.sh`]);
});

test('packages keep their address and their year in the cache', async () => {
  const year = 'public, max-age=31536000, immutable';
  await same(
    '/packages/v1.2.3/enerthya-host-v1.2.3.tar.gz',
    200,
    kept('application/gzip', GZ.length, year),
    GZ,
  );
  await same(
    '/packages/v1.2.3/SHA256SUMS',
    200,
    kept('text/plain; charset=utf-8', GZ.length, year),
    GZ,
  );
  assert.deepEqual(calls, [
    `${RAW}/packages/v1.2.3/enerthya-host-v1.2.3.tar.gz`,
    `${RAW}/packages/v1.2.3/SHA256SUMS`,
  ]);
});

test('everything else is still a 404 in plain text, without asking GitHub', async () => {
  for (const path of [
    '/nothing',
    '/index.html',
    '/favicon.ico',
    '/robots.txt',
    '/page',
    '/page/index.html',
    '/page/assets/hero.avif',
    '/assets/hero.avif',
    '/hero.avif',
    '/images/',
    '/images/hero.avif',
    '/%3Fasset=hero.avif',
    '//',
    '/install.sh/',
    '/INSTALL.SH',
    '/packages/',
    '/packages/v1.2.3',
  ]) {
    await same(path, 404, TEXT, MISSING);
  }
  assert.equal(calls.length, 0);
  // Well formed, but not in the repository.
  await same('/images/nothing.webp', 404, TEXT, MISSING);
  await same('/enerthya-host/templates/nothing.json', 404, TEXT, MISSING);
  await same('/packages/v9.9.9/SHA256SUMS', 404, TEXT, MISSING);
});

test('other methods and a silent GitHub answer as before', async () => {
  for (const path of ['/', '/install.sh']) {
    await same(path, 405, { ...TEXT, allow: 'GET, HEAD' }, 'Only GET and HEAD.\n', {
      method: 'POST',
      body: 'x',
    });
  }
  globalThis.fetch = async () => new Response('', { status: 503 });
  await same('/install.sh', 502, TEXT, 'GitHub answered 503. Try again in a minute.\n');
  globalThis.fetch = async () => {
    throw new Error('network');
  };
  await same('/install.sh', 502, TEXT, 'GitHub did not answer. Try again in a minute.\n');
  assert.equal(stored.size, 0);
});
