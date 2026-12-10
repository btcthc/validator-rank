// "My validator is silent longer than usual". Validators are picked in turn at random, so each one is judged by its
// own pace over the window: warn after max(4 × its median gap, 1.25 × its 90th-percentile gap, 30 min), bad after 2 × that.
// With fewer than 6 validations the network's pace is used instead: the median validator's average gap × 4 (at least 2 h).
// Nothing is judged while the data itself is old (the explorer did not answer) or the whole network is quiet.
import { median, quantile } from './rank.mjs';
import { DAY, HOUR } from './records.mjs';

export const MAX_EVENTS = 100;
const MIN = 60_000;

export function limitsOf(times, { medianN = null, days = 7 } = {}) {
  if (times.length >= 6) {
    const gaps = [];
    for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
    const med = median(gaps), p90 = quantile(gaps, 0.9);
    const warn = Math.max(4 * med, 1.25 * p90, 30 * MIN);
    return { basis: 'own', usualGapMin: Math.round(med / MIN), longGapMin: Math.round(p90 / MIN), warnMin: Math.round(warn / MIN), badMin: Math.round(2 * warn / MIN) };
  }
  const netGap = medianN ? (days * DAY) / medianN : 2 * HOUR;
  const warn = Math.max(4 * netGap, 2 * HOUR);
  return { basis: 'network', usualGapMin: Math.round(netGap / MIN), longGapMin: null, warnMin: Math.round(warn / MIN), badMin: Math.round(2 * warn / MIN) };
}

/**
 * row: the validator's table row; times: its validation times (ascending); R: the ranking; dataAt: when the records were
 * last read; ownAt: the newest record of its own (any kind). Returns { level: ok|warn|bad|info|unknown, key, params, limits }.
 */
export function judge(row, times, R, { now = Date.now(), dataAt = null, ownAt = null } = {}) {
  const limits = limitsOf(times, { medianN: R.medianN, days: R.days });
  if (!dataAt || now - dataAt > 30 * MIN) return { level: 'unknown', key: 'staleData', params: { minutes: dataAt ? Math.round((now - dataAt) / MIN) : null }, limits };
  if (R.newestAt && now - R.newestAt > 30 * MIN) return { level: 'unknown', key: 'networkQuiet', params: { minutes: Math.round((now - R.newestAt) / MIN) }, limits };
  if (row.validator === false && !row.dN) return { level: 'info', key: 'notValidator', params: {}, limits };
  const silentMin = row.last ? Math.round((now - row.last) / MIN) : null;
  // Never validated: count from its own newest record (e.g. when it became a validator) if that is inside the data.
  const coverMin = Math.min(R.days * 24 * 60, Math.round((R.coverHours ?? 0) * 60));
  const since = silentMin ?? (ownAt && now - ownAt < coverMin * MIN ? Math.round((now - ownAt) / MIN) : coverMin);
  const params = { minutes: since, warn: limits.warnMin, bad: limits.badMin, usual: limits.usualGapMin, never: silentMin === null };
  if (since >= limits.badMin) return { level: 'bad', key: silentMin === null ? 'never' : 'silent', params, limits };
  if (since >= limits.warnMin) return { level: 'warn', key: silentMin === null ? 'never' : 'silent', params, limits };
  return { level: silentMin === null ? 'info' : 'ok', key: silentMin === null ? 'noneYet' : 'ok', params, limits };
}

/**
 * Compare with the open conditions: an event when a condition goes to warn/bad, gets worse, or comes back.
 * Each result is { id (default: address), address, label, level, key, params, backKey? }; other levels (info, unknown)
 * leave an open condition as it is.
 */
export function diffAlerts(prev, results, now = Date.now()) {
  const open = { ...(prev?.open ?? {}) };
  const events = [];
  for (const r of results) {
    const id = r.id ?? r.address;
    const was = open[id] ?? null;
    const bad = r.level === 'warn' || r.level === 'bad';
    if (bad && was !== r.level && !(was === 'bad' && r.level === 'warn')) {
      events.push({ at: now, kind: 'raised', level: r.level, address: r.address, label: r.label, key: r.key, params: r.params });
      open[id] = r.level;
    } else if (!bad && was && r.level === 'ok') {
      events.push({ at: now, kind: 'cleared', level: 'ok', address: r.address, label: r.label, key: r.backKey ?? 'back', params: r.params });
      delete open[id];
    } else if (bad && was === 'bad' && r.level === 'warn') open[id] = 'bad';
  }
  for (const a of Object.keys(open)) if (!results.some(r => (r.id ?? r.address) === a)) delete open[a];
  return { open, events: [...events.reverse(), ...(prev?.events ?? [])].slice(0, MAX_EVENTS) };
}
