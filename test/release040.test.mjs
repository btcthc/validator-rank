// 0.4.0: versions, run token, gap-safe sync, data-shape guard, framing, explorer client, estimates, active blocks,
// role and balance alerts, license lookup, and no real addresses in the repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeRanking } from '../src/rank.mjs';
import { decode, holesOf, syncRecords } from '../src/records.mjs';
import { diffAlerts, judge, judgeBalance, judgeRole, trackRoles } from '../src/alerts.mjs';
import { createExplorer, VERSION, USER_AGENT } from '../src/explorer.mjs';
import { createContext, runPass, shapeOf } from '../src/daemon.mjs';
import { daemonPid, daemonRunning, looksLikeOurs } from '../src/proc.mjs';
import { handler, securityHeaders, licenseLookup } from '../src/server.mjs';
import { hubOrigins } from '../src/hubalerts.mjs';
import { longOf, mergeHistory } from '../src/insights.mjs';
import { statusOf } from '../src/status.mjs';
import { files, writeJson } from '../src/store.mjs';
import { addWatch, addWatchMany, defaultLabel, loadSettings, loadWatch } from '../src/watchlist.mjs';
import { nickname } from '../src/nickname.mjs';
import { A1, A2, A3, A4, DAY, HOUR, MIN, makeNetwork, fakeExplorer, fakeAddress, tmpData } from './fixtures.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const quiet = () => {};
const yes = { validator: true, whitelisted: true, indexer: false, license: '7', balance: '2000000000000000000', staked: '0' };

test('one version in agenthub.json, package.json and the explorer client; publisher 88; AgentHub 0.2.43+', () => {
  const m = JSON.parse(readFileSync(join(root, 'agenthub.json'), 'utf8'));
  const p = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(m.version, p.version); assert.equal(m.version, VERSION);
  assert.match(USER_AGENT, new RegExp(`validator-rank/${VERSION.replace(/\./g, '\\.')} \\(\\+https://github\\.com/`));
  assert.equal(m.publisher.name, '88'); assert.equal(p.author, '88');
  assert.equal(m.compatibility.agentHub, '>=0.2.43');
  assert.equal(m.dashboard.fromStatus, 'url');
});

test('no real trac1 address anywhere in the code, page, tests or docs (synthetic ones are made at run time)', () => {
  // The one allowed literal: a throwaway key's address made for the signature test vector.
  const allowed = new Set([JSON.parse(readFileSync(join(root, 'test/vector.json'), 'utf8')).address]);
  const found = [];
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.git') continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.(mjs|js|json|md|html|css|yml|svg|txt)$/.test(name)) continue;
      for (const m of readFileSync(p, 'utf8').matchAll(/trac1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38,}/g)) if (!allowed.has(m[0])) found.push(`${p.slice(root.length)}: ${m[0].slice(0, 12)}…`);
    }
  };
  walk(root);
  assert.deepEqual(found, []);
});

test('run token: a foreign process with the PID in daemon.pid is not taken for the daemon', async () => {
  const data = tmpData('vr-pid-');
  // the PID of this test process (alive, but not a TracRank daemon) and a token nobody serves
  writeJson(files(data).pid, { pid: process.pid, token: 'a'.repeat(32), port: 1, startedAt: Date.now() - HOUR });
  assert.equal(await daemonRunning(data, { pinger: async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); } }), null);
  assert.equal(await daemonRunning(data, { pinger: async () => ({ token: 'b'.repeat(32) }) }), null, 'another TracRank answers with another token');
  const ok = await daemonRunning(data, { pinger: async () => ({ token: 'a'.repeat(32) }) });
  assert.equal(ok.pid, process.pid); assert.equal(ok.url, 'http://127.0.0.1:1/');
  // fallback by command line: on Linux /proc tells, on macOS ps tells, elsewhere unknown (null)
  assert.equal(looksLikeOurs(123, { platform: 'linux', readProc: () => 'node\0/usr/bin/sleep\0' }), false);
  assert.equal(looksLikeOurs(123, { platform: 'linux', readProc: () => 'node\0/x/bin/validator-rank.mjs\0start' }), true);
  assert.equal(looksLikeOurs(123, { platform: 'darwin', ps: () => 'node /x/bin/validator-rank.mjs start\n' }), true);
  assert.equal(looksLikeOurs(123, { platform: 'win32' }), null);
  assert.equal(daemonPid(data, { platform: 'linux', readProc: () => 'bash' }), null);
  writeJson(files(data).pid, { pid: null });
  assert.equal(await daemonRunning(data), null);
  assert.equal(statusOf(data, { running: false }).url, null);
});

test('sync: an empty page at the head is "try again", in the tail it never marks the window covered; holes are read again', async () => {
  const now = Date.now();
  const net = { list: makeNetwork({ now, count: 8 * 24 * 30, every: 2 * MIN }) };
  const ex = fakeExplorer(net);
  const cache = decode(null);
  // the very first page comes back empty: nothing changes, the pass reports an error
  net.glitch = offset => (offset === 0 ? { count: null, list: [] } : null);
  await assert.rejects(syncRecords(cache, { explorer: ex, now, maxTail: 50 }), /empty answer/);
  assert.equal(cache.map.size, 0);
  // the tail gets an empty page after a few: not covered, picked up next pass
  let calls = 0;
  net.glitch = () => (++calls === 60 ? { count: null, list: [] } : null);
  await syncRecords(cache, { explorer: ex, now, maxTail: 50 });
  await syncRecords(cache, { explorer: ex, now, maxTail: 50 });
  assert.equal(cache.covered, false, 'an empty tail page does not end the fill');
  net.glitch = null;
  for (let i = 0; i < 30 && !cache.covered; i++) await syncRecords(cache, { explorer: ex, now, maxTail: 50 });
  assert.equal(cache.covered, true);
  // a short page in the middle of the head leaves a hole, which the same pass reads again
  const later = now + 30 * MIN;
  const fresh = Array.from({ length: 60 }, (_, i) => ({ id: net.list[0].id + 60 - i, at: later - i * 30_000, va: A4, type: 12 }));
  net.list.unshift(...fresh);
  net.glitch = (offset, n) => (offset === 20 && n < 1e9 && !net.done ? (net.done = true, { count: null, list: net.list.slice(20, 25) }) : null);
  const r = await syncRecords(cache, { explorer: ex, now: later });
  assert.ok(r.holePages >= 1, 'the hole was read again');
  assert.equal(r.holes, 0);
  assert.deepEqual(holesOf(cache.map, { from: later - 7 * DAY }), []);
});

test('data-shape guard: records without the validator field hold the alerts', async () => {
  const now = Date.now();
  const recs = new Map();
  for (let i = 0; i < 40; i++) recs.set(i + 1, [now - i * MIN, i % 5 === 0 ? A1 : '', 12]);
  assert.equal(shapeOf(recs, now).broken, true);
  for (let i = 0; i < 40; i++) recs.set(i + 1, [now - i * MIN, A1, 12]);
  assert.equal(shapeOf(recs, now).broken, false);
  // a pass on such data: my validator is "not judged (data format)", no alert raised, a banner in the status
  const data = tmpData('vr-shape-');
  addWatch(data, A1, 'node-a');
  const list = makeNetwork({ now, count: 7 * 24 * 20 + 40, every: 3 * MIN }).map((r, i) => (i < 60 ? { ...r, va: '' } : r));
  const s = await runPass(data, createContext(data, { explorer: fakeExplorer({ list }), log: quiet }), now);
  assert.equal(s.mine[0].key, 'dataFormat');
  const st = statusOf(data, { now });
  assert.ok(st.dataFormat); assert.equal(st.events.filter(e => e.kind === 'raised' && !e.key.startsWith('lowBalance')).length, 0);
});

test('framing: only the AgentHub page that started the app; no X-Frame-Options', () => {
  assert.deepEqual(hubOrigins({}), []);
  const env = { AGENTHUB_APP_API: 'http://127.0.0.1:7420/app-api/v1', AGENT_HUB_ORIGIN: 'http://localhost:7420' };
  assert.deepEqual(hubOrigins(env), ['http://127.0.0.1:7420', 'http://localhost:7420']);
  const h = securityHeaders(env);
  assert.match(h['content-security-policy'], /frame-ancestors http:\/\/127\.0\.0\.1:7420 http:\/\/localhost:7420$/);
  assert.equal(h['x-frame-options'], undefined);
  assert.match(securityHeaders({})['content-security-policy'], /frame-ancestors 'none'/);
  assert.deepEqual(hubOrigins({ AGENT_HUB_ORIGIN: 'https://evil.example:7420' }), []);
});

test('explorer client: 429 pauses and slows down, 5xx retries with back-off, a huge answer is refused', async () => {
  const sleeps = [];
  const sleeper = async ms => { sleeps.push(ms); };
  const answers = [];
  const fetcher = async () => answers.shift()();
  const res = (status, body) => () => ({ status, ok: status >= 200 && status < 300, text: async () => body });
  const ex = createExplorer({ fetcher, sleeper, spacingMs: 0, pause429Ms: 60_000 });
  answers.push(res(429, ''), res(200, '{"transactions":[],"count":0}'));
  assert.deepEqual((await ex.records()).list, []);
  assert.equal(ex.stats.limited, 1); assert.ok(sleeps.includes(60_000)); assert.ok(ex.stats.spacingMs >= 0);
  const slow = createExplorer({ fetcher, sleeper, spacingMs: 1000, maxSpacingMs: 3000 });
  answers.push(res(429, ''), res(429, ''), res(200, '{}'));
  await slow.get('/x');
  assert.equal(slow.stats.spacingMs, 1563, '×1.25 twice');
  sleeps.length = 0;
  answers.push(res(502, ''), res(503, ''), res(200, '{"ok":1}'));
  assert.deepEqual(await ex.get('/y'), { ok: 1 });
  assert.deepEqual(sleeps.filter(x => x >= 2000), [2000, 4000], 'back-off 2 s, 4 s');
  answers.push(res(200, 'x'.repeat(2 * 1024 * 1024 + 1)));
  await assert.rejects(ex.get('/big'), /too large/);
  answers.push(res(404, '{}'));
  await assert.rejects(ex.get('/missing'), /HTTP 404/);
});

test('estimated earnings and active 4-hour blocks', () => {
  const now = Date.UTC(2026, 11, 13, 12, 10);
  const map = new Map();
  let id = 1;
  // A1: one subnet record every hour for 7 days → every block active; A2: only in the last day, plus a transfer and an AddWriter
  for (let i = 0; i < 7 * 24; i++) map.set(id++, [now - i * HOUR, A1, 12]);
  for (let i = 0; i < 6; i++) map.set(id++, [now - i * HOUR, A2, 12]);
  map.set(id++, [now - 2 * HOUR, A2, 13]); map.set(id++, [now - 3 * HOUR, A2, 5]); map.set(id++, [now - 4 * HOUR, A2, 4]);
  const R = computeRanking({ records: map, now });
  const row = a => R.rows.find(r => r.address === a);
  assert.equal(row(A1).earn1, 0.375, '25 records inside the 24 h (both ends)'); assert.equal(row(A1).earnN, 2.52);
  assert.equal(row(A2).earn1, 6 * 0.015 + 2 * 0.0225, 'type 4 is not priced');
  assert.ok(R.blocksTotal >= 40 && R.blocksTotal <= 42);
  assert.equal(row(A1).activeBlocks, 1); assert.ok(row(A2).activeBlocks < 0.1);
  assert.equal(row(A1).activeBlocksPct, 100); assert.equal(row(A2).activeBlocksPct, 50);
  assert.ok(row(A1).chanceEmpty < 0.02);
  // 30 days only with 30 complete days of history
  const days = {};
  for (let d = 1; d <= 29; d++) days[new Date(now - d * DAY).toISOString().slice(0, 10)] = { [A1]: [1, 24, 63, 3600] };
  assert.deepEqual(longOf(A1, mergeHistory({ v: 2, days }, {}, now), now), { activeBlocks30: null, earn30: null });
  days[new Date(now - 30 * DAY).toISOString().slice(0, 10)] = { [A1]: [1, 24, 0b000111, 3600] };
  const l = longOf(A1, mergeHistory({ v: 2, days }, {}, now), now);
  assert.equal(l.earn30, 10.8); assert.equal(Math.round(l.activeBlocks30 * 180), 177);
});

test('role lost after two reads in a row; low balance; the silence alert of a lost validator clears', () => {
  const t0 = Date.now();
  const read = (at, validator) => ({ [A1]: { at, validator } });
  let roles = trackRoles({}, [A1], read(t0, true));
  assert.equal(judgeRole(roles[A1]).level, 'ok');
  roles = trackRoles(roles, [A1], read(t0 + 30 * MIN, false), { [A1]: t0 });
  assert.equal(judgeRole(roles[A1]).key, 'roleCheck', 'one read is not enough');
  roles = trackRoles(roles, [A1], read(t0 + 40 * MIN, false), { [A1]: t0 + 30 * MIN });
  assert.equal(roles[A1].falseReads, 1, 'reads closer than 25 min count once');
  roles = trackRoles(roles, [A1], read(t0 + 60 * MIN, false), { [A1]: t0 + 40 * MIN });
  assert.equal(judgeRole(roles[A1]).level, 'bad'); assert.equal(judgeRole(roles[A1]).key, 'roleLost');
  roles = trackRoles(roles, [A1], read(t0 + 90 * MIN, true), { [A1]: t0 + 60 * MIN });
  assert.equal(judgeRole(roles[A1]).key, 'roleBack');
  // never a validator: not tracked
  assert.equal(judgeRole(trackRoles({}, [A2], { [A2]: { at: t0, validator: false } })[A2]).level, 'unknown');
  // balance
  assert.equal(judgeBalance(0.6, { validator: true }).level, 'ok');
  assert.equal(judgeBalance(0.4, { validator: true }).level, 'warn');
  assert.equal(judgeBalance(0.2, { validator: true }).level, 'bad');
  assert.equal(judgeBalance(null, { validator: true }).level, 'unknown');
  // a validator that lost its role and still has validations this week: "not a validator" clears the open silence alert
  const R = { medianN: 168, days: 7, coverHours: 168, newestAt: t0 - MIN };
  const j = judge({ validator: false, dN: 30, last: t0 - 10 * HOUR }, [], R, { now: t0, dataAt: t0, roleLost: true });
  assert.equal(j.key, 'notValidator');
  let s = diffAlerts({}, [{ address: A1, label: 'a', level: 'bad', key: 'silent', params: {} }], 1);
  s = diffAlerts(s, [{ address: A1, label: 'a', ...j }], 2);
  assert.deepEqual(s.open, {}); assert.equal(s.events[0].key, 'notValidator');
});

test('add by license number; unique default names; defaults: groups off; nicknames never repeat a word', async () => {
  const data = tmpData('vr-lic-');
  const now = Date.now();
  const ex = fakeExplorer({ list: makeNetwork({ now, count: 7 * 24 * 20 + 40, every: 3 * MIN }) }, { info: { [A2]: { ...yes, license: '129' } } });
  await runPass(data, createContext(data, { explorer: ex, log: quiet }), now);
  assert.equal(licenseLookup(data, '129'), A2);
  const r = addWatchMany(data, '#129', 'mine', { byLicense: n => licenseLookup(data, n) });
  assert.equal(r.ok, true); assert.equal(loadWatch(data)[0].address, A2);
  const miss = addWatchMany(data, '555', '', { byLicense: n => licenseLookup(data, n) });
  assert.equal(miss.failed[0].code, 'licenseUnknown');
  assert.equal(defaultLabel([{ label: 'Validator 1' }, { label: 'Validator 3' }]), 'Validator 2');
  addWatch(data, A3); addWatch(data, A4);
  assert.equal(new Set(loadWatch(data).map(e => e.label)).size, 3);
  assert.equal(loadSettings(data).groups, false);
  assert.equal(ex.calls.filter(c => c[0] === 'addressPage').length, 0, 'no funding reads while groups are off');
  for (let i = 0; i < 3000; i++) { const [a, b] = nickname(fakeAddress('n' + i)).split(' '); assert.notEqual(a, b); }
});

test('page server: ping answers the run token; the status prints the real page address', async () => {
  const data = tmpData('vr-ping-');
  const h = handler(data, { port: 7491, token: 'tok' });
  const res = await new Promise(resolve => {
    const r = { writeHead(s, hd) { this.status = s; this.headers = hd; }, end(b) { this.body = String(b ?? ''); resolve(this); } };
    h({ method: 'GET', url: '/api/ping', headers: { host: '127.0.0.1:7491' } }, r);
  });
  assert.equal(JSON.parse(res.body).token, 'tok');
  writeJson(files(data).pid, { pid: process.pid, token: 'tok', port: 7491, startedAt: Date.now() });
  assert.equal(statusOf(data, { running: true, port: 7491 }).url, 'http://127.0.0.1:7491/');
});

test('pass: role lost and low balance reach AgentHub as alarm and warn', async () => {
  const data = tmpData('vr-role-');
  const now = Date.now();
  const list = makeNetwork({ now: now + 2 * HOUR, count: 7 * 24 * 20 + 80, every: 3 * MIN });
  const info = { [A1]: { ...yes, balance: '400000000000000000' } }; // 0.4 TNK
  const ex = fakeExplorer({ list }, { info });
  addWatch(data, A1, 'node-a');
  const sent = [];
  const ctx = createContext(data, { explorer: ex, log: quiet });
  ctx.syncHub = async (d, wanted) => { sent.length = 0; sent.push(...wanted); return { available: true, open: wanted.length, error: null }; };
  await runPass(data, ctx, now);
  assert.ok(sent.some(a => a.key === 'balance:' + A1 && a.level === 'warn' && /low balance/.test(a.title)));
  info[A1] = { ...info[A1], validator: false };
  await runPass(data, ctx, now + 31 * MIN);
  assert.ok(!sent.some(a => a.key === 'role:' + A1), 'one read is not enough');
  await runPass(data, ctx, now + 62 * MIN);
  const role = sent.find(a => a.key === 'role:' + A1);
  assert.equal(role?.level, 'alarm'); assert.match(role.text, /add_writer/);
  const st = statusOf(data, { now: now + 62 * MIN });
  assert.equal(st.mine[0].level, 'bad'); assert.equal(st.mine[0].role.key, 'roleLost');
});
