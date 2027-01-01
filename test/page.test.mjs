// The page at `/`: what it says comes from the files the CDN hands out, its links
// lead somewhere, and when it cannot be made `/` redirects as it always did.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { beforeEach, test } from 'node:test';
import worker, { render, resolve } from '../src/worker.js';

const HOST = 'https://cdn.example';
const MAIN = 'https://raw.githubusercontent.com/Versune/enerthya-cdn/main/';
const ROOT = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, ROOT), 'utf8');
const source = await read('page/index.html');
const newest = JSON.parse(await read('files/versions.json'))['enerthya-host'];
const releases = JSON.parse(await read('files/releases.json'));
const { templates } = JSON.parse(await read('files/enerthya-host/templates/index.json'));
const assets = await readdir(new URL('page/assets/', ROOT));
let calls;
let instead;
let stored;

beforeEach(() => {
  calls = [];
  instead = {};
  stored = new Map();
  globalThis.fetch = async (url) => {
    const path = String(url).slice(MAIN.length);
    calls.push(path);
    if (instead[path]) return instead[path]();
    const body = await readFile(new URL(path, ROOT)).catch(() => null);
    return new Response(body ?? '', { status: body ? 200 : 404 });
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

test('the page is HTML, kept for five minutes and made once', async () => {
  const first = await get('/');
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(first.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
  assert.match(first.headers.get('strict-transport-security'), /max-age=31536000/);
  const html = await first.text();
  assert.doesNotMatch(html, /\{\{|undefined|NaN|Invalid Date/);

  const made = calls.length;
  assert.equal(await (await get('/?utm_source=x')).text(), html);
  const head = await get('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(calls.length, made);
});

test('it shows the versions, the checksum and the catalog that are in files/', async () => {
  const html = await (await get('/')).text();
  assert.ok(html.includes(`>${newest.version}</p>`));
  assert.ok(html.includes(`<code>${newest.sha256}</code>`));
  assert.ok(html.includes(`data-copy="${newest.sha256}"`));
  for (const { version, url } of releases) {
    assert.ok(html.includes(`href="/packages/v${version}/enerthya-host-v${version}.tar.gz"`));
    assert.ok(html.includes(`href="${url}"`), url);
  }
  assert.equal(html.match(/>Baixar \d/g).length, releases.length - 1);
  const shown = [...html.matchAll(/templates\/([a-z0-9-]+)\.json">([^<]+)</g)];
  assert.deepEqual(
    shown.map(([, id, name]) => [id, name]),
    templates.map(({ id, name }) => [id, name]),
  );
});

test('a new release and a new template show up on their own', () => {
  const sha256 = 'ab'.repeat(32);
  const html = render(
    source,
    { version: '2.10.0', published: '2027-03-01T12:00:00Z', sha256 },
    [
      { version: '2.10.0', published: '2027-03-01T12:00:00Z' },
      { version: '2.9.1', published: '2027-02-28T12:00:00Z' },
    ],
    [{ id: 'new-one', name: 'A & <b>B</b> "$&"' }],
  );
  assert.ok(html.includes('--chars: 6">2.10.0</p>'));
  assert.ok(html.includes('1 de março de 2027'));
  assert.ok(html.includes('28 de fevereiro de 2027'));
  assert.ok(html.includes('/packages/v2.9.1/enerthya-host-v2.9.1.tar.gz'));
  assert.ok(html.includes('>A &#38; &#60;b&#62;B&#60;/b&#62; &#34;$&#38;&#34;</a>'));
  assert.ok(!html.includes(newest.version));
});

test('the commands and every link lead somewhere', async () => {
  const html = await (await get('/')).text();
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));
  // A srcset is a list of addresses, each one followed by its width.
  const links = [...html.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)].flatMap(([, list]) =>
    list.split(', ').map((link) => link.replace(/ \d+w$/, '')),
  );
  assert.ok(links.length > 30);
  const outside = new Set();
  for (const link of links) {
    if (link.startsWith('#')) assert.ok(ids.has(link.slice(1)), link);
    else if (link.startsWith('/packages/')) assert.ok(resolve(link), link);
    else if (link.startsWith('/')) {
      const response = await get(link);
      assert.equal(response.status, 200, link);
      // An asset that is not in the list would answer with the page itself.
      if (link !== '/') assert.doesNotMatch(response.headers.get('content-type'), /html/, link);
    }
    else outside.add(link);
  }
  assert.deepEqual(
    [...outside].sort(),
    [
      'https://cdn.enerthya.website/',
      'https://enerthya.website',
      'https://enerthya.website/host',
      'https://github.com/Versune/enerthya-host',
      ...releases.map(({ url }) => url),
      'https://x.com/enerthya',
    ].sort(),
  );
  // The commands are the ones in the README, shown and copied alike.
  const readme = await read('README.md');
  const commands = [...html.matchAll(/data-copy="(curl[^"]+)"/g)].map(([, text]) =>
    text.replaceAll('&#10;', '\n'),
  );
  assert.equal(commands.length, 2);
  const shown = html.replace(/<\/?(?:span|code|pre)[^>]*>/g, '');
  for (const command of commands) {
    assert.ok(readme.includes(command), command);
    assert.ok(shown.includes(command), command);
  }
});

test('each asset is served through / alone, and only if it is listed', async () => {
  const types = { png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2' };
  for (const name of assets) {
    const response = await get(`/?asset=${name}`);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get('content-type'), types[name.split('.').pop()], name);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=86400');
    const file = await readFile(new URL(`page/assets/${name}`, ROOT));
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(file), name);
    assert.ok(source.includes(`/?asset=${name}`), `${name} is not used by the page`);
  }
  calls = [];
  const page = await (await get('/')).text();
  for (const name of ['', 'nothing.png', '../index.html', '../../README.md', 'constructor']) {
    assert.equal(await (await get(`/?asset=${encodeURIComponent(name)}`)).text(), page, name);
  }
  assert.ok(!calls.some((path) => path.startsWith('page/assets/')));
});

test('a page that cannot be made redirects to the product and is not kept', async (t) => {
  const told = t.mock.method(console, 'error', () => {});
  const broken = [
    ['page/index.html', () => new Response('', { status: 404 })],
    ['page/index.html', () => new Response('<p>{{nothing}}</p>')],
    ['files/versions.json', () => new Response('', { status: 500 })],
    ['files/versions.json', () => new Response('{')],
    ['files/versions.json', () => new Response('{"enerthya-host":{"version":"1.2.3<b>"}}')],
    ['files/releases.json', () => new Response('{}')],
    ['files/enerthya-host/templates/index.json', () => new Response('{"templates":[{"id":"../x"}]}')],
    [
      'page/index.html',
      () => {
        throw new Error('network');
      },
    ],
  ];
  for (const [path, answer] of broken) {
    instead = { [path]: answer };
    const response = await get('/');
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get('location'), 'https://enerthya.website/host');
    assert.equal(stored.size, 0);
  }
  assert.equal(told.mock.callCount(), broken.length);
});

test('the page is still, and asks for nothing outside the CDN', () => {
  assert.doesNotMatch(source, /<(video|audio|iframe|canvas|marquee)|\.(gif|mp4|webm)\b/i);
  assert.doesNotMatch(source, /@keyframes|animation(-name)?:(?! none)|infinite/);
  assert.doesNotMatch(source, /url\((?!['"]?\/\?asset=)/);
  assert.doesNotMatch(source, /<(img|script|source)[^>]+src(set)?="(?!\/\?asset=)/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /<html lang="pt-BR">/);
});
