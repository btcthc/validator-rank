// Is the daemon of this data folder running? A PID alone is not proof: after an unclean shutdown (a WSL restart, a
// crash) the PID in daemon.pid may belong to another process. So the daemon writes a random run token to daemon.pid
// and serves it on its loopback page (GET /api/ping). A matching token is proof on every platform (Linux, macOS,
// Windows). When the page cannot be asked (a synchronous caller, a slow answer), the fallback is the PID plus, where the
// system tells it, the process's command line (/proc on Linux, ps on macOS).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { files, readJson } from './store.mjs';

export const STARTING_MS = 30_000;

/** The daemon.pid record: { pid, token, port, startedAt } or null. */
export function pidRecord(data) {
  const p = readJson(files(data).pid);
  return Number.isSafeInteger(p?.pid) && p.pid > 0 ? p : null;
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };

/** true / false when the system can tell whether the PID runs validator-rank; null when it cannot. */
export function looksLikeOurs(pid, { platform = process.platform, readProc = p => readFileSync(p, 'utf8'), ps = pidArg => execFileSync('ps', ['-o', 'command=', '-p', pidArg], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }) } = {}) {
  try {
    if (platform === 'linux') return /validator-rank/.test(readProc(`/proc/${pid}/cmdline`).replace(/\0/g, ' '));
    if (platform === 'darwin' || platform === 'freebsd' || platform === 'openbsd') return /validator-rank/.test(ps(String(pid)));
  } catch { return platform === 'linux' ? false : null; }
  return null;
}

/** Synchronous best guess: the PID when the process is alive and (where the system can tell) runs validator-rank. */
export function daemonPid(data, opts = {}) {
  const p = pidRecord(data);
  if (!p || !alive(p.pid)) return null;
  return looksLikeOurs(p.pid, opts) === false ? null : p.pid;
}

/** GET /api/ping of the daemon's page: { token } or throws. */
export function ping(port, { timeoutMs = 2000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/api/ping', method: 'GET', headers: { host: `127.0.0.1:${port}` }, timeout: timeoutMs }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; if (body.length > 4096) req.destroy(new Error('too large')); });
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end();
  });
}

/**
 * The running daemon of this folder, checked by its run token: { pid, port, url, startedAt } or null.
 * Nothing listening on its port means it is not running (unless it started less than 30 s ago and is still starting).
 */
export async function daemonRunning(data, { now = Date.now(), pinger = ping, ...opts } = {}) {
  const p = pidRecord(data);
  if (!p || !alive(p.pid)) return null;
  const view = { pid: p.pid, port: p.port ?? null, url: p.port ? `http://127.0.0.1:${p.port}/` : null, startedAt: p.startedAt ?? null };
  if (!p.token || !p.port) return now - (p.startedAt ?? 0) < STARTING_MS && looksLikeOurs(p.pid, opts) !== false ? view : null;
  try {
    const r = await pinger(p.port);
    return r?.token === p.token ? view : null;
  } catch (e) {
    if (e?.code === 'ECONNREFUSED') return null;
    return looksLikeOurs(p.pid, opts) === false ? null : view; // slow answer: fall back to the PID check
  }
}
