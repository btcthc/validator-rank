// The page: a small HTTP server on 127.0.0.1 only. Page files from a fixed list and a JSON API.
// Writes (my validators, language, settings, names) need a JSON body and the X-Validator-Rank header, so a web
// page elsewhere cannot trigger them (browsers send neither cross-site without a preflight this server refuses), and
// the Host header must be the loopback address, which stops DNS-rebinding tricks.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { checkAddress } from './address.mjs';
import { LANGS, saveLang, TEXT } from './i18n.mjs';
import { loadState, statusOf } from './status.mjs';
import { makeChallenge, removeClaim, verifyClaim } from './claims.mjs';
import { files, readJson } from './store.mjs';
import { addWatchMany, removeWatch, saveSettings } from './watchlist.mjs';
import { hubApi, hubOrigins, keysTask } from './hubalerts.mjs';
import { APP_NAME, APP_BY } from './brand.mjs';

export const DEFAULT_PORT = Number(process.env.VRANK_PORT) || 7490;
export const PORT_TRIES = 20; // 7490 busy: the next free one up to 7509 (status prints the real address)
const HOST = '127.0.0.1';
const here = p => fileURLToPath(new URL(p, import.meta.url));
const STATIC = {
  '/': ['../page/index.html', 'text/html; charset=utf-8'],
  '/app.css': ['../page/app.css', 'text/css; charset=utf-8'],
  '/app.js': ['../page/app.js', 'text/javascript; charset=utf-8'],
  '/b88.svg': ['../page/b88.svg', 'image/svg+xml'],
  '/icon.svg': ['../assets/icon.svg', 'image/svg+xml'],
  '/fonts/Tektur-Bold.ttf': ['../assets/fonts/Tektur-Bold.ttf', 'font/ttf'],
  '/fonts/IBMPlexSans-Regular.woff2': ['../assets/fonts/IBMPlexSans-Regular.woff2', 'font/woff2'],
  '/fonts/IBMPlexSans-SemiBold.woff2': ['../assets/fonts/IBMPlexSans-SemiBold.woff2', 'font/woff2'],
  '/fonts/IBMPlexMono-Regular.woff2': ['../assets/fonts/IBMPlexMono-Regular.woff2', 'font/woff2'],
  '/fonts/IBMPlexMono-Medium.woff2': ['../assets/fonts/IBMPlexMono-Medium.woff2', 'font/woff2'],
  '/fonts/RobotoFlex-WideExtraBold.woff': ['../assets/fonts/RobotoFlex-WideExtraBold.woff', 'font/woff'],
};
/**
 * Headers of every answer. frame-ancestors: only the AgentHub page that started the app may show it in a frame (its
 * origin comes from the hub's env); started without AgentHub, no page may. No X-Frame-Options (it would override this).
 */
export function securityHeaders(env = process.env) {
  const origins = hubOrigins(env);
  return {
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
    'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; "
      + `font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${origins.length ? origins.join(' ') : "'none'"}`,
  };
}

function sendRaw(res, status, body, type = 'application/json; charset=utf-8', headers = securityHeaders()) {
  res.writeHead(status, { 'content-type': type, ...headers });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > 8192) throw new Error('too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export function handler(data, { port = DEFAULT_PORT, token = null, env = process.env } = {}) {
  const hosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);
  const headers = securityHeaders(env);
  const send = (res, status, body, type) => sendRaw(res, status, body, type, headers);
  return async (req, res) => {
    try {
      if (!hosts.has(String(req.headers.host ?? ''))) return send(res, 421, { error: 'wrong host' });
      const url = new URL(req.url, 'http://x');
      const path = url.pathname;
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (STATIC[path]) {
          const [file, type] = STATIC[path];
          return send(res, 200, req.method === 'HEAD' ? '' : readFileSync(here(file)), type);
        }
        if (path === '/api/ping') return send(res, 200, { token });
        if (path === '/api/state') {
          const { panels, ...s } = statusOf(data, { running: true, port });
          const st = loadState(data);
          return send(res, 200, { ...s, hubApi: !!hubApi(), rows: st?.rows ?? [], groups: st?.groups ?? null });
        }
        if (path === '/api/hours') {
          const c = checkAddress(url.searchParams.get('address'));
          if (!c.ok) return send(res, 400, { error: c.error, code: c.code, params: c.params });
          const h = readJson(files(data).hours, null);
          return send(res, 200, { start: h?.start ?? null, step: h?.step ?? 3600_000, counts: h?.by?.[c.address] ?? null });
        }
        if (path === '/api/i18n') return send(res, 200, { name: APP_NAME, by: APP_BY, langs: LANGS, text: TEXT });
        return send(res, 404, { error: 'not found' });
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json') || req.headers['x-validator-rank'] !== '1') {
        return send(res, 403, { error: 'forbidden', code: 'forbidden' });
      }
      const body = await readBody(req);
      let out;
      if (path === '/api/watch') out = addWatchMany(data, body.address, body.label, { byLicense: n => licenseLookup(data, n) });
      else if (path === '/api/keys') out = await keysTask();
      else if (path === '/api/unwatch') out = removeWatch(data, body.address);
      else if (path === '/api/settings') out = saveSettings(data, body);
      else if (path === '/api/lang') { const lang = saveLang(data, body.lang); out = lang ? { ok: true, lang } : { ok: false, code: 'lang', params: {}, error: 'en, zh or ru' }; }
      else if (path === '/api/claim') {
        out = body.action === 'verify' ? verifyClaim(data, body.address, body.signature, { message: body.message || null })
          : body.action === 'remove' ? removeClaim(data, body.address) : makeChallenge(data, body.address, body.name);
      }
      else return send(res, 404, { error: 'not found' });
      return send(res, out.ok ? 200 : 400, out);
    } catch {
      return send(res, 400, { error: 'bad request', code: 'badRequest' });
    }
  };
}

/** The address of a license number in the last table ("129" → trac1…), or null. */
export function licenseLookup(data, n) {
  const rows = loadState(data)?.rows ?? [];
  const hit = rows.filter(r => r.license !== null && String(r.license) === String(n));
  return hit.length === 1 ? hit[0].address : null;
}

/** Listens on the port asked for; without one, on 7490 or the next free port. Returns { url, port, close, server }. */
export async function startServer(data, { port, token = null, tries = port ? 1 : PORT_TRIES } = {}) {
  const first = port ?? DEFAULT_PORT;
  let lastError;
  for (let p = first; p < first + tries; p++) {
    const server = createServer(handler(data, { port: p, token }));
    server.requestTimeout = 10_000;
    try {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(p, HOST, resolve); });
      return { url: `http://${HOST}:${p}/`, port: p, close: () => server.close(), server };
    } catch (e) {
      lastError = e;
      if (e?.code !== 'EADDRINUSE') throw e;
    }
  }
  throw Object.assign(lastError, { port: first });
}
