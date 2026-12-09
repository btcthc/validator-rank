import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runPass } from '../src/daemon.mjs';
import { loadJob, requestHolders, runHolders } from '../src/holders.mjs';
import { handler } from '../src/server.mjs';
import { statusOf } from '../src/status.mjs';
import { files, readJson } from '../src/store.mjs';
import { addWatch } from '../src/watchlist.mjs';
import { A1, A2, A3, A4, DAY, MIN, makeNetwork, fakeExplorer } from './fixtures.mjs';

const quiet = () => {};
const yes = { validator: true, whitelisted: true, indexer: false, license: '1', balance: '1000000000000000000', staked: '0' };

test('pass: table, my validators judged, status, panels; a seed is merged once', async () => {
  const data = mkdtempSync(join(tmpdir(), 'vr-pass-'));
  const now = Date.now();
  const net = { list: makeNetwork({ now, count: 7 * 24 * 20 + 40, every: 3 * MIN }) };
  addWatch(data, A1, 'node-a'); addWatch(data, A4, 'node-d');
  // seed in the prototype's form: the older half of the records
  const seed = { records: Object.fromEntries(net.list.slice(1000).map(r => [r.id, [r.at, r.va, r.type]])) };
  writeFileSync(files(data).import, JSON.stringify(seed));
  const ex = fakeExplorer(net, { info: { [A1]: { ...yes, license: '129' }, [A4]: { ...yes, license: '246' } } });
  const s = await runPass(data, createContext(data, { explorer: ex, log: quiet }), now);
  assert.equal(existsSync(files(data).import), false);
  assert.equal(s.covered, true);
  assert.ok(ex.calls.filter(c => c[0] === 'records' && c[2] === null).length <= 51, 'the seed spared the old pages');
  assert.equal(s.network.validators, 4);
  const st = statusOf(data, { now, lang: 'ru' });
  assert.equal(st.mine.length, 2);
  const m1 = st.mine.find(m => m.label === 'node-a');
  assert.equal(m1.level, 'ok'); assert.equal(m1.license, '129'); assert.equal(m1.place24h, 1);
  const m4 = st.mine.find(m => m.label === 'node-d');
  assert.equal(m4.silent7d, true); assert.equal(m4.level, 'bad');
  assert.equal(st.panels.summary.tone, 'bad');
  assert.match(st.panels.summary.text, /node-d/);
  assert.equal(st.panels.top.rows.length, 4);
  assert.equal(st.events[0].kind, 'raised');
  assert.equal(readJson(files(data).hours).by[A1].length, 168);
  // the explorer down: data kept, marked old after 30 min, nothing judged
  const s2 = await runPass(data, createContext(data, { explorer: fakeExplorer(net, { failAt: 1 }), log: quiet }), now + 40 * MIN);
  assert.equal(s2.syncError, 'HTTP 503');
  const st2 = statusOf(data, { now: now + 40 * MIN });
  assert.equal(st2.stale, true); assert.equal(st2.mine[0].level, 'unknown');
  assert.equal(st2.network.validators, 4);
});

test('holders scan: on request only, finds silent license holders, resumes after an error, can be stopped', async () => {
  const data = mkdtempSync(join(tmpdir(), 'vr-hold-'));
  const holders = [A1, A2, A3, A4, ...Array.from({ length: 50 }, (_, i) => 'trac1fake' + i)];
  const info = { [A3]: yes, [A4]: { ...yes, license: '246' } };
  const ctxInfo = {};
  const ex = fakeExplorer({ list: [] }, { info, holders });
  assert.equal((await runHolders(data, { explorer: ex, info: ctxInfo, saveInfo: quiet })).status, 'idle');
  assert.equal(ex.calls.length, 0);
  requestHolders(data, 'start');
  let failing = true;
  const flaky = { ...ex, info: async a => { if (a === 'trac1fake10' && failing) { failing = false; throw new Error('HTTP 502'); } return ex.info(a); } };
  let j = await runHolders(data, { explorer: flaky, info: ctxInfo, saveInfo: quiet });
  assert.equal(j.status, 'failed');
  requestHolders(data, 'start');
  const before = ex.calls.filter(c => c[0] === 'holders').length;
  j = await runHolders(data, { explorer: flaky, info: ctxInfo, saveInfo: quiet });
  assert.equal(j.status, 'done');
  assert.equal(ex.calls.filter(c => c[0] === 'holders').length, before, 'the list was not read again');
  assert.deepEqual(j.result.licensed.sort(), [A3, A4].sort());
  assert.equal(ctxInfo[A4].license, '246');
  requestHolders(data, 'start'); requestHolders(data, 'cancel');
  assert.equal(loadJob(data).status, 'cancelled');
});

test('page server: loopback host only, writes need the header and JSON', async () => {
  const data = mkdtempSync(join(tmpdir(), 'vr-srv-'));
  const h = handler(data, { port: 7490 });
  const call = (method, url, headers = {}, body = '') => new Promise(resolve => {
    const req = { method, url, headers: { host: '127.0.0.1:7490', ...headers }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(body); } };
    const res = { status: 0, headers: {}, writeHead(s, hd) { this.status = s; this.headers = hd; }, end(b) { this.body = String(b ?? ''); resolve(this); } };
    h(req, res);
  });
  assert.equal((await call('GET', '/', { host: 'evil.example:7490' })).status, 421);
  const page = await call('GET', '/');
  assert.equal(page.status, 200); assert.match(page.headers['content-security-policy'], /script-src 'self'/);
  assert.equal((await call('GET', '/api/state')).status, 200);
  assert.equal((await call('GET', '/../src/server.mjs')).status, 404);
  const w = JSON.stringify({ address: A1, label: 'node-a' });
  assert.equal((await call('POST', '/api/watch', { 'content-type': 'application/json' }, w)).status, 403);
  assert.equal((await call('POST', '/api/watch', { 'content-type': 'text/plain', 'x-validator-rank': '1' }, w)).status, 403);
  assert.equal((await call('POST', '/api/watch', { 'content-type': 'application/json', 'x-validator-rank': '1' }, w)).status, 200);
  assert.equal((await call('POST', '/api/settings', { 'content-type': 'application/json', 'x-validator-rank': '1' }, '{"intervalMinutes":2}')).status, 400);
  assert.equal((await call('POST', '/api/holders', { 'content-type': 'application/json', 'x-validator-rank': '1' }, '{"action":"start"}')).status, 200);
  assert.equal(loadJob(data).status, 'requested');
  const hours = await call('GET', '/api/hours?address=' + A1);
  assert.equal(JSON.parse(hours.body).counts, null);
});
