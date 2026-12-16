/**
 * cdn.enerthya.website: hands out what this repository holds.
 *
 * Small files are in files/ on the main branch, packages are on the packages
 * branch. This fetches them from GitHub, keeps copies in Cloudflare's cache and
 * holds no key.
 */
const REPO = 'https://raw.githubusercontent.com/Versune/enerthya-cdn';
const HOME = 'https://enerthya.website/host';

const YEAR = 31_536_000;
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

export default {
  async fetch(request, _env, context) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plain(405, 'Only GET and HEAD.', { allow: 'GET, HEAD' });
    }
    const url = new URL(request.url);
    if (url.pathname === '/') return Response.redirect(HOME, 302);

    const file = resolve(url.pathname);
    if (!file) return plain(404, 'There is no such file here.');

    // Without the query string, so that it cannot be used to skip the cache.
    const key = new Request(url.origin + url.pathname);
    let response = await caches.default.match(key);
    if (!response) {
      try {
        response = await load(file);
      } catch {
        return plain(502, 'GitHub did not answer. Try again in a minute.');
      }
      if (response.ok) context.waitUntil(caches.default.put(key, response.clone()));
    }
    return request.method === 'HEAD' ? new Response(null, response) : response;
  },
};
