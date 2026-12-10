// What makes the table personal: place a day ago and a week ago, days without downtime, badges.
// Pure functions of the cached records and the daily history; no network.
//
// Day = a UTC day. A day without downtime: every 4-hour block of the day (00–04, 04–08, … 20–24 UTC) has at least one
// validation of the validator. The median validator validates about twice an hour, so an empty 4-hour block is a sign
// of downtime, not of bad luck.
// Badges (simple rules, all from the public records):
//   top10w   — "Top 10 of the week": place over 7 days is 10 or better (only once the data covers the whole week);
//   clean7   — "7 days without downtime": the streak of days without downtime is 7 or more;
//   climb20  — "Up 20 places": the place over 24 h is at least 20 better than the day's place a week ago
//              (or on the earliest day the app has, if it has less than a week);
//   newcomer — "Newcomer of the week": its first validation in all the app's data is in the last 7 days and at least
//              a day after the data starts.
import { DAY, HOUR } from './records.mjs';

export const BLOCK = 4 * HOUR;
export const BADGES = ['top10w', 'clean7', 'climb20', 'newcomer'];
export const HISTORY_DAYS = 35;
const FULL = (1 << (DAY / BLOCK)) - 1; // 6 blocks → 0b111111

export const dayKey = ms => new Date(ms).toISOString().slice(0, 10);
const dayStart = ms => Math.floor(ms / DAY) * DAY;

/** Place = 1 + the number of validators with strictly more; a validator without any gets 1 + the number with some. */
export function placesOf(counts) {
  const sorted = [...counts.values()].sort((a, b) => b - a);
  const placeOf = n => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] > n) lo = m + 1; else hi = m; } return lo + 1; };
  return { placeOf, size: sorted.length };
}

function countsIn(records, from, to) {
  const c = new Map();
  for (const [at, va] of records.values()) if (va && at >= from && at < to) c.set(va, (c.get(va) ?? 0) + 1);
  return c;
}

/**
 * Every complete UTC day that the records cover fully: { 'YYYY-MM-DD': { address: [place, validations, clean 0|1] } },
 * plus today's blocks so far: { todayMask: { address: bitmask }, blocksDone }.
 */
export function dailyStats(records, { now = Date.now(), oldest }) {
  const today = dayStart(now);
  const first = Number.isFinite(oldest) ? Math.ceil(oldest / DAY) * DAY : today;
  const per = new Map(), todayMask = {};
  for (const [at, va] of records.values()) {
    if (!va || at < first || at > now) continue;
    const d = dayStart(at), bit = 1 << Math.floor((at - d) / BLOCK);
    if (d === today) { todayMask[va] = (todayMask[va] ?? 0) | bit; continue; }
    let m = per.get(d); if (!m) per.set(d, m = new Map());
    const x = m.get(va) ?? [0, 0]; x[0]++; x[1] |= bit; m.set(va, x);
  }
  const days = {};
  for (let d = first; d < today; d += DAY) {
    const m = per.get(d) ?? new Map();
    const { placeOf } = placesOf(new Map([...m].map(([a, x]) => [a, x[0]])));
    days[dayKey(d)] = Object.fromEntries([...m].map(([a, [n, mask]]) => [a, [placeOf(n), n, mask === FULL ? 1 : 0]]));
  }
  return { days, todayMask, blocksDone: Math.floor((now - today) / BLOCK) };
}

/** Keep the history file: new days replace old copies of the same day, at most HISTORY_DAYS days. */
export function mergeHistory(history, days, now = Date.now()) {
  const all = { ...(history?.days ?? {}), ...days };
  const keep = Object.keys(all).sort().filter(k => Date.parse(k) >= dayStart(now) - HISTORY_DAYS * DAY);
  return { v: 1, days: Object.fromEntries(keep.map(k => [k, all[k]])) };
}

/** Consecutive days without downtime up to now (today counts against the streak only if a finished block was empty). */
export function streakOf(address, history, { todayMask = {}, blocksDone = 0, now = Date.now() } = {}) {
  const done = (1 << blocksDone) - 1;
  if (((todayMask[address] ?? 0) & done) !== done) return 0;
  let n = 0;
  for (let d = dayStart(now) - DAY; ; d -= DAY) {
    const day = history.days?.[dayKey(d)];
    if (!day || !day[address]?.[2]) break;
    n++;
  }
  return n;
}

/**
 * Adds to each row: prevPlace1 (place over 24 h one day ago), prevPlaceN (place over 7 days one day ago), weekPlace
 * (the day's place a week ago or on the earliest day known), climb, streak, firstAt, badges. Returns the network extras:
 * top10At (validations of the 10th place over 24 h), historyDays.
 */
export function enrich(rows, { records, history, oldest, now = Date.now(), covered = false, days = 7, today = {} }) {
  const prev1 = Number.isFinite(oldest) && oldest <= now - 2 * DAY + 30 * 60_000 ? placesOf(countsIn(records, now - 2 * DAY, now - DAY)) : null;
  const prevN = Number.isFinite(oldest) && oldest <= now - (days + 1) * DAY + 30 * 60_000 ? placesOf(countsIn(records, now - (days + 1) * DAY, now - DAY)) : null;
  const c1 = prev1 && countsIn(records, now - 2 * DAY, now - DAY);
  const cN = prevN && countsIn(records, now - (days + 1) * DAY, now - DAY);
  const keys = Object.keys(history.days ?? {}).sort();
  const weekKey = keys.find(k => Date.parse(k) >= dayStart(now) - days * DAY && Date.parse(k) <= dayStart(now) - DAY) ?? null;
  const week = weekKey ? history.days[weekKey] : null;
  const weekSize = week ? Object.keys(week).length : 0;
  const knownFrom = Math.min(Number.isFinite(oldest) ? oldest : Infinity, keys.length ? Date.parse(keys[0]) : Infinity);
  const firstSeen = {};
  for (const [at, va] of records.values()) if (va && (!(va in firstSeen) || at < firstSeen[va])) firstSeen[va] = at;
  for (const k of keys) { const d = Date.parse(k); if (d >= (Number.isFinite(oldest) ? oldest : Infinity)) break; for (const a of Object.keys(history.days[k])) if (!(a in firstSeen) || d < firstSeen[a]) firstSeen[a] = d; }

  for (const r of rows) {
    r.prevPlace1 = prev1 ? prev1.placeOf(c1.get(r.address) ?? 0) : null;
    r.prevPlaceN = prevN ? prevN.placeOf(cN.get(r.address) ?? 0) : null;
    r.weekPlace = week ? week[r.address]?.[0] ?? weekSize + 1 : null;
    r.weekDay = weekKey;
    r.climb = r.weekPlace !== null && r.d1 > 0 ? r.weekPlace - r.place1 : null;
    r.streak = streakOf(r.address, history, { ...today, now });
    r.firstAt = firstSeen[r.address] ?? null;
    const b = [];
    if (covered && r.dN > 0 && r.placeN <= 10) b.push('top10w');
    if (r.streak >= 7) b.push('clean7');
    if (r.climb !== null && r.climb >= 20) b.push('climb20');
    if (r.firstAt && Number.isFinite(knownFrom) && r.firstAt >= now - days * DAY && r.firstAt >= knownFrom + DAY) b.push('newcomer');
    r.badges = b;
  }
  const by1 = rows.map(r => r.d1).sort((a, b) => b - a);
  return { top10At: by1.length >= 10 ? by1[9] : by1.at(-1) ?? null, historyDays: keys.length, weekDay: weekKey };
}

/** "Place dropped sharply": the place over 24 h is worse than a day ago by at least max(20, 15 % of the validators). */
export function dropLimit(validators) { return Math.max(20, Math.round(0.15 * (validators || 0))); }

export function judgeDrop(row, validators) {
  if (!row || row.prevPlace1 === null || row.prevPlace1 === undefined) return { level: 'unknown', key: 'dropUnknown', params: {} };
  const fell = row.place1 - row.prevPlace1, limit = dropLimit(validators);
  const params = { from: row.prevPlace1, to: row.place1, places: fell, limit };
  if (fell >= limit) return { level: 'warn', key: 'drop', params };
  if (fell >= limit / 2) return { level: 'info', key: 'dropHold', params }; // an open alert stays until it recovers by half
  return { level: 'ok', key: 'dropBack', params };
}
