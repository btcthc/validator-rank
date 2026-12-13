// One status document for AgentHub (status command and panels), the page and the MCP tools. Reads files only.
import { explorerLink, shortAddress } from './address.mjs';
import { daemonPid, pidRecord } from './proc.mjs';
import { jobView, loadJob } from './holders.mjs';
import { currentLang, dur, judgeText, LANGS, t } from './i18n.mjs';
import { dropLimit } from './insights.mjs';
import { APP_NAME } from './brand.mjs';
import { files, readJson } from './store.mjs';
import { nickname } from './nickname.mjs';
import { verifiedNames } from './claims.mjs';
import { loadSettings, loadWatch } from './watchlist.mjs';

export const STALE_MS = 30 * 60_000;
const ORDER = ['ok', 'unknown', 'info', 'warn', 'bad'];
const worst = (first, ...levels) => levels.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), first);
/** The sentence for my validator's worst condition: role lost, low balance, else the silence judgement. */
const sayOf = (lang, m, j) => (['warn', 'bad'].includes(m.role?.level) ? judgeText(lang, m.role) : ['warn', 'bad'].includes(m.balanceAlert?.level) && m.balanceAlert.level === m.level ? judgeText(lang, m.balanceAlert) : judgeText(lang, j));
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
    balanceTnk: r.balance, stakedTnk: r.staked, silent7d: r.dN === 0,
    estimatedEarningsTnk: { h24: r.earn1 ?? null, d7: r.earnN ?? null, d30: r.earn30 ?? null,
      note: 'estimate from fees of the records it validated; assumes it did not deploy the subnet' },
    activeBlocks: { d7: r4(r.activeBlocks ?? null), blocks7d: r.blocksTotal ? `${r.blocksActive}/${r.blocksTotal}` : null,
      d30: r4(r.activeBlocks30 ?? null), networkPercentile: r.activeBlocksPct ?? null, chanceEmptyBlock: r4(r.chanceEmpty ?? null) },
    place24hDayAgo: r.prevPlace1 ?? null, place7dDayAgo: r.prevPlaceN ?? null,
    placeChange24h: r.prevPlace1 ? r.prevPlace1 - r.place1 : null, placeChange7d: r.prevPlaceN ? r.prevPlaceN - r.placeN : null,
    placeWeekAgo: r.weekPlace ?? null, weekAgoDay: r.weekDay ?? null, climbWeek: r.climb ?? null,
    daysWithoutDowntime: r.streak ?? 0, firstValidationSeenAt: iso(r.firstAt), firstRecordOnNetworkAt: iso(r.firstOnNetwork),
    nickname: r.nick ?? nickname(r.address), verifiedName: r.name ?? null, group: r.group ?? null,
    tags: r.tags ?? r.badges ?? [], badges: r.badges ?? [],
  };
}

/** The display name: my label, else the verified name (✓), else the nickname; with the license number. */
export function displayName(r) {
  const base = r.mine ?? (r.name ? r.name + ' ✓' : r.nick ?? nickname(r.address));
  return r.license ? `${base} #${r.license}` : base;
}

/** Groups as agents see them: name, members (with nicknames and places), why. */
export function groupsView(state, { id = null } = {}) {
  const by = new Map((state?.rows ?? []).map(r => [r.address, r]));
  const who = a => { const r = by.get(a); return { address: a, nickname: nickname(a), mine: r?.mine ?? null, verifiedName: r?.name ?? null,
    license: r?.license ?? null, place24h: r?.place1 ?? null, validations24h: r?.d1 ?? null }; };
  const list = (state?.groups?.list ?? []).filter(g => !id || g.id === id).map(g => ({
    id: g.id, name: 'operator ' + g.name, likely: 'probably one owner', size: g.members.length, members: g.members.map(who),
    why: g.via.map(v => ({ fundedBy: v.source, fundedByNickname: v.name, validators: v.members.map(a => nickname(a)),
      text: `${v.members.length} validators received TNK from the same wallet ${shortAddress(v.source)} (${v.name})` })),
  }));
  return { groups: list, sharedWallets: (state?.groups?.shared ?? []).map(s => ({ ...s, note: 'funded many validators: an exchange or a distributor, not used for groups' })),
    scanned: state?.groups?.scanned ?? 0, of: state?.groups?.of ?? 0 };
}

/** Rows with the verified names of now (a name proven after the last pass shows at once). */
export function withNames(rows, names) {
  return rows.map(r => (names[r.address] !== undefined && names[r.address] !== r.name ? { ...r, name: names[r.address] } : r));
}

export function loadState(data) {
  const s = readJson(files(data).state, null);
  if (s?.rows) s.rows = withNames(s.rows, verifiedNames(data));
  return s;
}

/** Table rows sorted and filtered: period 24h|7d, search (address part, name, license no.), mine only. */
export function tableRows(state, { period = '24h', search = '', mine = false } = {}) {
  let rows = state?.rows ?? [];
  const k = period === '7d' ? ['dN', 'd1'] : ['d1', 'dN'];
  rows = [...rows].sort((a, b) => b[k[0]] - a[k[0]] || b[k[1]] - a[k[1]] || (Number(a.license) || 1e9) - (Number(b.license) || 1e9));
  const q = String(search ?? '').trim().toLowerCase();
  if (q) rows = rows.filter(r => r.address.includes(q) || (r.mine ?? '').toLowerCase().includes(q) || (r.name ?? '').toLowerCase().includes(q)
    || (r.nick ?? nickname(r.address)).toLowerCase().includes(q) || (r.license !== null && String(r.license) === q.replace(/^#/, '')));
  if (mine) rows = rows.filter(r => r.mine);
  return rows;
}

/** Network incident: no new records for 30+ min, or under 30 % of the day's active validators validated in the last hour. */
export function incidentOf(net, now = Date.now()) {
  if (!net) return null;
  if (net.newestAt && now - net.newestAt > 30 * 60_000) return { key: 'incidentQuiet', minutes: Math.round((now - net.newestAt) / 60_000) };
  if (net.active1 >= 10 && net.active1h !== undefined && net.active1h < 0.3 * net.active1) return { key: 'incidentFew', n: net.active1h, of: net.active1 };
  return null;
}

export function statusOf(data, { now = Date.now(), lang: forced, running = null, port = null } = {}) {
  const lang = forced ?? currentLang(data);
  const s = loadState(data);
  const watch = loadWatch(data);
  const settings = loadSettings(data);
  const pid = running === false ? null : daemonPid(data) ?? (running ? process.pid : null);
  const pidRec = pidRecord(data);
  const pagePort = port ?? (pid ? pidRec?.port ?? null : null);
  const alerts = readJson(files(data).alerts, {}) ?? {};
  const job = loadJob(data);
  const rows = s?.rows ?? [];
  const by = new Map(rows.map(r => [r.address, r]));
  const net = s?.network ?? null;
  const stale = !s?.dataAt || now - s.dataAt > STALE_MS;
  const incident = !stale ? incidentOf(net, now) : null;
  const alertOf = (list, a) => (list ?? []).find(x => x.address === a) ?? null;
  const ofN = net?.validators ?? null;

  const mine = watch.map(e => {
    const r = by.get(e.address), j = s?.mine?.find(m => m.address === e.address) ?? null;
    return {
      label: e.label, address: e.address, level: worst(j?.level ?? 'unknown', ...[alertOf(s?.roleAlerts, e.address)?.level, alertOf(s?.balanceAlerts, e.address)?.level].filter(l => l === 'warn' || l === 'bad')),
      key: j?.key ?? null, text: j ? judgeText('en', j) : 'Waiting for the first pass.',
      role: alertOf(s?.roleAlerts, e.address), balanceAlert: alertOf(s?.balanceAlerts, e.address),
      networkFine: !!(j && ['warn', 'bad'].includes(j.level) && !incident && !stale),
      limits: j?.limits ?? null, judgement: j && { level: j.level, key: j.key, params: j.params, limits: j.limits }, ...(r ? rowView(r, now) : { license: null, place24h: null, place7d: null, validations24h: 0, validations7d: 0 }),
      of: ofN, explorer: explorerLink(e.address), nickname: nickname(e.address),
    };
  });
  const silentOf = list => list.filter(a => (by.get(a)?.dN ?? 0) === 0).length;
  const holders = jobView(job, { silentOf });
  const attention = mine.filter(m => m.level === 'warn' || m.level === 'bad');
  const events = (alerts.events ?? []).map(e => ({ ...e, at: iso(e.at), text: judgeText('en', e) }));

  // Panels for the AgentHub app page (titles in the manifest are English; contents follow the language).
  const fmtNum = (v, d) => v.toFixed(d).replace('.', lang === 'ru' ? ',' : '.');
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
      text: attention.map(m => `${m.label}: ${sayOf(lang, m, s.mine.find(x => x.address === m.address))}`).join(' · ')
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
        { key: 'p7', label: t(lang, 'place7'), align: 'end', format: 'mono' }, { key: 'blocks', label: t(lang, 'activeBlocks7'), align: 'end', format: 'mono' },
        { key: 'earn', label: t(lang, 'earn7'), align: 'end', format: 'mono' }, { key: 'streak', label: t(lang, 'streak'), align: 'end', format: 'mono' },
        { key: 'badges', label: t(lang, 'cBadges') }, { key: 'last', label: t(lang, 'lastVal') }, { key: 'state', label: '' },
      ],
      rows: mine.map(m => ({
        lamp: { text: '●', tone: m.level === 'ok' ? 'ok' : m.level === 'bad' ? 'bad' : m.level === 'warn' ? 'warn' : undefined },
        name: `${m.label} · ${m.nickname}`, license: m.license ? '#' + m.license : '—',
        p1: m.place24h ? `#${m.place24h} · ${m.validations24h}` : '—',
        trend: m.placeChange24h ? { text: (m.placeChange24h > 0 ? '↑' : '↓') + Math.abs(m.placeChange24h), tone: m.placeChange24h > 0 ? 'ok' : 'warn' } : { text: '—' },
        streak: t(lang, 'streakDays', { n: m.daysWithoutDowntime ?? 0 }),
        blocks: m.activeBlocks?.d7 === null || m.activeBlocks?.d7 === undefined ? '—' : pc(m.activeBlocks.d7),
        earn: m.estimatedEarningsTnk?.d7 === null || m.estimatedEarningsTnk?.d7 === undefined ? '—' : '≈ ' + fmtNum(m.estimatedEarningsTnk.d7, 2) + ' TNK',
        badges: (m.tags ?? m.badges ?? []).map(b => t(lang, 'b_' + b)).join(' · ') || '—', p7: m.place7d ? `#${m.place7d} · ${m.validations7d}` : '—',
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
      rows: tableRows(s).slice(0, 10).map(r => ({ place: r.place1, name: r.mine ? `${r.mine} · ${r.nick ?? nickname(r.address)}` : r.name ? `${r.name} ✓` : r.nick ?? nickname(r.address),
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
    covered: s?.covered ?? false, coverHours: net?.coverHours ? Math.min(168, Math.round(net.coverHours * 10) / 10) : 0,
    url: pid && pagePort ? `http://127.0.0.1:${pagePort}/` : null,
    dataFormat: net?.dataFormat ?? null, incident,
    name: APP_NAME, settings: { intervalMinutes: settings.intervalMinutes, hubAlerts: settings.hubAlerts, groups: settings.groups },
    agentHub: { connected: !!s?.hub?.available, open: s?.hub?.open ?? 0, error: s?.hub?.error ?? null },
    rules: { dropPlaces: dropLimit(net?.validators), silent: 'max(4 × its median gap, 1.25 × its 90th-percentile gap, 30 min); bad at 2 ×',
      dayWithoutDowntime: 'every 4-hour UTC block of the day has a validation', roleLost: 'validator → not a validator on two reads 25+ min apart (alarm)',
      lowBalance: 'balance under 0.5 TNK: warn; under 0.33 TNK: alarm', activeBlocks: 'share of the complete 4-hour UTC blocks with a validation' },
    network: net && { validators: net.validators, active1h: net.active1h ?? null, active24h: net.active1, active7d: net.activeN, silent7d: net.silent,
      median24h: net.median1, median7d: net.medianN, validations24h: net.validations1, validations7d: net.validationsN,
      records7d: net.records, newestRecordAt: iso(net.newestAt), licenses: net.licenses, leader24h: net.leader,
      top10From24h: net.top10At ?? null, historyDays: net.historyDays ?? 0, ownerGroups: net.groups ?? 0, inOwnerGroups: net.grouped ?? 0,
      fundingScanned: s?.groups?.scanned ?? 0 },
    requests: s?.requests ? { total: s.requests.requests, limited: s.requests.limited, spacingMs: s.requests.spacingMs } : null,
    mine, attention: attention.length, holders, events, panels,
  };
}
