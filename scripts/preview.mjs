// The Worker on this computer, answering with the files of this working tree
// instead of GitHub's. Nothing leaves the machine; packages, which live on another
// branch, are a 404 here. Usage: node scripts/preview.mjs [port]
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import worker from '../src/worker.js';

const MAIN = 'https://raw.githubusercontent.com/Versune/enerthya-cdn/main/';
const ROOT = new URL('../', import.meta.url);

globalThis.fetch = async (url) => {
  const path = String(url);
  const body = path.startsWith(MAIN)
    ? await readFile(new URL(path.slice(MAIN.length), ROOT)).catch(() => null)
    : null;
  return body
    ? new Response(body, { headers: { 'content-length': String(body.length) } })
    : new Response('', { status: 404 });
};
// No cache, so that a saved file shows up on the next reload.
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };

const port = Number(process.argv[2] ?? 8788);
createServer(async (request, response) => {
  const { method, url } = request;
  const answer = await worker.fetch(
    new Request(new URL(url, `http://127.0.0.1:${port}`), { method }),
    {},
    { waitUntil() {} },
  );
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
