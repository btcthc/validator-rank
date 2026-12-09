import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAddress } from '../src/address.mjs';
import { computeRanking, trac } from '../src/rank.mjs';
import { decode, encode, syncRecords } from '../src/records.mjs';
import { judge, diffAlerts, limitsOf } from '../src/alerts.mjs';
import { dur, judgeText, TEXT } from '../src/i18n.mjs';
import { A1, A2, A3, A4, DAY, HOUR, MIN, makeNetwork, fakeExplorer } from './fixtures.mjs';

test('addresses: mainnet bech32m with checksum; testnet and typos refused', () => {
  for (const a of [A1, A2, A3, A4]) assert.equal(checkAddress(a).address, a);
  assert.equal(checkAddress(A1.toUpperCase()).address, A1);
  assert.match(checkAddress(A1.slice(0, -1) + 'q').error, /checksum/);
  assert.match(checkAddress('testtrac1abcdefgh').error, /testnet/);
  assert.match(checkAddress('').error, /trac1/);
});

test('TRAC amounts from 18-decimal strings and floats', () => {
  assert.equal(trac('36552500000000000000'), 36.5525);
  assert.equal(trac('2.06e+24'), 2060000);
  assert.equal(trac(null), null);
});

test('records: first fill spread over passes, then only new pages; no gaps, no doubles', async () => {
  const now = Date.now();
  const net = { list: makeNetwork({ now, count: 8 * 24 * 30, every: 2 * MIN }) };  // 8 days, one record per 2 min
  const ex = fakeExplorer(net);
  const cache = decode(null);
  let r = await syncRecords(cache, { explorer: ex, now, maxTail: 100 });
  assert.equal(r.covered, false);
  assert.equal(cache.map.size, 2000);
  for (let i = 0; i < 10 && !cache.covered; i++) r = await syncRecords(cache, { explorer: ex, now, maxTail: 100 });
  assert.equal(cache.covered, true);
  const ids = [...cache.map.keys()].sort((a, b) => a - b);
  for (let i = 1; i < ids.length; i++) assert.equal(ids[i] - ids[i - 1], 1, 'contiguous');
  assert.ok(Math.min(...[...cache.map.values()].map(v => v[0])) <= now - 7 * DAY);
  // 30 new records arrive: two pages read.
  const later = now + 60 * MIN;
  const fresh = Array.from({ length: 30 }, (_, i) => ({ id: net.list[0].id + 30 - i, at: later - i * MIN, va: A4, type: 12 }));
  net.list.unshift(...fresh);
  ex.calls.length = 0;
  r = await syncRecords(cache, { explorer: ex, now: later });
  assert.equal(r.headPages, 2); assert.equal(r.tailPages, 0);
  assert.equal(cache.map.get(fresh[0].id)[1], A4);
  // compact disk form round-trips
  const back = decode(JSON.parse(JSON.stringify(encode(cache))));
  assert.equal(back.map.size, cache.map.size);
  assert.deepEqual(back.map.get(fresh[0].id), [Math.round(fresh[0].at / 1000) * 1000, A4, 12]);
});

test('records: the head failing leaves the cache as it was', async () => {
  const now = Date.now();
  const net = { list: makeNetwork({ now, count: 100 }) };
  const cache = decode(null);
  await syncRecords(cache, { explorer: fakeExplorer(net), now });
  const size = cache.map.size;
  await assert.rejects(syncRecords(cache, { explorer: fakeExplorer(net, { failAt: 1 }), now }));
  assert.equal(cache.map.size, size);
});

test('ranking: places with ties, shares, hourly bars, silent license holders', () => {
  const now = Date.UTC(2026, 11, 9, 12, 30);
  const map = new Map();
  let id = 1;
  const add = (va, at) => map.set(id++, [at, va, 12]);
  for (let i = 0; i < 10; i++) add(A1, now - i * HOUR);        // A1: 10 in 24 h
  for (let i = 0; i < 10; i++) add(A2, now - i * HOUR - 1000); // A2: 10 in 24 h (tie)
  for (let i = 0; i < 5; i++) add(A3, now - 2 * DAY - i * HOUR); // A3: 0 in 24 h, 5 in 7 d
  add('', now - 1000);                                           // a record nobody validated
  const info = { [A4]: { validator: true, license: '246', balance: '670000000000000000', at: now } };
  const R = computeRanking({ records: map, info, mine: { [A1]: 'x', [A4]: 'node-d' }, now });
  const row = a => R.rows.find(r => r.address === a);
  assert.equal(row(A1).place1, 1); assert.equal(row(A2).place1, 1); assert.equal(row(A3).place1, 3);
  assert.equal(row(A3).placeN, 3); assert.equal(row(A4).place1, 3); assert.equal(row(A4).placeN, 4);
  assert.equal(row(A4).silent, true); assert.equal(row(A4).balance, 0.67); assert.equal(row(A4).mine, 'node-d');
  assert.equal(R.validations1, 20); assert.equal(row(A1).share1, 0.5);
  assert.equal(R.hours.by[A1].length, 168); assert.equal(R.hours.by[A1].at(-1), 1); assert.equal(R.hours.by[A1].reduce((a, b) => a + b), 10);
  assert.equal(R.validators, 4); assert.equal(R.active1, 2); assert.equal(R.silent, 1);
  assert.deepEqual(R.licenses, { seen: 1, max: 246 });
});

test('alerts: by its own pace, by the network pace, not while data is old', () => {
  const now = Date.now();
  const times = Array.from({ length: 30 }, (_, i) => now - 3 * HOUR - (29 - i) * 20 * MIN); // every 20 min, then silent 3 h
  const L = limitsOf(times);
  assert.equal(L.basis, 'own'); assert.equal(L.usualGapMin, 20); assert.equal(L.warnMin, 80); assert.equal(L.badMin, 160);
  const R = { medianN: 168, days: 7, coverHours: 168, newestAt: now - MIN };
  const row = { validator: true, dN: 30, last: times.at(-1) };
  assert.equal(judge(row, times, R, { now, dataAt: now }).level, 'bad');
  assert.equal(judge(row, times, R, { now: times.at(-1) + 90 * MIN, dataAt: times.at(-1) + 90 * MIN }).level, 'warn');
  assert.equal(judge(row, times, R, { now: times.at(-1) + 30 * MIN, dataAt: times.at(-1) + 30 * MIN }).level, 'ok');
  assert.equal(judge(row, times, R, { now, dataAt: now - HOUR }).level, 'unknown');
  assert.equal(judge(row, times, { ...R, newestAt: now - HOUR }, { now, dataAt: now }).key, 'networkQuiet');
  // never validated, became a validator 5 h ago (its own record): network pace 1 h → warn after 4 h
  const j = judge({ validator: true, dN: 0, last: null }, [], R, { now, dataAt: now, ownAt: now - 5 * HOUR });
  assert.deepEqual([j.level, j.key, j.params.minutes, j.limits.basis], ['warn', 'never', 300, 'network']);
  assert.equal(judge({ validator: false, dN: 0, last: null }, [], R, { now, dataAt: now }).key, 'notValidator');
  assert.match(judgeText('ru', j), /5 ч/);
});

test('alert events: raised once, escalated, cleared', () => {
  const a = { address: A1, label: 'node-a' };
  let s = diffAlerts({}, [{ ...a, level: 'warn', key: 'silent', params: {} }], 1);
  s = diffAlerts(s, [{ ...a, level: 'warn', key: 'silent', params: {} }], 2);
  assert.equal(s.events.length, 1);
  s = diffAlerts(s, [{ ...a, level: 'bad', key: 'silent', params: {} }], 3);
  s = diffAlerts(s, [{ ...a, level: 'warn', key: 'silent', params: {} }], 4);
  assert.equal(s.events.length, 2);
  s = diffAlerts(s, [{ ...a, level: 'ok', key: 'ok', params: {} }], 5);
  assert.deepEqual(s.events.map(e => e.kind), ['cleared', 'raised', 'raised']);
  assert.deepEqual(s.open, {});
});

test('words: every key in all three languages; durations', () => {
  for (const l of ['ru', 'zh']) assert.deepEqual(Object.keys(TEXT[l]).sort(), Object.keys(TEXT.en).sort(), l);
  assert.equal(dur('en', 45), '45 min'); assert.equal(dur('ru', 150), '2,5 ч'); assert.equal(dur('zh', 3 * 1440), '3 天');
});
