/**
 * cdn.enerthya.website: hands out what this repository holds.
 *
 * Small files are in files/ on the main branch, packages are on the packages
 * branch. This fetches them from GitHub, keeps copies in Cloudflare's cache and
 * holds no key. The address / is a page about them, made from page/.
 */
const REPO = 'https://raw.githubusercontent.com/Versune/enerthya-cdn';
const HOME = 'https://enerthya.website/host';

const YEAR = 31_536_000;
const DAY = 86_400;
const FIVE_MINUTES = 300;

const TYPES = {
  gz: 'application/gzip',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
  sh: 'text/x-shellscript; charset=utf-8',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};
const TEXT = 'text/plain; charset=utf-8';

const FILE = /^\/(install\.sh|(versions|releases)\.json|images\/[a-z0-9-]+\.(png|svg|webp))$/;
const PACKAGE = /^\/packages\/(v\d+\.\d+\.\d+)\/(SHA256SUMS|enerthya-host-\1\.tar\.gz)$/;
const TEMPLATE_FILE = /^\/enerthya-host\/templates\/(index|[a-z0-9][a-z0-9-]*)\.json$/;

/** The catalog, or one template in it. A bare directory address is the catalog. */
export function templatePath(path) {
  const bare = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (bare === '/enerthya-host/templates') return '/enerthya-host/templates/index.json';
  return TEMPLATE_FILE.test(bare) ? bare : null;
}

/** Where a path is kept and for how long, or null when it is not one of ours. */
export function resolve(path) {
  const type = TYPES[path.split('.').pop()] ?? TEXT;
  if (FILE.test(path)) return { url: `${REPO}/main/files${path}`, type, seconds: FIVE_MINUTES };
  const template = templatePath(path);
  if (template) return { url: `${REPO}/main/files${template}`, type: TYPES.json, seconds: FIVE_MINUTES };
  // A published package never changes.
  if (PACKAGE.test(path)) return { url: REPO + path, type, seconds: YEAR };
  return null;
}

const SAFE = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
};

const plain = (status, text, extra = {}) =>
  new Response(`${text}\n`, {
    status,
    headers: { ...SAFE, 'content-type': TEXT, 'cache-control': 'no-store', ...extra },
  });

async function load({ url, type, seconds }) {
  const upstream = await fetch(url, { headers: { 'user-agent': 'enerthya-cdn' } });
  if (upstream.status === 404) return plain(404, 'There is no such file here.');
  if (!upstream.ok) return plain(502, `GitHub answered ${upstream.status}. Try again in a minute.`);

  const response = new Response(upstream.body, {
    headers: {
      ...SAFE,
      'access-control-allow-origin': '*',
      'cache-control': `public, max-age=${seconds}${seconds === YEAR ? ', immutable' : ''}`,
      'content-type': type,
    },
  });
  const length = upstream.headers.get('content-length');
  // With an encoding, the length is the one of the compressed body.
  if (length && !upstream.headers.get('content-encoding')) {
    response.headers.set('content-length', length);
  }
  return response;
}

/** What the page loads, asked for as /?asset=name so that no other address is taken. */
const ASSETS = new Map([
  ['favicon.png', 'image/png'],
  ['hero.avif', 'image/avif'],
  ['hero.webp', 'image/webp'],
  ['hero-medium.avif', 'image/avif'],
  ['hero-small.avif', 'image/avif'],
  ['host-grotesk.woff2', 'font/woff2'],
  ['ibm-plex-mono.woff2', 'font/woff2'],
  ['symbol.webp', 'image/webp'],
]);

const PAGE_HEADERS = {
  ...SAFE,
  'cache-control': `public, max-age=${FIVE_MINUTES}`,
  'content-security-policy':
    "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; " +
    "script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'content-type': 'text/html; charset=utf-8',
};

const escape = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const day = (value) =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));

/** A value that came from a file, or an error when it does not look as it should. */
function expect(value, pattern) {
  if (!pattern.test(value)) throw new Error(`Unexpected value: ${value}`);
  return value;
}

const VERSION = /^\d+\.\d+\.\d+$/;
const packagePath = (version) => `/packages/v${version}/enerthya-host-v${version}.tar.gz`;
const releasePage = (version) => `https://github.com/Versune/enerthya-host/releases/tag/v${version}`;

/** The page with the newest version, the ones before it and the catalog in place. */
export function render(page, newest, releases, templates) {
  const version = expect(newest.version, VERSION);
  const older = releases.filter((release) => release.version !== version);
  const values = {
    version,
    version_length: version.length,
    published: day(newest.published),
    sha256: expect(newest.sha256, /^[0-9a-f]{64}$/),
    package: packagePath(version),
    release: releasePage(version),
    older: older
      .map(({ version, published }) => {
        expect(version, VERSION);
        return (
          `<li><b>${version}</b><span>${escape(day(published))}</span>` +
          `<a href="${releasePage(version)}">O que mudou na ${version}</a>` +
          `<a href="${packagePath(version)}">Baixar ${version}</a></li>`
        );
      })
      .join('\n          '),
    apps: templates
      .map(({ id, name }) => {
        expect(id, /^[a-z0-9][a-z0-9-]*$/);
        return `<li><a href="/enerthya-host/templates/${id}.json">${escape(name)}</a></li>`;
      })
      .join('\n          '),
  };
  return page.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!Object.hasOwn(values, name)) throw new Error(`Nothing to put in {{${name}}}`);
    return values[name];
  });
}

async function home() {
  const read = async (path) => {
    const upstream = await fetch(`${REPO}/main/${path}`, {
      headers: { 'user-agent': 'enerthya-cdn' },
    });
    if (!upstream.ok) throw new Error(`GitHub answered ${upstream.status}.`);
    return upstream.text();
  };
  const [page, newest, releases, catalog] = await Promise.all([
    read('page/index.html'),
    read('files/versions.json').then(JSON.parse),
    read('files/releases.json').then(JSON.parse),
    read('files/enerthya-host/templates/index.json').then(JSON.parse),
  ]);
  return new Response(render(page, newest['enerthya-host'], releases, catalog.templates), {
    headers: PAGE_HEADERS,
  });
}

export default {
  async fetch(request, _env, context) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plain(405, 'Only GET and HEAD.', { allow: 'GET, HEAD' });
    }
    const url = new URL(request.url);
    const root = url.pathname === '/';
    const name = root ? url.searchParams.get('asset') : null;
    const asset = ASSETS.has(name) ? name : null;

    const file = asset
      ? { url: `${REPO}/main/page/assets/${asset}`, type: ASSETS.get(asset), seconds: DAY }
      : resolve(url.pathname);
    if (!file && !root) return plain(404, 'There is no such file here.');

    // Without the query string, so that it cannot be used to skip the cache.
    const key = new Request(url.origin + url.pathname + (asset ? `?asset=${asset}` : ''));
    let response = await caches.default.match(key);
    if (!response) {
      try {
        response = file ? await load(file) : await home();
      } catch (error) {
        if (!file) {
          // Without the page, / still leads to the product.
          console.error('The page could not be made:', error);
          return Response.redirect(HOME, 302);
        }
        return plain(502, 'GitHub did not answer. Try again in a minute.');
      }
      if (response.ok) context.waitUntil(caches.default.put(key, response.clone()));
    }
    return request.method === 'HEAD' ? new Response(null, response) : response;
  },
};
