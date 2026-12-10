// One status document for AgentHub (status command and panels), the page and the MCP tools. Reads files only.
import { explorerLink, shortAddress } from './address.mjs';
import { daemonPid } from './daemon.mjs';
import { jobView, loadJob } from './holders.mjs';
import { currentLang, dur, judgeText, LANGS, t } from './i18n.mjs';
import { dropLimit } from './insights.mjs';
import { APP_NAME } from './brand.mjs';
import { files, readJson } from './store.mjs';
import { loadSettings, loadWatch } from './watchlist.mjs';

export const STALE_MS = 30 * 60_000;
const iso = ms => (ms ? new Date(ms).toISOString() : null);
const hhmm = ms => (ms ? new Date(ms).toISOString().slice(11, 16) + ' UTC' : '—');
const r4 = v => (v === null || v === undefined ? null : Math.round(v * 1e4) / 1e4);

/** A table row as agents see it. */
export function rowView(r, now = Date.now()) {
  return {
    address: r.address, mine: r.mine, license: r.license, validator: r.validator,
    place24h: r.place1, validations24h: r.d1, share24h: r4(r.share1),
    place7d: r.placeN, validations7d: r.dN, share7d: r4(r.shareN),
    lastValidationAt: iso(r.last), minutesSinceValidation: r.last ? Math.round((now - r.last) / 60_000) : null,
    balanceTrac: r.balance, stakedTrac: r.staked, silent7d: r.dN === 0,
    place24hDayAgo: r.prevPlace1 ?? null, place7dDayAgo: r.prevPlaceN ?? null,
    placeChange24h: r.prevPlace1 ? r.prevPlace1 - r.place1 : null, placeChange7d: r.prevPlaceN ? r.prevPlaceN - r.placeN : null,
    placeWeekAgo: r.weekPlace ?? null, weekAgoDay: r.weekDay ?? null, climbWeek: r.climb ?? null,
    daysWithoutDowntime: r.streak ?? 0, firstValidationSeenAt: iso(r.firstAt), badges: r.badges ?? [],
  };
}

export function loadState(data) { return readJson(files(data).state, null); }

/** Table rows sorted and filtered: period 24h|7d, search (address part, name, license no.), mine only. */
export function tableRows(state, { period = '24h', search = '', mine = false } = {}) {
  let rows = state?.rows ?? [];
  const k = period === '7d' ? ['dN', 'd1'] : ['d1', 'dN'];
  rows = [...rows].sort((a, b) => b[k[0]] - a[k[0]] || b[k[1]] - a[k[1]] || (Number(a.license) || 1e9) - (Number(b.license) || 1e9));
  const q = String(search ?? '').trim().toLowerCase();
  if (q) rows = rows.filter(r => r.address.includes(q) || (r.mine ?? '').toLowerCase().includes(q) || (r.license !== null && String(r.license) === q.replace(/^#/, '')));
  if (mine) rows = rows.filter(r => r.mine);
  return rows;
}

export function statusOf(data, { now = Date.now(), lang: forced } = {}) {
  const lang = forced ?? currentLang(data);
  const s = loadState(data);
  const watch = loadWatch(data);
  const settings = loadSettings(data);
  const pid = daemonPid(data);
  const alerts = readJson(files(data).alerts, {}) ?? {};
  const job = loadJob(data);
  const rows = s?.rows ?? [];
  const by = new Map(rows.map(r => [r.address, r]));
  const net = s?.network ?? null;
  const stale = !s?.dataAt || now - s.dataAt > STALE_MS;
  const ofN = net?.validators ?? null;

  const mine = watch.map(e => {
    const r = by.get(e.address), j = s?.mine?.find(m => m.address === e.address) ?? null;
    return {
      label: e.label, address: e.address, level: j?.level ?? 'unknown', key: j?.key ?? null, text: j ? judgeText('en', j) : 'Waiting for the first pass.',
      limits: j?.limits ?? null, judgement: j && { level: j.level, key: j.key, params: j.params, limits: j.limits }, ...(r ? rowView(r, now) : { license: null, place24h: null, place7d: null, validations24h: 0, validations7d: 0 }),
      of: ofN, explorer: explorerLink(e.address),
    };
  });
  const silentOf = list => list.filter(a => (by.get(a)?.dN ?? 0) === 0).length;
  const holders = jobView(job, { silentOf });
  const attention = mine.filter(m => m.level === 'warn' || m.level === 'bad');
  const events = (alerts.events ?? []).map(e => ({ ...e, at: iso(e.at), text: judgeText('en', e) }));

  // Panels for the AgentHub app page (titles in the manifest are English; contents follow the language).
  const pc = v => (v === null || v === undefined ? '—' : (Math.round(v * 1000) / 10).toFixed(1).replace('.', lang === 'ru' ? ',' : '.') + '%');
  const ago = ms => (ms === null || ms === undefined ? t(lang, 'never') : ms < 60_000 ? t(lang, 'justNow') : t(lang, 'ago', { n: dur(lang, ms / 60_000) }));
  const sumState = !s ? 'waiting' : !watch.length ? 'empty' : attention.some(m => m.level === 'bad') ? 'bad' : attention.length ? 'warn' : 'ok';
  const panels = {
    summary: {
      state: sumState,
      label: sumState === 'waiting' ? t(lang, 'summaryWait') : sumState === 'empty' ? t(lang, 'summaryEmpty')
        : attention.length ? t(lang, 'summaryBad', { n: attention.length }) : t(lang, 'summaryOk', { n: mine.filter(m => m.level === 'ok').length }),
      tone: sumState === 'ok' ? 'ok' : sumState === 'bad' ? 'bad' : sumState === 'warn' ? 'warn' : undefined,
      ...(sumState === 'waiting' && { busy: true }),
      text: attention.map(m => `${m.label}: ${judgeText(lang, s.mine.find(x => x.address === m.address))}`).join(' · ')
        || (stale && s ? t(lang, 'stale', { time: hhmm(s.dataAt), error: s.syncError ?? '—' }) : t(lang, 'how')),
      facts: [
        { label: t(lang, 'validators'), value: ofN ?? '—' },
        { label: t(lang, 'median24'), value: net?.median1 ?? '—' },
        { label: t(lang, 'dataAt', { time: '' }).trim(), value: s?.dataAt ? hhmm(s.dataAt) : '—', ...(stale && s && { tone: 'warn' }) },
      ],
    },
    mine: {
      columns: [
        { key: 'lamp', label: '', format: 'chip' }, { key: 'name', label: t(lang, 'cValidator') }, { key: 'license', label: t(lang, 'cLicense'), align: 'end', format: 'mono' },
        { key: 'p1', label: t(lang, 'place24'), align: 'end', format: 'mono' }, { key: 'trend', label: t(lang, 'cTrend'), format: 'chip' },
        { key: 'p7', label: t(lang, 'place7'), align: 'end', format: 'mono' }, { key: 'streak', label: t(lang, 'streak'), align: 'end', format: 'mono' },
        { key: 'badges', label: t(lang, 'cBadges') }, { key: 'last', label: t(lang, 'lastVal') }, { key: 'state', label: '' },
      ],
      rows: mine.map(m => ({
        lamp: { text: '●', tone: m.level === 'ok' ? 'ok' : m.level === 'bad' ? 'bad' : m.level === 'warn' ? 'warn' : undefined },
        name: `${m.label} · ${shortAddress(m.address)}`, license: m.license ? '#' + m.license : '—',
        p1: m.place24h ? `#${m.place24h} · ${m.validations24h}` : '—',
        trend: m.placeChange24h ? { text: (m.placeChange24h > 0 ? '↑' : '↓') + Math.abs(m.placeChange24h), tone: m.placeChange24h > 0 ? 'ok' : 'warn' } : { text: '—' },
        streak: t(lang, 'streakDays', { n: m.daysWithoutDowntime ?? 0 }),
        badges: (m.badges ?? []).map(b => t(lang, 'b_' + b)).join(' · ') || '—', p7: m.place7d ? `#${m.place7d} · ${m.validations7d}` : '—',
        last: m.lastValidationAt ? ago(now - Date.parse(m.lastValidationAt)) : '—', state: t(lang, 'level_' + m.level),
      })),
      empty: t(lang, 'mineEmpty'),
    },
    top: {
      columns: [
        { key: 'place', label: t(lang, 'cPlace'), align: 'end', format: 'mono' }, { key: 'name', label: t(lang, 'cValidator') },
        { key: 'license', label: t(lang, 'cLicense'), align: 'end', format: 'mono' }, { key: 'v', label: t(lang, 'cV24'), align: 'end', format: 'mono' },
        { key: 'share', label: t(lang, 'cShare'), align: 'end', format: 'mono' },
      ],
      rows: tableRows(s).slice(0, 10).map(r => ({ place: r.place1, name: r.mine ? `${r.mine} · ${shortAddress(r.address)}` : shortAddress(r.address),
        license: r.license ? '#' + r.license : '—', v: r.d1, share: pc(r.share1) })),
      empty: t(lang, 'waiting'),
    },
    alerts: {
      items: (alerts.events ?? []).slice(0, 10).map(e => ({ title: `${e.label} · ${t(lang, e.kind)}`, text: judgeText(lang, e),
        tone: e.kind === 'cleared' ? 'ok' : e.level === 'bad' ? 'bad' : 'warn', badge: new Date(e.at).toISOString().slice(5, 16).replace('T', ' ') + ' UTC' })),
      empty: t(lang, 'noAlerts'),
    },
    watch: {
      layout: 'row', tip: t(lang, 'watchHint'),
      fields: [{ name: 'address', label: t(lang, 'address'), type: 'text' }, { name: 'label', label: t(lang, 'name'), type: 'text' }],
      submit: { label: t(lang, 'add'), to: 'tool', tool: 'watch' },
    },
  };

  return {
    running: !!pid, pid, lang, langs: LANGS, updated: iso(s?.updated), dataAt: iso(s?.dataAt),
    dataAgeMinutes: s?.dataAt ? Math.round((now - s.dataAt) / 60_000) : null, stale, error: s?.syncError ?? null,
    covered: s?.covered ?? false, coverHours: net?.coverHours ? Math.round(net.coverHours * 10) / 10 : 0,
    name: APP_NAME, settings: { intervalMinutes: settings.intervalMinutes, hubAlerts: settings.hubAlerts },
    agentHub: { connected: !!s?.hub?.available, open: s?.hub?.open ?? 0, error: s?.hub?.error ?? null },
    rules: { dropPlaces: dropLimit(net?.validators), silent: 'max(4 × its median gap, 1.25 × its 90th-percentile gap, 30 min); bad at 2 ×', dayWithoutDowntime: 'every 4-hour UTC block of the day has a validation' },
    network: net && { validators: net.validators, active24h: net.active1, active7d: net.activeN, silent7d: net.silent,
      median24h: net.median1, median7d: net.medianN, validations24h: net.validations1, validations7d: net.validationsN,
      records7d: net.records, newestRecordAt: iso(net.newestAt), licenses: net.licenses, leader24h: net.leader,
      top10From24h: net.top10At ?? null, historyDays: net.historyDays ?? 0 },
    requests: s?.requests ? { total: s.requests.requests, limited: s.requests.limited, spacingMs: s.requests.spacingMs } : null,
    mine, attention: attention.length, holders, events, panels,
  };
}
