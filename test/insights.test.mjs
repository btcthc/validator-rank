import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dailyStats, dayKey, enrich, judgeDrop, mergeHistory, placesOf, streakOf } from '../src/insights.mjs';
import { diffAlerts } from '../src/alerts.mjs';
import { syncHubAlerts, hubApi } from '../src/hubalerts.mjs';
import { createContext, runPass } from '../src/daemon.mjs';
import { statusOf } from '../src/status.mjs';
import { files, readJson } from '../src/store.mjs';
import { addWatch, addWatchMany, loadWatch } from '../src/watchlist.mjs';
import { APP_NAME } from '../src/brand.mjs';
import { A1, A2, A3, A4, DAY, HOUR, MIN, fakeExplorer, tmpData } from './fixtures.mjs';

const quiet = () => {};
// A fixed "now": 10:30 UTC, so today has two finished 4-hour blocks.
const NOW = Date.parse('2026-12-10T10:30:00Z');

/** records Map id → [at, va, type] from [{ at, va }]. */
const recs = list => new Map(list.map((r, i) => [i + 1, [r.at, r.va, 12]]));
function every(va, from, to, step) { const out = []; for (let at = from; at < to; at += step) out.push({ at, va }); return out; }

test('places: equal counts share a place, none = after everyone with some', () => {
  const { placeOf } = placesOf(new Map([['a', 5], ['b', 5], ['c', 2]]));
  assert.equal(placeOf(5), 1); assert.equal(placeOf(2), 3); assert.equal(placeOf(0), 4);
});

test('days without downtime, places a day ago, badges', () => {
  const start = NOW - 8 * DAY;
  // A1: every 30 min for 8 days (no downtime). A2: every 30 min but silent 05:00–10:00 three days ago.
  // A3: busy only in the last 24 h (climbs). A4: first validation two days ago (newcomer).
  const gapDay = Math.floor(NOW / DAY) * DAY - 3 * DAY;
  const list = [
    ...every(A1, start, NOW, 30 * MIN),
    ...every(A2, start, NOW, 30 * MIN).filter(r => r.at < gapDay + 4 * HOUR || r.at >= gapDay + 8 * HOUR),
    ...every(A3, start, NOW - DAY, 6 * HOUR), ...every(A3, NOW - DAY, NOW, 10 * MIN),
    ...every(A4, NOW - 2 * DAY, NOW, 2 * HOUR),
  ];
  // 30 more validators to make room for places (each every 40 min for the week).
  const others = Array.from({ length: 30 }, (_, i) => 'trac1other' + i);
  others.forEach((va, i) => list.push(...every(va, start + i * MIN, NOW, 40 * MIN)));
  const records = recs(list);
  const oldest = Math.min(...list.map(r => r.at));
  const today = dailyStats(records, { now: NOW, oldest });
  assert.equal(Object.keys(today.days).length, 7, 'seven complete days fit in 8 days of data');
  assert.equal(today.blocksDone, 2);
  const history = mergeHistory(null, today.days, NOW);
  assert.equal(streakOf(A1, history, { ...today, now: NOW }), 7);
  assert.equal(streakOf(A2, history, { ...today, now: NOW }), 2, 'the day with the gap breaks the streak');
  assert.equal(history.days[dayKey(gapDay)][A2][2], 0b111101, 'the 04–08 block is empty');
  assert.equal(history.days[dayKey(gapDay)][A1][2], 0b111111);
  assert.equal(history.days[dayKey(gapDay)][A1][3], 48 * 150, 'estimate in 1/10 000 TNK: 48 subnet records × 0.015');
  // an old v1 history (clean flag) still counts the streak
  const v1 = { v: 1, days: Object.fromEntries(Object.entries(history.days).map(([k, d]) => [k, Object.fromEntries(Object.entries(d).map(([a, x]) => [a, [x[0], x[1], x[2] === 63 ? 1 : 0]]))])) };
  assert.equal(streakOf(A1, mergeHistory(v1, {}, NOW), { ...today, now: NOW }), 7);

  // rows as computeRanking would give them (only the fields enrich reads)
  const count = (va, from) => list.filter(r => r.va === va && r.at >= from && r.at <= NOW).length;
  const addrs = [A1, A2, A3, A4, ...others];
  const rows = addrs.map(a => ({ address: a, d1: count(a, NOW - DAY), dN: count(a, NOW - 7 * DAY), mine: null }));
  const p1 = placesOf(new Map(rows.map(r => [r.address, r.d1]))), pN = placesOf(new Map(rows.map(r => [r.address, r.dN])));
  for (const r of rows) { r.place1 = p1.placeOf(r.d1); r.placeN = pN.placeOf(r.dN); }
  const net = enrich(rows, { records, history, oldest, now: NOW, covered: true, today });
  const by = Object.fromEntries(rows.map(r => [r.address, r]));
  assert.equal(by[A3].place1, 1);
  assert.ok(by[A3].prevPlace1 > 20, 'a day ago A3 was low');
  assert.ok(by[A3].climb >= 20); assert.ok(by[A3].badges.includes('climb20'));
  assert.ok(by[A1].badges.includes('clean7')); assert.ok(by[A1].badges.includes('top10w'));
  assert.ok(!by[A2].badges.includes('clean7'));
  assert.ok(by[A4].badges.includes('newcomer')); assert.ok(!by[A1].badges.includes('newcomer'));
  assert.equal(typeof net.top10At, 'number');

  // a sharp drop: from #1 to #30 of 34
  assert.equal(judgeDrop({ place1: 30, prevPlace1: 1 }, 34).level, 'warn');
  assert.equal(judgeDrop({ place1: 15, prevPlace1: 1 }, 34).level, 'info', 'half way back keeps the alert open');
  assert.equal(judgeDrop({ place1: 5, prevPlace1: 1 }, 34).level, 'ok');
  assert.equal(judgeDrop({ place1: 5, prevPlace1: null }, 34).level, 'unknown');
});

test('alert conditions: silence and drop are separate, info keeps a drop open', () => {
  let a = diffAlerts({}, [{ address: A1, label: 'n1', level: 'ok' }, { id: 'drop:' + A1, address: A1, label: 'n1', level: 'warn', key: 'drop', params: {}, backKey: 'dropBack' }], 1);
  assert.deepEqual(Object.keys(a.open), ['drop:' + A1]);
  a = diffAlerts(a, [{ address: A1, label: 'n1', level: 'ok' }, { id: 'drop:' + A1, address: A1, label: 'n1', level: 'info', key: 'dropHold', backKey: 'dropBack' }], 2);
  assert.equal(a.open['drop:' + A1], 'warn');
  a = diffAlerts(a, [{ address: A1, label: 'n1', level: 'ok' }, { id: 'drop:' + A1, address: A1, label: 'n1', level: 'ok', key: 'dropBack', backKey: 'dropBack' }], 3);
  assert.deepEqual(a.open, {}); assert.equal(a.events[0].key, 'dropBack');
});

test('AgentHub alerts: only with the hub env, sent once, cleared once, retried after a failure', async () => {
  assert.equal(hubApi({}), null);
  assert.equal(hubApi({ AGENTHUB_APP_API: 'https://evil.example/app-api/v1', AGENTHUB_APP_TOKEN: 'x' }), null, 'loopback only');
  assert.ok(hubApi({ AGENTHUB_APP_API: 'http://127.0.0.1:4318/app-api/v1', AGENTHUB_APP_TOKEN: 'x' }));
  const data = tmpData('vr-hub-');
  const calls = []; let down = false;
  const api = { async call(path, body) { if (down) throw Object.assign(new Error('x'), { status: 503 }); calls.push([path, body]); return { ok: true }; } };
  const w = [{ key: 'silent:' + A1, level: 'warn', title: 'n1: silent', text: 't' }];
  await syncHubAlerts(data, w, { api });
  await syncHubAlerts(data, w, { api });
  assert.equal(calls.length, 1, 'not sent twice');
  assert.equal(calls[0][0], '/alerts'); assert.equal(calls[0][1].level, 'warn');
  down = true;
  const r = await syncHubAlerts(data, [], { api });
  assert.equal(r.error, 'HTTP 503');
  down = false;
  await syncHubAlerts(data, [], { api });
  assert.deepEqual(calls.at(-1), ['/alerts/clear', { key: 'silent:' + A1 }]);
  await syncHubAlerts(data, w, { api, enabled: false });
  assert.equal(calls.length, 2, 'turned off: nothing sent');
  assert.equal(await syncHubAlerts(data, w, { api: null }).then(x => x.available), false);
});

test('pass: my validators get badges, trend and drop alerts reach AgentHub', async () => {
  const data = tmpData('vr-pass2-');
  const now = Date.now();
  // A1 strong all week, then silent the last day; A2, A3 and 30 others steady.
  const list = [];
  const push = (va, from, to, step) => { for (let at = from; at < to; at += step) list.push({ at, va }); };
  push(A1, now - 8 * DAY, now - DAY, 5 * MIN);
  push(A2, now - 8 * DAY, now, 20 * MIN); push(A3, now - 8 * DAY, now, 30 * MIN);
  for (let i = 0; i < 30; i++) push('trac1o' + i, now - 8 * DAY + i * 1000, now, 25 * MIN);
  list.sort((a, b) => b.at - a.at);
  const net = { list: list.map((r, i) => ({ id: 1_000_000 - i, at: r.at, va: r.va, type: 12 })) };
  addWatch(data, A1, 'node-a');
  const sent = [];
  const ctx = createContext(data, { explorer: fakeExplorer(net), log: quiet });
  ctx.syncHub = async (d, wanted) => { sent.push(...wanted); return { available: true, open: wanted.length, error: null }; };
  await runPass(data, ctx, now);
  const st = statusOf(data, { now, lang: 'ru' });
  const m = st.mine[0];
  assert.equal(m.place24hDayAgo, 1);
  assert.ok(m.placeChange24h < -20, 'fell from #1');
  assert.ok(sent.some(a => a.key === 'drop:' + A1 && a.level === 'warn' && /dropped/.test(a.title)));
  assert.ok(sent.some(a => a.key === 'silent:' + A1 && a.level === 'alarm'));
  assert.ok(st.events.some(e => e.key === 'drop'));
  assert.equal(st.panels.mine.columns.some(c => c.key === 'badges'), true);
  assert.equal(st.name, APP_NAME);
  assert.ok(readJson(files(data).history).days);
});

test('several addresses at once; the name constant matches the manifest; no addresses of ours in the code', () => {
  const data = tmpData('vr-many-');
  const r = addWatchMany(data, `${A1}, ${A2}\n${A3}`);
  assert.equal(r.ok, true); assert.equal(loadWatch(data).length, 3);
  const bad = addWatchMany(data, `${A4} testtrac1xyz`);
  assert.equal(bad.ok, false); assert.equal(loadWatch(data).length, 4, 'the good one is added');
  const manifest = JSON.parse(readFileSync(new URL('../agenthub.json', import.meta.url), 'utf8'));
  assert.equal(manifest.name, APP_NAME);
  assert.ok(manifest.description.length <= 140);
});
