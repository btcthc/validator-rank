// The collector: every 5–10 min (setting) it tops up the records, refreshes validator-info a little, ranks every
// validator and judges mine. One request queue for everything (one keep-alive connection, at most one request a second).
// Memory: the records are read from disk for a pass and let go after it.
import { randomBytes } from 'node:crypto';
import { computeRanking } from './rank.mjs';
import { judge, diffAlerts, judgeBalance, judgeRole, trackRoles } from './alerts.mjs';
import { createExplorer, reason } from './explorer.mjs';
import { decode, encode, syncRecords, coverHours, DAY, HOUR, WINDOW_DAYS } from './records.mjs';
import { ensureData, files, mtime, readJson, writeJson } from './store.mjs';
import { loadJob, runHolders, RETRY_MS } from './holders.mjs';
import { loadSettings, loadWatch } from './watchlist.mjs';
import { dailyStats, enrich, judgeDrop, mergeHistory } from './insights.mjs';
import { syncHubAlerts } from './hubalerts.mjs';
import { currentLang, judgeText, t } from './i18n.mjs';
import { fundingStep, groupsOf, loadFunding } from './funding.mjs';
import { verifiedNames } from './claims.mjs';
import { nickname } from './nickname.mjs';
import { daemonPid, pidRecord } from './proc.mjs';

export { daemonPid };

const INFO_TTL = DAY, MINE_INFO_TTL = 30 * 60_000;
const LAST_TTL = 6 * 3600_000, LAST_PER_PASS = 10;
// The first day after install fills the week quickly; after that the background reads go slower.
export const FIRST_DAY = { infoPerPass: 60, maxTail: 240, fundingBudget: 30 };
export const LATER = { infoPerPass: 20, maxTail: 60, fundingBudget: 10 };
// Data-shape guard: if the explorer's records of the last hour mostly lack the validator field, the format changed.
export const SHAPE_MIN_RECORDS = 10, SHAPE_MIN_SHARE = 0.5;

export function createContext(data, { explorer, log = (...a) => console.log(new Date().toISOString(), ...a) } = {}) {
  const f = files(data);
  const info = readJson(f.info, {}) ?? {};
  return { data, log, explorer: explorer ?? createExplorer({ log }), info, saveInfo: () => writeJson(f.info, info), lastSeen: readJson(f.last, {}) ?? {} };
}

/** Records of the last hour and how many carry the validator field. */
export function shapeOf(records, now) {
  let n = 0, withVa = 0;
  for (const [at, va] of records.values()) if (at >= now - HOUR && at <= now + 60_000) { n++; if (va) withVa++; }
  return { recent: n, withVa, broken: n >= SHAPE_MIN_RECORDS && withVa / n < SHAPE_MIN_SHARE };
}

export async function runPass(data, ctx = createContext(data), now = Date.now()) {
  ensureData(data);
  const f = files(data);
  const { explorer, info, log } = ctx;
  const watch = loadWatch(data);
  const settings = loadSettings(data), lang = currentLang(data);
  const mine = Object.fromEntries(watch.map(e => [e.address, e.label]));
  const prev = readJson(f.state, {}) ?? {};
  const firstPassAt = prev.firstPassAt ?? now;
  const pace = now - firstPassAt < DAY ? FIRST_DAY : LATER;

  const cache = decode(readJson(f.records, null));
  let syncError = null, sync = null;
  try { sync = await syncRecords(cache, { explorer, now, log, maxTail: pace.maxTail }); }
  catch (e) { syncError = reason(e); log(`records: the explorer did not answer (${syncError})`); }
  if (sync || cache.map.size) writeJson(f.records, encode(cache));
  const dataAt = sync ? now : prev.dataAt ?? null;
  const shape = shapeOf(cache.map, now);
  if (shape.broken) log(`records: only ${shape.withVa} of ${shape.recent} records of the last hour name a validator; the explorer's format may have changed, alerts held`);

  // Who is in the table: validated in the window, mine, holders found with a license.
  const from = now - WINDOW_DAYS * DAY;
  const vas = new Set();
  for (const [at, va] of cache.map.values()) if (va && at >= from) vas.add(va);
  const known = new Set([...vas, ...watch.map(e => e.address), ...Object.keys(info).filter(a => info[a]?.license || info[a]?.validator)]);

  // validator-info: mine every 30 min, the rest once a day, a limited number a pass (new ones first).
  const infoBefore = Object.fromEntries(watch.map(e => [e.address, info[e.address]?.at ?? 0]));
  if (!syncError) {
    const due = [...known].filter(a => !info[a] || now - info[a].at >= (mine[a] ? MINE_INFO_TTL : INFO_TTL))
      .sort((a, b) => (mine[b] ? 1 : 0) - (mine[a] ? 1 : 0) || (info[a]?.at ?? 0) - (info[b]?.at ?? 0)).slice(0, pace.infoPerPass);
    try { for (const a of due) info[a] = { at: now, ...(await explorer.info(a)) }; }
    catch (e) { log(`validator-info: paused (${reason(e)})`); }
    if (due.length) ctx.saveInfo();
    // Last validation of mine and of license holders that did not validate in the window (their own records).
    const silent = [...known].filter(a => !vas.has(a) && (mine[a] || info[a]?.validator || info[a]?.license)
      && now - (ctx.lastSeen[a]?.at ?? 0) >= LAST_TTL).sort((a, b) => (mine[b] ? 1 : 0) - (mine[a] ? 1 : 0)).slice(0, LAST_PER_PASS);
    try {
      for (const a of silent) {
        const { list } = await explorer.records({ address: a });
        const v = list.filter(x => x.va === a).map(x => x.at);
        ctx.lastSeen[a] = { at: Date.now(), value: v.length ? Math.max(...v) : null, own: list.length ? Math.max(...list.map(x => x.at)) : null };
      }
    } catch (e) { log(`last validation: paused (${reason(e)})`); }
    if (silent.length) writeJson(f.last, ctx.lastSeen);
    // Who funded whom (for "probably one owner"): off by default; when on, a few validators a pass, mine first.
    if (settings.groups && explorer.addressPage) {
      const order = [...known].sort((a, b) => (mine[b] ? 1 : 0) - (mine[a] ? 1 : 0) || (vas.has(b) ? 1 : 0) - (vas.has(a) ? 1 : 0));
      ctx.funding = await fundingStep(data, { explorer, addresses: order, mine, now, log, budget: pace.fundingBudget });
      if (ctx.funding.scanned) log(`funding: ${ctx.funding.scanned} validators read (${ctx.funding.requests} requests), ${ctx.funding.known} known`);
    }
  }

  // Role of my validators over the last reads (two "not a validator" reads in a row, 25+ min apart, after "validator").
  const roles = trackRoles(readJson(f.roles, {}) ?? {}, watch.map(e => e.address), info, infoBefore);
  writeJson(f.roles, roles);

  const lastSeen = Object.fromEntries(Object.entries(ctx.lastSeen).filter(([, v]) => v?.value).map(([a, v]) => [a, v.value]));
  const ch = coverHours(cache, now), oldest = cache.map.size ? now - ch * HOUR : NaN;
  const R = computeRanking({ records: cache.map, info, mine, lastSeen, now, coverHours: ch });
  const { hours, times, rows, ...net } = R;
  // Places a day and a week ago, days without downtime, active blocks, badges (history: one line per UTC day, 35 days).
  const today = dailyStats(cache.map, { now, oldest });
  const history = mergeHistory(readJson(f.history, null), today.days, now);
  writeJson(f.history, history);
  const fund = settings.groups ? loadFunding(data) : { by: {} };
  const firstOnNetwork = Object.fromEntries(Object.entries(fund.by).filter(([, e]) => e.first).map(([a, e]) => [a, e.first]));
  Object.assign(net, enrich(rows, { records: cache.map, history, oldest, now, covered: cache.covered, days: R.days, today, firstOnNetwork }));
  net.dataFormat = shape.broken ? { recent: shape.recent, withVa: shape.withVa } : null;
  // Identity: a nickname from the address, a name signed with the validator's key, the probable owner group (when on).
  const G = settings.groups ? groupsOf(fund, rows.map(r => r.address)) : { groups: [], byAddress: {}, shared: [], scanned: 0, of: 0 };
  const names = verifiedNames(data);
  for (const r of rows) { r.nick = nickname(r.address); r.name = names[r.address] ?? null; r.group = G.byAddress[r.address] ?? null; }
  net.groups = G.groups.length; net.grouped = Object.keys(G.byAddress).length;
  const groups = settings.groups ? { list: G.groups, shared: G.shared, scanned: G.scanned, of: G.of } : null;
  const byAddr = new Map(rows.map(r => [r.address, r]));
  const held = shape.broken ? { level: 'unknown', key: 'dataFormat', params: {} } : null;
  const judged = watch.map(e => {
    const row = byAddr.get(e.address) ?? { address: e.address, dN: 0, d1: 0, last: lastSeen[e.address] ?? null, validator: info[e.address]?.validator ?? null };
    const j = judge(row, times[e.address] ?? [], R, { now, dataAt, ownAt: ctx.lastSeen[e.address]?.own ?? null, roleLost: !!roles[e.address]?.lost });
    return { address: e.address, label: e.label, ...j, ...(held && { ...held, limits: j.limits }) };
  });
  // "My place dropped sharply": judged only on fresh data.
  const drops = watch.map(e => ({ id: 'drop:' + e.address, address: e.address, label: e.label, backKey: 'dropBack',
    ...(sync && !held ? judgeDrop(byAddr.get(e.address), net.validators) : { level: 'unknown', key: 'dropUnknown', params: {} }) }));
  const roleAlerts = watch.map(e => ({ id: 'role:' + e.address, address: e.address, label: e.label, backKey: 'roleBack', ...judgeRole(roles[e.address]) }));
  const balanceAlerts = watch.map(e => ({ id: 'balance:' + e.address, address: e.address, label: e.label, backKey: 'balanceOk',
    ...judgeBalance(byAddr.get(e.address)?.balance ?? null, info[e.address]) }));
  const prevAlerts = readJson(f.alerts, {}) ?? {};
  const all = [...judged, ...drops, ...roleAlerts, ...balanceAlerts];
  const alerts = diffAlerts(prevAlerts, all, now);
  writeJson(f.alerts, alerts);
  // The open ones go to AgentHub notifications (page, system, Telegram) when AgentHub runs the app.
  const titles = { drop: 'dropTitle', role: 'roleTitle', balance: 'balanceTitle' };
  const wanted = Object.entries(alerts.open).map(([id, level]) => {
    const r = all.find(x => (x.id ?? x.address) === id);
    if (!r) return null;
    const kind = id.includes(':') ? id.slice(0, id.indexOf(':')) : 'silent';
    // a drop that eased (info) keeps the text of the moment it was raised
    const j = kind === 'drop' && r.level !== 'warn' ? alerts.events.find(e => e.kind === 'raised' && e.key === 'drop' && e.address === r.address) ?? r : r;
    return { key: kind + ':' + r.address, level: level === 'bad' ? 'alarm' : 'warn',
      title: `${r.label}: ${t(lang, titles[kind] ?? 'level_' + level)}`, text: judgeText(lang, j) };
  }).filter(Boolean);
  const hub = await (ctx.syncHub ?? syncHubAlerts)(data, wanted, { log, enabled: settings.hubAlerts });
  writeJson(f.hours, hours);
  const state = {
    updated: now, firstPassAt, dataAt, syncError, covered: cache.covered, records: cache.map.size, sync,
    requests: { ...explorer.stats }, network: net, rows, groups, mine: judged, drops, roleAlerts, balanceAlerts, hub,
  };
  writeJson(f.state, state);
  return state;
}

/** Foreground loop until SIGTERM/SIGINT, with the dashboard server. */
export async function runDaemon(data, { port } = {}) {
  ensureData(data);
  const f = files(data);
  const startedAt = Date.now(), token = randomBytes(16).toString('hex');
  writeJson(f.pid, { pid: process.pid, startedAt });
  const ctx = createContext(data);
  let busy = false, lastPass = 0, holdersBusy = false, holdersFailAt = 0, stopping = false;
  const marks = () => mtime(f.watch) + mtime(f.settings) + mtime(f.claims);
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
  try { server = await startServer(data, { port, token }); }
  catch (error) {
    if (error?.code !== 'EADDRINUSE') throw error;
    console.error(`validator-rank: no free port for the page (${error.port}${port ? '' : ' and the next ones'}). Stop the other program or set VRANK_PORT.`);
    try { if (pidRecord(data)?.pid === process.pid) writeJson(f.pid, { pid: null }); } catch {}
    process.exit(1);
  }
  writeJson(f.pid, { pid: process.pid, token, port: server.port, startedAt });
  ctx.log(`validator-rank started, data ${data}, page ${server.url}`);
  const stop = () => {
    if (stopping) return;
    stopping = true;
    try { if (pidRecord(data)?.pid === process.pid) writeJson(f.pid, { pid: null }); } catch {}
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
