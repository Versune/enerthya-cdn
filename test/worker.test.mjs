import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import worker, { resolve } from '../src/worker.js';

const HOST = 'https://cdn.example';
const RAW = 'https://raw.githubusercontent.com/Versune/enerthya-cdn';
const PACKAGE = '/packages/v1.2.3/enerthya-host-v1.2.3.tar.gz';
let calls;
let files;
let stored;

beforeEach(() => {
  calls = [];
  stored = new Map();
  files = {
    [`${RAW}/main/files/install.sh`]: () => new Response('#!/usr/bin/env bash\n'),
    [RAW + PACKAGE]: () => new Response('package', { headers: { 'content-length': '7' } }),
  };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return files[url]?.() ?? new Response('', { status: 404 });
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

test('the installer is kept for five minutes', async () => {
  const response = await get('/install.sh');
  assert.equal(await response.text(), '#!/usr/bin/env bash\n');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.match(response.headers.get('content-type'), /shellscript/);
});

test('a package is fetched once and kept for good, whatever the query says', async () => {
  const first = await get(PACKAGE);
  assert.equal(await first.text(), 'package');
  assert.equal(first.headers.get('content-length'), '7');
  assert.equal(first.headers.get('content-type'), 'application/gzip');
  assert.match(first.headers.get('cache-control'), /immutable/);
  assert.equal(await (await get(`${PACKAGE}?again=1`)).text(), 'package');
  assert.equal(calls.length, 1);
});

test('a failure is told and never kept', async () => {
  assert.equal((await get('/versions.json')).status, 404);
  files[`${RAW}/main/files/versions.json`] = () => new Response('', { status: 500 });
  assert.equal((await get('/versions.json')).status, 502);
  globalThis.fetch = async () => {
    throw new Error('network');
  };
  assert.equal((await get('/versions.json')).status, 502);
  assert.equal(stored.size, 0);
});

test('only the files of the CDN can be reached', async () => {
  for (const path of [
    '/versions.json',
    '/releases.json',
    '/images/logo.png',
    '/packages/v1.2.3/SHA256SUMS',
    '/enerthya-host/templates',
    '/enerthya-host/templates/',
    '/enerthya-host/templates/index.json',
    '/enerthya-host/templates/uptime-kuma.json',
  ]) {
    assert.ok(resolve(path), path);
  }
  assert.equal(
    resolve('/enerthya-host/templates').url,
    `${RAW}/main/files/enerthya-host/templates/index.json`,
  );
  for (const path of [
    '/README.md',
    '/INSTALL.sh',
    '/images/',
    '/images/../install.sh2',
    '/images/a/b.png',
    '/images/%2e%2e/x.png',
    '/packages/v1.2.3',
    '/packages/main/SHA256SUMS',
    '/packages/v1.2.3/other.tar.gz',
    '/packages/v1.2.3/enerthya-host-v1.2.4.tar.gz',
    '/packages/v1.2.3/SHA256SUMS/x',
    '//evil.example/install.sh',
    '/enerthya-host/templates.json',
    '/enerthya-host/templates/../install.sh',
    '/enerthya-host/templates/%2e%2e/install.sh',
    '/enerthya-host/templates/Nginx.json',
    '/enerthya-host/templates/nginx.json/extra',
  ]) {
    assert.equal(resolve(new URL(HOST + path).pathname), null, path);
  }
  assert.equal((await get('/anything')).status, 404);
  assert.equal((await get('/install.sh', { method: 'POST', body: 'x' })).status, 405);
  assert.equal(calls.length, 0);
});

test('HEAD answers without a body, and the root leads to the product', async () => {
  const head = await get('/install.sh', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const root = await get('/');
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), 'https://enerthya.website/host');
});
