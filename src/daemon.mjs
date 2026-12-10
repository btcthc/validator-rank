// The collector: every 5–10 min (setting) it tops up the records, refreshes validator-info a little, ranks every
// validator and judges mine. One request queue for everything (one keep-alive connection, at most one request a second).
// Memory: the records are read from disk for a pass and let go after it.
import { computeRanking } from './rank.mjs';
import { judge, diffAlerts } from './alerts.mjs';
import { createExplorer, reason } from './explorer.mjs';
import { decode, encode, syncRecords, coverHours, DAY, WINDOW_DAYS } from './records.mjs';
import { ensureData, files, mtime, readJson, writeJson } from './store.mjs';
import { loadJob, runHolders, RETRY_MS } from './holders.mjs';
import { loadSettings, loadWatch } from './watchlist.mjs';
import { dailyStats, enrich, judgeDrop, mergeHistory } from './insights.mjs';
import { syncHubAlerts } from './hubalerts.mjs';
import { currentLang, judgeText, t } from './i18n.mjs';
import { HOUR } from './records.mjs';
import { existsSync, renameSync } from 'node:fs';

const INFO_TTL = DAY, MINE_INFO_TTL = 30 * 60_000, INFO_PER_PASS = 60;
const LAST_TTL = 6 * 3600_000, LAST_PER_PASS = 10;

export function createContext(data, { explorer, log = (...a) => console.log(new Date().toISOString(), ...a) } = {}) {
  const f = files(data);
  const info = readJson(f.info, {}) ?? {};
  return { data, log, explorer: explorer ?? createExplorer({ log }), info, saveInfo: () => writeJson(f.info, info), lastSeen: readJson(f.last, {}) ?? {} };
}

export async function runPass(data, ctx = createContext(data), now = Date.now()) {
  ensureData(data);
  const f = files(data);
  const { explorer, info, log } = ctx;
  const watch = loadWatch(data);
  const mine = Object.fromEntries(watch.map(e => [e.address, e.label]));
  const prev = readJson(f.state, {}) ?? {};

  // Records: an optional one-time seed (prototype format), then the top-up.
  const cache = decode(readJson(f.records, null));
  if (existsSync(f.import)) {
    const seed = decode(readJson(f.import, null));
    for (const [id, v] of seed.map) if (!cache.map.has(id)) cache.map.set(id, v);
    renameSync(f.import, f.import + '.done');
    log(`records: ${seed.map.size} seeded from ${f.import}`);
  }
  let syncError = null, sync = null;
  try { sync = await syncRecords(cache, { explorer, now, log }); }
  catch (e) { syncError = reason(e); log(`records: the explorer did not answer (${syncError})`); }
  if (sync || cache.map.size) writeJson(f.records, encode(cache));
  const dataAt = sync ? now : prev.dataAt ?? null;

  // Who is in the table: validated in the window, mine, holders found with a license.
  const from = now - WINDOW_DAYS * DAY;
  const vas = new Set();
  for (const [at, va] of cache.map.values()) if (va && at >= from) vas.add(va);
  const known = new Set([...vas, ...watch.map(e => e.address), ...Object.keys(info).filter(a => info[a]?.license || info[a]?.validator)]);

  // validator-info: mine every 30 min, the rest once a day, at most INFO_PER_PASS a pass (new ones first).
  if (!syncError) {
    const due = [...known].filter(a => !info[a] || now - info[a].at >= (mine[a] ? MINE_INFO_TTL : INFO_TTL))
      .sort((a, b) => (mine[b] ? 1 : 0) - (mine[a] ? 1 : 0) || (info[a]?.at ?? 0) - (info[b]?.at ?? 0)).slice(0, INFO_PER_PASS);
    try { for (const a of due) info[a] = { at: Date.now(), ...(await explorer.info(a)) }; }
    catch (e) { log(`validator-info: paused (${reason(e)})`); }
    if (due.length) ctx.saveInfo();
    // Last validation of mine and of license holders that did not validate in the window (their own records).
    const silent = [...known].filter(a => !vas.has(a) && (mine[a] || info[a]?.validator || info[a]?.license)
      && now - (ctx.lastSeen[a]?.at ?? 0) >= LAST_TTL).sort((a, b) => (mine[b] ? 1 : 0) - (mine[a] ? 1 : 0)).slice(0, LAST_PER_PASS);
    try {
      for (const a of silent) {
        const { list } = await explorer.records({ address: a });
        const v = list.filter(t => t.va === a).map(t => t.at);
        ctx.lastSeen[a] = { at: Date.now(), value: v.length ? Math.max(...v) : null, own: list.length ? Math.max(...list.map(t => t.at)) : null };
      }
    } catch (e) { log(`last validation: paused (${reason(e)})`); }
    if (silent.length) writeJson(f.last, ctx.lastSeen);
  }

  const lastSeen = Object.fromEntries(Object.entries(ctx.lastSeen).filter(([, v]) => v?.value).map(([a, v]) => [a, v.value]));
  const ch = coverHours(cache, now), oldest = cache.map.size ? now - ch * HOUR : NaN;
  const R = computeRanking({ records: cache.map, info, mine, lastSeen, now, coverHours: ch });
  const { hours, times, rows, ...net } = R;
  // Places a day and a week ago, days without downtime, badges (history: one line per UTC day, 35 days).
  const today = dailyStats(cache.map, { now, oldest });
  const history = mergeHistory(readJson(f.history, null), today.days, now);
  writeJson(f.history, history);
  Object.assign(net, enrich(rows, { records: cache.map, history, oldest, now, covered: cache.covered, days: R.days, today }));
  const byAddr = new Map(rows.map(r => [r.address, r]));
  const judged = watch.map(e => {
    const row = byAddr.get(e.address) ?? { address: e.address, dN: 0, d1: 0, last: lastSeen[e.address] ?? null, validator: info[e.address]?.validator ?? null };
    return { address: e.address, label: e.label, ...judge(row, times[e.address] ?? [], R, { now, dataAt, ownAt: ctx.lastSeen[e.address]?.own ?? null }) };
  });
  // "My place dropped sharply": judged only on fresh data.
  const drops = watch.map(e => ({ id: 'drop:' + e.address, address: e.address, label: e.label, backKey: 'dropBack',
    ...(sync ? judgeDrop(byAddr.get(e.address), net.validators) : { level: 'unknown', key: 'dropUnknown', params: {} }) }));
  const prevAlerts = readJson(f.alerts, {}) ?? {};
  const alerts = diffAlerts(prevAlerts, [...judged, ...drops], now);
  writeJson(f.alerts, alerts);
  // The open ones go to AgentHub notifications (page, system, Telegram) when AgentHub runs the app.
  const settings = loadSettings(data), lang = currentLang(data);
  const all = [...judged, ...drops];
  const wanted = Object.entries(alerts.open).map(([id, level]) => {
    const r = all.find(x => (x.id ?? x.address) === id);
    if (!r) return null;
    const isDrop = id.startsWith('drop:');
    const j = isDrop && r.level !== 'warn' ? alerts.events.find(e => e.kind === 'raised' && e.key === 'drop' && e.address === r.address) ?? r : r;
    return { key: (isDrop ? 'drop:' : 'silent:') + r.address, level: level === 'bad' ? 'alarm' : 'warn',
      title: `${r.label}: ${t(lang, isDrop ? 'dropTitle' : 'level_' + level)}`, text: judgeText(lang, j) };
  }).filter(Boolean);
  const hub = await (ctx.syncHub ?? syncHubAlerts)(data, wanted, { log, enabled: settings.hubAlerts });
  writeJson(f.hours, hours);
  const state = {
    updated: now, dataAt, syncError, covered: cache.covered, records: cache.map.size, sync,
    requests: { ...explorer.stats }, network: net, rows, mine: judged, drops, hub,
  };
  writeJson(f.state, state);
  return state;
}

/** Foreground loop until SIGTERM/SIGINT, with the dashboard server. */
export async function runDaemon(data, { port } = {}) {
  ensureData(data);
  const f = files(data);
  writeJson(f.pid, { pid: process.pid, startedAt: Date.now() });
  const ctx = createContext(data);
  let busy = false, lastPass = 0, holdersBusy = false, holdersFailAt = 0, stopping = false;
  const marks = () => mtime(f.watch) + mtime(f.settings);
  let seen = marks();
  const pass = async () => {
    if (busy) return;
    busy = true; seen = marks();
    try {
      const s = await runPass(data, ctx);
      ctx.log(`pass: ${s.network.validators} validators, data ${s.syncError ? 'old (' + s.syncError + ')' : 'fresh'}, covers ${Math.round(s.network.coverHours ?? 0)} h, `
        + `requests ${s.requests.requests}, mine ${s.mine.map(m => m.label + ' ' + m.level).join(', ') || '—'}`);
    } catch (e) { ctx.log(`pass failed: ${reason(e)}`); }
    finally { busy = false; lastPass = Date.now(); }
  };
  const holders = async () => {
    holdersBusy = true;
    try { const j = await runHolders(data, { explorer: ctx.explorer, info: ctx.info, saveInfo: ctx.saveInfo, log: ctx.log }); if (j.status === 'failed') holdersFailAt = Date.now(); }
    finally { holdersBusy = false; }
  };
  const { startServer } = await import('./server.mjs');
  let server;
  try { server = await startServer(data, { port }); }
  catch (error) {
    if (error?.code !== 'EADDRINUSE') throw error;
    console.error(`validator-rank: port ${error.port} is busy (another TracRank is running?). Stop it or set VRANK_PORT.`);
    process.exit(1);
  }
  ctx.log(`validator-rank started, data ${data}, page ${server.url}`);
  const stop = () => {
    if (stopping) return;
    stopping = true;
    try { const p = readJson(f.pid); if (p?.pid === process.pid) writeJson(f.pid, { pid: null }); } catch {}
    server.close();
    process.exit(0);
  };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  void pass();
  setInterval(() => {
    const every = loadSettings(data).intervalMinutes * 60_000;
    if (!busy && (Date.now() - lastPass >= every || marks() !== seen)) void pass();
    const job = loadJob(data);
    if (!holdersBusy && (job.status === 'requested' || job.status === 'running' || (job.status === 'failed' && Date.now() - holdersFailAt >= RETRY_MS && Date.now() - (job.failedAt ?? 0) >= RETRY_MS))) {
      if (job.status === 'failed') writeJson(f.holders, { ...job, status: 'requested' });
      void holders();
    }
  }, 5_000);
}

export function daemonPid(data) {
  const p = readJson(files(data).pid);
  if (!p?.pid) return null;
  try { process.kill(p.pid, 0); return p.pid; } catch { return null; }
}
