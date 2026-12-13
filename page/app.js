// TracRank page (the name comes from src/brand.mjs through /api/i18n). Plain JS, no libraries; every value goes in with textContent, never as HTML.
// The chart is a small hand-made SVG; widths go through the CSSOM (the page's CSP has no inline styles).
try { if (window.top !== window.self) document.documentElement.classList.add('embedded'); }
catch { document.documentElement.classList.add('embedded'); }

(() => {
  let TEXT = null, NAME = 'TracRank', BY = 'by 88', S = null, lang = 'en', period = '24h', onlyMine = false, query = '', showAll = false;
  let selected = null, chartSpan = 48, hours = {}, groupFilter = null, claimFor = {}, pasteFor = {};
  const armed = new Set();
  const $ = id => document.getElementById(id);
  const t = (key, p = {}) => String(TEXT?.[lang]?.[key] ?? TEXT?.en?.[key] ?? key)
    .replace(/\{(\w+)\}/g, (_, k) => (p[k] === undefined || p[k] === null ? '' : String(p[k])));
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs = {}, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    for (const kid of kids) if (kid !== null && kid !== undefined) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const locale = () => (lang === 'zh' ? 'zh-CN' : lang === 'ru' ? 'ru-RU' : 'en-US');
  const num = (v, d = 0) => (v === null || v === undefined ? '—' : Number(v).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = v => (v === null || v === undefined ? '—' : num(v * 100, 1) + '%');
  const short = a => (a ? a.slice(0, 10) + '…' + a.slice(-6) : '');
  const units = { en: ['min', 'h', 'd'], zh: ['分钟', '小时', '天'], ru: ['мин', 'ч', 'дн'] };
  function dur(min) {
    if (min === null || min === undefined || !Number.isFinite(min)) return '—';
    const [m, hh, d] = units[lang] ?? units.en;
    if (min < 90) return `${Math.round(min)} ${m}`;
    if (min < 2880) return `${num(min < 600 ? min / 60 : Math.round(min / 60), min < 600 ? 1 : 0)} ${hh}`;
    return `${num(min / 1440, 1)} ${d}`;
  }
  const ago = at => { if (!at) return t('never'); const m = (Date.now() - Date.parse(at)) / 60000; return m < 1 ? t('justNow') : t('ago', { n: dur(m) }); };
  const hhmm = at => (at ? new Date(at).toISOString().slice(11, 16) + ' UTC' : '—');
  const judge = j => {
    if (!j) return '';
    const p = j.params ?? {}, money = ['lowBalance', 'balanceOk'].includes(j.key);
    return t('a_' + (j.key ?? 'ok'), { minutes: dur(p.minutes), warn: money ? num(p.warn, 2) : dur(p.warn), usual: dur(p.usual),
      from: p.from, to: p.to, places: p.places, limit: p.limit, balance: num(p.balance, 2), alarm: num(p.alarm, 2) });
  };

  /** An error answer in the page's language: by its code, else the English sentence. */
  function errText(r) {
    if (!r) return t('e_error');
    if (r.code === 'some' && Array.isArray(r.failed)) return t('e_some') + ' ' + r.failed.map(f => `${f.input}: ${t('e_' + f.code, f.params ?? {})}`).join(' · ');
    if (r.code && TEXT?.en?.['e_' + r.code]) return t('e_' + r.code, r.params ?? {});
    return r.error ?? t('e_error');
  }
  const tnk = (v, d = 2) => (v === null || v === undefined ? '—' : num(v, d) + ' TNK');
  const earnText = v => (v === null || v === undefined ? '—' : '≈ ' + tnk(v, 2));
  const blocksText = (b, long = true) => (b?.d7 === null || b?.d7 === undefined ? '—'
    : `${pct(b.d7)}${b.blocks7d ? ' · ' + b.blocks7d : ''}${long && b.networkPercentile !== null && b.networkPercentile !== undefined ? ' · ' + t('pctBetter', { n: b.networkPercentile }) : ''}`);

  // The judgement was made at the last pass; minutes since the last validation are shown as of now.
  const live = (j, lastAt) => (j && lastAt && ['ok', 'silent'].includes(j.key) ? { ...j, params: { ...j.params, minutes: (Date.now() - Date.parse(lastAt)) / 60000 } } : j);
  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-validator-rank': '1' }, body: JSON.stringify(body) } : {});
    return r.json();
  }

  function applyLang() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    for (const b of document.querySelectorAll('.lang button')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
    $('search').placeholder = t('search');
    $('add-label').placeholder = t('name');
    $('add-address').placeholder = 'trac1…';
    $('top-address').placeholder = 'trac1… / 129';
    $('top-label').placeholder = t('name');
    $('by').textContent = `${t('mainnet')} · ${BY}`;
    $('lang-group').setAttribute('aria-label', t('ariaLang'));
    $('search').setAttribute('aria-label', t('search'));
    for (const id of ['add-address', 'top-address']) $(id).setAttribute('aria-label', t('address'));
    for (const id of ['add-label', 'top-label']) $(id).setAttribute('aria-label', t('name'));
    document.title = NAME;
    for (const el of document.querySelectorAll('.app-name')) el.textContent = NAME;
  }
  const arrow = d => (d === null || d === undefined ? null : d === 0 ? h('span', { class: 'chg' }, '=') : h('span', { class: 'chg ' + (d > 0 ? 'up' : 'down') }, (d > 0 ? '↑' : '↓') + Math.abs(d)));
  const badgeTags = (list, cls = '') => (list ?? []).map(b => h('span', { class: 'badge ' + cls + (b === 'silent' ? ' warnb' : ''), title: t('r_' + b) }, t('b_' + b)));
  const TAGS = ['top10w', 'veteran', 'clean7', 'climb20', 'newcomer', 'silent'];
  const groupOf = id => (S?.groups?.list ?? []).find(g => g.id === id) ?? null;
  const rowOf = a => (S?.rows ?? []).find(r => r.address === a) ?? null;
  const nickOf = a => rowOf(a)?.nick ?? short(a);
  /** Name parts: my label, or the verified name with a check mark, or the nickname; the nickname also under my label. */
  function nameEl(r, { withNick = true } = {}) {
    const out = [];
    if (r.mine) out.push(h('span', { class: 'nm' }, r.mine));
    if (r.name) out.push(h('span', { class: 'vn', title: t('verifiedHint') }, r.name, h('i', { class: 'tick', 'aria-label': t('verified') }, '✓')));
    if (!r.mine && !r.name) out.push(h('span', { class: 'nk', title: t('nickHint') }, r.nick ?? short(r.address)));
    else if (withNick && r.nick) out.push(h('span', { class: 'nk sub', title: t('nickHint') }, r.nick));
    return out;
  }
  const groupChip = r => {
    const g = r.group && groupOf(r.group);
    if (!g) return null;
    return h('button', { type: 'button', class: 'grp', title: t('likelyOwner') + ' — ' + t('groupWhyShort', { name: g.name }),
      onclick: e => { e.stopPropagation(); groupFilter = groupFilter === g.id ? null : g.id; renderTable(); } }, t('operator', { name: g.name }) + ' · ' + g.members.length);
  };

  function renderTop() {
    const u = $('updated'); u.replaceChildren();
    u.classList.toggle('stale', !!S?.stale && !!S?.dataAt);
    u.append(h('i', { class: 'live' + (S?.stale ? ' stale' : '') }), S?.dataAt ? t('dataAt', { time: hhmm(S.dataAt) }) : t('waiting'));
    const f = $('fresh'); f.replaceChildren();
    if (!S?.dataAt) f.append(h('p', { class: 'banner' }, t('waiting')));
    else if (S.stale) f.append(h('p', { class: 'banner bad' }, t('stale', { time: hhmm(S.dataAt), error: S.error ?? '—' })));
    if (S?.dataAt && !S.covered) f.append(h('p', { class: 'banner' }, t('filling', { h: Math.min(168, Math.round(S.coverHours)) })));
    if (S?.dataFormat) f.append(h('p', { class: 'banner bad' }, t('dataFormat', S.dataFormat)));
    if (S?.incident) f.append(h('p', { class: 'banner bad' }, t(S.incident.key, { ...S.incident, minutes: dur(S.incident.minutes) })));
  }

  function renderMine() {
    const box = $('mine'); box.replaceChildren();
    const of = S?.network?.validators, med = S?.network?.median24h, top10 = S?.network?.top10From24h;
    $('mine-sum').textContent = S?.mine?.length ? `${S.mine.filter(m => m.level === 'ok').length} / ${S.mine.length} · ${t('level_ok')}` : '';
    if (!S?.mine?.length) {
      box.append(h('div', { class: 'empty' }, h('p', {}, t('mineEmpty')),
        h('button', { type: 'button', class: 'primary', onclick: () => { $('addbox').scrollIntoView({ block: 'center' }); $('top-address').focus(); } }, t('addEmptyBtn'))));
      return;
    }
    for (const m of S.mine) {
      const j = S.mineJudged?.[m.address];
      const tone = m.level === 'bad' ? 'bad' : m.level === 'warn' ? 'warn' : '';
      const d = m.validations24h ?? 0;
      const vsMed = med === null || med === undefined ? '—' : d === med ? t('atMed') : d > med ? t('aboveMed', { n: num(d - med) }) : t('belowMed', { n: num(med - d) });
      const vsTop = top10 === null || top10 === undefined ? '—' : d >= top10 && m.place24h <= 10 ? t('inTop10') : t('toTop10', { n: num(Math.max(1, top10 - d)) });
      box.append(h('div', { class: `card ${tone}${selected === m.address ? ' sel' : ''}` },
        h('button', { type: 'button', class: 'card-h', onclick: () => select(m.address, true) },
          h('i', { class: 'lamp ' + (m.level === 'ok' ? 'ok' : tone) }), h('b', {}, m.label), h('span', { class: 'nk sub' }, m.nickname ?? ''),
          rowOf(m.address)?.name ? h('span', { class: 'vn' }, rowOf(m.address).name, h('i', { class: 'tick' }, '✓')) : null, h('span', { class: 'addr' }, short(m.address))),
        h('div', { class: 'places' },
          h('div', {}, h('div', { class: 'cap muted' }, t('place24')),
            h('div', { class: 'bigrow' }, h('span', { class: 'big' }, m.place24h ? '#' + m.place24h : '—'), arrow(m.placeChange24h)),
            h('div', { class: 'muted small mono' }, [of ? t('of', { n: of }) : '', m.place24hDayAgo ? t('dayAgo', { n: m.place24hDayAgo }) : ''].filter(Boolean).join(' · '))),
          h('div', {}, h('div', { class: 'cap muted' }, t('place7')),
            h('div', { class: 'bigrow' }, h('span', { class: 'big mid' }, m.place7d ? '#' + m.place7d : '—'), arrow(m.placeChange7d)),
            h('div', { class: 'muted small mono' }, m.placeWeekAgo ? t('weekAgo', { n: m.placeWeekAgo }) : m.place7dDayAgo ? t('dayAgo', { n: m.place7dDayAgo }) : ''))),
        h('dl', { class: 'kv' },
          h('dt', {}, t('v24')), h('dd', {}, `${num(d)} · ${t('vsMedian', { n: num(med) })}`),
          h('dt', {}, t('vsMed')), h('dd', { class: d >= (med ?? 0) ? 'pos' : '' }, vsMed),
          h('dt', {}, t('vsTop10')), h('dd', {}, `${num(top10)} · ${vsTop}`),
          h('dt', {}, t('share')), h('dd', {}, `${pct(m.share24h)} · ${t('p7')} ${pct(m.share7d)}`),
          h('dt', { title: t('streakHint') }, t('streak')), h('dd', { title: t('streakHint') }, m.daysWithoutDowntime ? t('streakDays', { n: m.daysWithoutDowntime }) : t('streakNone')),
          h('dt', {}, t('lastVal')), h('dd', {}, m.lastValidationAt ? ago(m.lastValidationAt) : '—'),
          h('dt', {}, t('license')), h('dd', {}, m.license ? '#' + m.license : '—'),
          h('dt', {}, t('balance')), h('dd', { class: ['warn', 'bad'].includes(m.balanceAlert?.level) ? 'neg' : '' }, tnk(m.balanceTnk)),
          h('dt', { title: t('activeBlocksHint') }, t('activeBlocks7')), h('dd', { title: m.activeBlocks?.networkPercentile !== null && m.activeBlocks?.networkPercentile !== undefined ? t('pctBetter', { n: m.activeBlocks.networkPercentile }) : t('activeBlocksHint') }, blocksText(m.activeBlocks, false)),
          h('dt', { title: t('earnNote') }, t('earn24')), h('dd', { title: t('earnNote') }, earnText(m.estimatedEarningsTnk?.h24)),
          h('dt', { title: t('earnNote') }, t('earn7')), h('dd', { title: t('earnNote') }, earnText(m.estimatedEarningsTnk?.d7)),
          h('dt', { title: t('earnNote') }, t('earn30')), h('dd', { title: t('earnNote') }, m.estimatedEarningsTnk?.d30 === null || m.estimatedEarningsTnk?.d30 === undefined ? h('span', { class: 'muted' }, t('earnLater')) : earnText(m.estimatedEarningsTnk.d30))),
        h('div', { class: 'badges' }, ...((m.tags ?? m.badges)?.length ? badgeTags(m.tags ?? m.badges, 'on') : [h('span', { class: 'muted small' }, t('noBadges'))]),
          (() => { const r = rowOf(m.address); return r ? groupChip(r) : null; })()),
        h('p', { class: 'say' }, j ? judge(live(j, m.lastValidationAt)) : t('level_' + m.level)),
        ['warn', 'bad'].includes(m.role?.level) ? h('p', { class: 'say bad' }, judge(m.role)) : null,
        ['warn', 'bad'].includes(m.balanceAlert?.level) ? h('p', { class: 'say ' + m.balanceAlert.level }, judge(m.balanceAlert)) : null,
        m.networkFine ? h('div', { class: 'nodecheck' }, h('p', {}, t('netFine', { n: num(S.network?.active1h) })),
          h('ul', {}, ...['chk1', 'chk2', 'chk3', 'chk4', 'chk5'].map(k => h('li', {}, t(k))))) : null,
        m.activeBlocks?.chanceEmptyBlock >= 0.01 ? h('p', { class: 'muted small' }, t('chanceNote', { n: pct(m.activeBlocks.chanceEmptyBlock) })) : null,
        h('div', { class: 'card-f' }, h('button', { type: 'button', class: 'ghost', onclick: () => openShare(m.address) }, t('shareBtn')))));
    }
  }

  function renderBadges() {
    const box = $('badges'); box.replaceChildren();
    const rows = S?.rows ?? [];
    for (const b of TAGS) {
      const holders = rows.filter(r => (r.tags ?? r.badges)?.includes(b));
      const mine = holders.filter(r => r.mine).map(r => r.mine);
      box.append(h('div', { class: 'bd' + (mine.length ? ' has' : '') },
        h('span', { class: 'badge' + (mine.length ? ' on' : '') + (b === 'silent' ? ' warnb' : '') }, t('b_' + b)),
        h('p', { class: 'muted small' }, t('r_' + b)),
        h('p', { class: 'mono small' }, h('b', {}, num(holders.length)), ' ', t('validators').toLowerCase(), mine.length ? h('span', { class: 'acc' }, ' · ' + mine.join(', ')) : null)));
    }
  }

  function renderNet() {
    const n = S?.network, box = $('net'); box.replaceChildren();
    const stat = (label, v, sub) => h('div', { class: 'stat' }, h('div', { class: 'cap muted' }, label), h('div', { class: 'v' }, v, sub ? h('small', {}, sub) : null));
    if (!n) { box.append(h('p', { class: 'empty' }, t('waiting'))); return; }
    box.append(stat(t('validators'), num(n.validators)), stat(t('active1h'), num(n.active1h)), stat(t('active24'), num(n.active24h)), stat(t('active7'), num(n.active7d)),
      stat(t('median24'), num(n.median24h)), stat(t('median7'), num(n.median7d)), stat(t('validations24'), num(n.validations24h)),
      stat(t('licenses'), num(n.licenses?.seen), n.licenses?.max ? t('maxLicense', { n: n.licenses.max }) : ''),
      stat(t('leader'), n.leader24h ? num(n.leader24h.d1) : '—', n.leader24h ? short(n.leader24h.address) : ''));
  }

  function rowsNow() {
    let rows = [...(S?.rows ?? [])];
    const k = period === '7d' ? ['dN', 'd1', 'placeN'] : ['d1', 'dN', 'place1'];
    rows.sort((a, b) => b[k[0]] - a[k[0]] || b[k[1]] - a[k[1]] || (Number(a.license) || 1e9) - (Number(b.license) || 1e9));
    const q = query.trim().toLowerCase();
    if (q) rows = rows.filter(r => r.address.includes(q) || (r.mine ?? '').toLowerCase().includes(q) || (r.name ?? '').toLowerCase().includes(q)
      || (r.nick ?? '').toLowerCase().includes(q) || (r.license !== null && String(r.license) === q.replace(/^#/, '')));
    if (onlyMine) rows = rows.filter(r => r.mine);
    if (groupFilter) rows = rows.filter(r => r.group === groupFilter);
    return rows;
  }

  function renderTable() {
    const tbl = $('table'); tbl.replaceChildren();
    for (const b of document.querySelectorAll('#period button')) b.setAttribute('aria-pressed', String(b.dataset.p === period));
    const rows = rowsNow();
    const filtered = !!query.trim() || onlyMine || !!groupFilter;
    const gf = $('group-filter'); gf.replaceChildren();
    if (groupFilter && groupOf(groupFilter)) gf.append(h('span', {}, t('groupFilter', { name: groupOf(groupFilter).name })), ' ',
      h('button', { type: 'button', class: 'ghost', onclick: () => { groupFilter = null; renderTable(); } }, t('clearFilter')));
    const pinned = filtered ? [] : rows.filter(r => r.mine);
    const rest = filtered ? rows : rows.filter(r => !r.mine);
    const limit = showAll || filtered ? rest.length : 50;
    const max = Math.max(1e-9, ...rows.map(r => (period === '7d' ? r.shareN : r.share1)));
    const P = period === '7d';
    tbl.append(h('thead', {}, h('tr', {},
      h('th', {}, t('cPlace')), h('th', {}, t('cTrend')), h('th', { class: 'l' }, t('cValidator')), h('th', {}, t('cLicense')),
      h('th', {}, t('cV24')), h('th', { class: 'opt' }, t('cShare')), h('th', {}, t('cV7')), h('th', { class: 'opt' }, t('cShare')),
      h('th', { class: 'opt' }, period === '7d' ? `${t('cPlace')} ${t('p24')}` : `${t('cPlace')} ${t('p7')}`),
      h('th', { class: 'opt', title: t('activeBlocksHint') }, t('cBlocks')), h('th', { class: 'opt', title: t('earnNote') }, t('cEarn')),
      h('th', {}, t('cLast')), h('th', { class: 'opt' }, t('cBalance')))));
    const line = r => {
      const share = P ? r.shareN : r.share1;
      const bar = h('i', { class: 'bar' }); bar.style.width = Math.max(1, Math.round((share / max) * 46)) + 'px';
      const ch = P ? (r.prevPlaceN ? r.prevPlaceN - r.placeN : null) : (r.prevPlace1 ? r.prevPlace1 - r.place1 : null);
      const jm = r.mine && S.mineJudged?.[r.address];
      return h('tr', { class: `r${r.mine ? ' mine' : ''}${selected === r.address ? ' sel' : ''}`, tabindex: '0', 'aria-expanded': String(selected === r.address),
        onclick: () => select(r.address), onkeydown: e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); select(r.address); } } },
        h('td', { class: 'pl' }, P ? r.placeN : r.place1),
        h('td', { class: 'tr' }, ch ? arrow(ch) : h('span', { class: 'dim' }, '·')),
        h('td', { class: 'l' }, ...nameEl(r), h('span', { class: 'addr' }, short(r.address)),
          groupChip(r), ...badgeTags(r.tags ?? r.badges, 'sm'),
          jm && ['warn', 'bad'].includes(jm.level) ? h('span', { class: 'tag bad' }, t('level_' + jm.level)) : null),
        h('td', { class: r.license ? '' : 'dim' }, r.license ? '#' + r.license : '—'),
        h('td', {}, num(r.d1)), h('td', { class: 'opt' }, P ? pct(r.share1) : h('span', {}, bar, pct(r.share1))),
        h('td', {}, num(r.dN)), h('td', { class: 'opt' }, P ? h('span', {}, bar, pct(r.shareN)) : pct(r.shareN)),
        h('td', { class: 'opt dim' }, P ? r.place1 : r.placeN),
        h('td', { class: 'opt' }, r.activeBlocks === null || r.activeBlocks === undefined ? '—' : pct(r.activeBlocks)),
        h('td', { class: 'opt' }, r.earnN === null || r.earnN === undefined ? '—' : '≈ ' + num(r.earnN, 2)),
        h('td', { class: r.last ? '' : 'dim' }, r.last ? ago(new Date(r.last).toISOString()) : '—'),
        h('td', { class: 'opt' }, r.balance === null || r.balance === undefined ? '—' : num(r.balance, 2)));
    };
    const det = r => (selected === r.address ? h('tr', {}, h('td', { class: 'det', colspan: 13 }, detail(r))) : null);
    if (pinned.length) {
      const pb = h('tbody', { class: 'pinned' });
      for (const r of pinned) { pb.append(line(r)); const d = det(r); if (d) pb.append(d); }
      tbl.append(pb);
    }
    const body = h('tbody');
    for (const r of rest.slice(0, limit)) { body.append(line(r)); const d = det(r); if (d) body.append(d); }
    if (!rows.length) body.append(h('tr', {}, h('td', { class: 'det', colspan: 13 }, h('p', { class: 'empty' }, S?.rows?.length ? t('noMatch') : t('waiting')))));
    tbl.append(body);
    $('shown').textContent = t('shown', { n: Math.min(limit, rest.length) + pinned.length, total: rows.length });
    const more = $('show-all');
    more.hidden = limit >= rest.length;
    more.textContent = t('showAll', { n: rows.length });
  }

  function detail(r) {
    const box = h('div', { class: 'detail' });
    const isMine = !!r.mine;
    const seg = h('div', { class: 'seg cap' },
      ...[[48, 'c48'], [168, 'c7d']].map(([n, k]) => h('button', { type: 'button', 'aria-pressed': String(chartSpan === n),
        onclick: e => { e.stopPropagation(); chartSpan = n; renderTable(); } }, t(k))));
    const toggle = h('button', { type: 'button', class: 'ghost', onclick: async e => {
      e.stopPropagation();
      await api(isMine ? '/api/unwatch' : '/api/watch', isMine ? { address: r.address } : { address: r.address, label: '' });
      await load();
    } }, isMine ? t('removeMine') : t('addMine'));
    box.append(h('div', { class: 'detail-h' }, ...nameEl(r), r.license ? h('span', { class: 'lic' }, '#' + r.license) : null, h('span', { class: 'mono' }, r.address), h('span', { class: 'sp' }),
      h('a', { class: 'btn', href: 'https://explorer.trac.network/address/' + r.address, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, t('openExplorer')),
      toggle));
    box.append(h('div', { class: 'sec-h' }, h('span', { class: 'cap muted' }, t('chartTitle')), seg));
    box.append(chart(hours[r.address]));
    const j = S.mineJudged?.[r.address];
    box.append(h('div', { class: 'facts' },
      h('span', {}, t('place24'), h('b', {}, `#${r.place1} · ${num(r.d1)}`)), h('span', {}, t('place7'), h('b', {}, `#${r.placeN} · ${num(r.dN)}`)),
      h('span', {}, t('streak'), h('b', {}, t('streakDays', { n: r.streak ?? 0 }))),
      h('span', {}, t('lastVal'), h('b', {}, r.last ? `${hhmm(new Date(r.last).toISOString())} · ${ago(new Date(r.last).toISOString())}` : '—')),
      h('span', {}, t('license'), h('b', {}, r.license ? '#' + r.license : '—')),
      h('span', {}, t('balance'), h('b', {}, tnk(r.balance, 4))),
      h('span', { title: t('activeBlocksHint') }, t('activeBlocks7'), h('b', {}, blocksText({ d7: r.activeBlocks, blocks7d: r.blocksTotal ? `${r.blocksActive}/${r.blocksTotal}` : null, networkPercentile: r.activeBlocksPct }))),
      r.activeBlocks30 !== null && r.activeBlocks30 !== undefined ? h('span', {}, t('activeBlocks30'), h('b', {}, pct(r.activeBlocks30))) : null,
      h('span', { title: t('earnNote') }, t('earn24'), h('b', {}, earnText(r.earn1))),
      h('span', { title: t('earnNote') }, t('earn7'), h('b', {}, earnText(r.earnN))),
      h('span', { title: t('earnNote') }, t('earn30'), h('b', {}, r.earn30 === null || r.earn30 === undefined ? t('earnLater') : earnText(r.earn30)))));
    box.append(h('p', { class: 'muted small' }, t('earnNote')));
    if (r.firstOnNetwork) box.lastChild.append(h('span', {}, t('firstOnNet'), h('b', {}, new Date(r.firstOnNetwork).toISOString().slice(0, 10))));
    if ((r.tags ?? r.badges)?.length) box.append(h('div', { class: 'badges' }, ...badgeTags(r.tags ?? r.badges, 'on')));
    box.append(groupBox(r), claimBox(r));
    box.append(h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: e => { e.stopPropagation(); openShare(r.address); } }, t('shareBtn'))));
    if (j?.limits) box.append(h('p', { class: 'muted small' }, judge(live(j, r.last ? new Date(r.last).toISOString() : null)), ' ', t(j.limits.basis === 'own' ? 'limitsOwn' : 'limitsNet', { warn: dur(j.limits.warnMin), usual: dur(j.limits.usualGapMin) })));
    return box;
  }

  function groupBox(r) {
    const g = r.group && groupOf(r.group);
    const box = h('div', { class: 'idbox' });
    if (!g) {
      const scanned = S?.groups?.scanned ?? 0, of = S?.groups?.of ?? 0;
      box.append(h('div', { class: 'cap muted' }, t('ownerTitle')), h('p', { class: 'muted small' }, scanned < of ? t('groupPending', { n: scanned, total: of }) : t('groupNone')));
      return box;
    }
    box.append(h('div', { class: 'cap muted' }, t('ownerTitle')),
      h('p', {}, h('b', {}, t('operator', { name: g.name })), ' · ', t('groupSize', { n: g.members.length }), ' · ', h('span', { class: 'acc' }, t('likelyOwner'))));
    for (const v of g.via) box.append(h('p', { class: 'muted small' }, t('groupWhy', { n: v.members.length, wallet: short(v.source), name: v.name })));
    box.append(h('div', { class: 'sib' }, ...g.members.map(a => h('button', { type: 'button', class: 'ghost' + (a === r.address ? ' on' : ''),
      onclick: e => { e.stopPropagation(); select(a, true); } }, (rowOf(a)?.mine ?? rowOf(a)?.name ?? nickOf(a)) + (rowOf(a)?.license ? ' #' + rowOf(a).license : '')))));
    box.append(h('p', { class: 'muted small' }, t('groupCaveat')));
    return box;
  }

  function claimBox(r) {
    const box = h('div', { class: 'idbox', onclick: e => e.stopPropagation() });
    const st = claimFor[r.address] ?? {};
    box.append(h('div', { class: 'cap muted' }, t('claimTitle')));
    if (r.name) {
      box.append(h('p', {}, t('claimHas', { name: r.name }), ' ', h('i', { class: 'tick' }, '✓')),
        h('button', { type: 'button', class: 'ghost', onclick: async () => { await api('/api/claim', { action: 'remove', address: r.address }); await load(); } }, t('claimRemove')));
      return box;
    }
    box.append(h('p', { class: 'muted small' }, t('claimHint')));
    const nameIn = h('input', { maxlength: '32', placeholder: t('claimName'), value: st.name ?? '', oninput: e => { claimFor[r.address] = { ...(claimFor[r.address] ?? {}), name: e.target.value }; } });
    const make = h('button', { type: 'button', class: 'ghost', onclick: async () => {
      const out = await api('/api/claim', { action: 'challenge', address: r.address, name: nameIn.value });
      claimFor[r.address] = out.ok ? { name: out.name, message: out.message } : { name: nameIn.value, error: errText(out) };
      renderTable();
    } }, t('claimMake'));
    box.append(h('div', { class: 'row' }, nameIn, make));
    if (st.message) {
      const sig = h('input', { class: 'mono', placeholder: t('claimSig'), spellcheck: 'false', value: st.sig ?? '', oninput: e => { claimFor[r.address].sig = e.target.value; } });
      box.append(h('p', { class: 'muted small' }, t('claimSignHint')), h('pre', { class: 'msg' }, st.message),
        h('div', { class: 'row' }, sig, h('button', { type: 'button', class: 'primary', onclick: async () => {
          const out = await api('/api/claim', { action: 'verify', address: r.address, signature: sig.value });
          claimFor[r.address] = out.ok ? {} : { ...st, error: errText(out) };
          await load();
        } }, t('claimCheck'))));
    }
    if (st.error) box.append(h('p', { class: 'err' }, st.error));
    // A claim signed in another TracRank: the full text and the signature.
    const pf = pasteFor[r.address] ?? {};
    const msgIn = h('textarea', { class: 'mono', rows: '4', spellcheck: 'false', placeholder: t('claimMsg'), 'aria-label': t('claimMsg'), oninput: e => { pasteFor[r.address] = { ...(pasteFor[r.address] ?? {}), message: e.target.value }; } });
    msgIn.value = pf.message ?? '';
    const sigIn = h('input', { class: 'mono', placeholder: t('claimSig'), 'aria-label': t('claimSig'), spellcheck: 'false', value: pf.sig ?? '', oninput: e => { pasteFor[r.address] = { ...(pasteFor[r.address] ?? {}), sig: e.target.value }; } });
    box.append(h('details', { class: 'paste', open: pf.open ? true : undefined, ontoggle: e => { pasteFor[r.address] = { ...(pasteFor[r.address] ?? {}), open: e.target.open }; } },
      h('summary', { class: 'muted small' }, t('claimPaste')), msgIn,
      h('div', { class: 'row' }, sigIn, h('button', { type: 'button', class: 'ghost', onclick: async () => {
        const out = await api('/api/claim', { action: 'verify', address: r.address, signature: sigIn.value, message: msgIn.value });
        pasteFor[r.address] = out.ok ? {} : { ...(pasteFor[r.address] ?? {}), open: true, error: errText(out) };
        await load();
      } }, t('claimPasteBtn'))),
      pf.error ? h('p', { class: 'err' }, pf.error) : null));
    return box;
  }

  function renderGroups() {
    const box = $('groups'); box.replaceChildren();
    const G = S?.groups, on = !!S?.settings?.groups;
    $('groups-off').textContent = on ? '' : t('groupsOff');
    $('groups-btn').textContent = on ? t('groupsDisable') : t('groupsOn');
    $('groups-sum').textContent = on && G ? t('groupsScanned', { n: num(G.scanned), total: num(G.of) }) : '';
    if (!on) return;
    if (!G?.list?.length) { box.append(h('p', { class: 'empty' }, G && G.scanned < G.of ? t('groupPending', { n: G.scanned, total: G.of }) : t('groupsNone'))); return; }
    for (const g of G.list) {
      box.append(h('div', { class: 'gcard' },
        h('div', { class: 'gh' }, h('b', {}, t('operator', { name: g.name })), h('span', { class: 'muted small' }, t('groupSize', { n: g.members.length })),
          h('button', { type: 'button', class: 'ghost', onclick: () => { groupFilter = g.id; renderTable(); $('table').scrollIntoView({ block: 'start' }); } }, t('groupShow'))),
        h('p', { class: 'muted small', title: g.via.map(v => t('groupWhy', { n: v.members.length, wallet: short(v.source), name: v.name })).join('\n') },
          t('groupVia', { list: g.via.slice(0, 3).map(v => `${v.name} ${short(v.source)} → ${v.members.length}`).join('; ') + (g.via.length > 3 ? '; ' + t('andMore', { n: g.via.length - 3 }) : '') })),
        h('div', { class: 'sib' }, ...g.members.map(a => h('button', { type: 'button', class: 'ghost', onclick: () => select(a, true) },
          (rowOf(a)?.mine ?? rowOf(a)?.name ?? nickOf(a)) + (rowOf(a)?.license ? ' #' + rowOf(a).license : '') + (rowOf(a) ? ' · ' + t('placeShort', { n: rowOf(a).place1 }) : ''))))));
    }
    if (G.shared?.length) box.append(h('p', { class: 'muted small' }, t('sharedWallets', { list: G.shared.map(x => `${x.name} (${x.validators})`).join(', ') })));
  }

  function chart(hd) {
    const W = 960, H = 150, L = 30, B = 22, T = 8;
    if (hd === undefined) { const p = h('p', { class: 'muted small' }, '…'); return p; }
    const counts = hd?.counts ? hd.counts.slice(-chartSpan) : null;
    if (!counts || !counts.some(c => c > 0)) return h('p', { class: 'empty' }, t('chartEmpty'));
    const start = hd.start + (hd.counts.length - counts.length) * hd.step;
    const max = Math.max(...counts), top = Math.max(2, Math.ceil(max / 2) * 2);
    const bw = (W - L) / counts.length;
    const s = svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': t('chartTitle') });
    const y = v => T + (H - B - T) * (1 - v / top);
    s.append(svg('line', { class: 'gl', x1: L, x2: W, y1: y(top), y2: y(top) }), svg('line', { class: 'gl', x1: L, x2: W, y1: y(top / 2), y2: y(top / 2) }));
    s.append(svg('text', { x: L - 6, y: y(top) + 3, 'text-anchor': 'end' }, top), svg('text', { x: L - 6, y: y(top / 2) + 3, 'text-anchor': 'end' }, top / 2));
    counts.forEach((c, i) => {
      const x = L + i * bw, at = new Date(start + i * hd.step);
      const r = svg('rect', { class: c ? 'b' : 'b0', x: x + bw * 0.12, width: Math.max(1, bw * 0.76), y: c ? y(c) : H - B - 1, height: c ? (H - B) - y(c) : 1 },
        svg('title', {}, `${at.toISOString().slice(5, 13).replace('T', ' ')}:00 UTC — ${c}`));
      s.append(r);
      if (at.getUTCHours() === 0) {
        s.append(svg('line', { class: 'ax', x1: x, x2: x, y1: H - B, y2: H - B + 4 }));
        s.append(svg('text', { x: x + 3, y: H - 6 }, at.toISOString().slice(5, 10)));
      } else if (chartSpan <= 48 && at.getUTCHours() % 6 === 0) s.append(svg('text', { x: x + 2, y: H - 6 }, String(at.getUTCHours()).padStart(2, '0') + 'h'));
    });
    s.append(svg('line', { class: 'ax', x1: L, x2: W, y1: H - B, y2: H - B }));
    const total = counts.reduce((a, b) => a + b, 0);
    return h('div', {}, s, h('p', { class: 'muted small mono' }, `Σ ${num(total)} · ${t('perHour', { n: num(total / counts.length, 1) })} · UTC`));
  }

  async function select(address, scroll = false) {
    selected = selected === address && !scroll ? null : address;
    if (selected && hours[selected] === undefined) {
      renderTable();
      try { hours[selected] = await api('/api/hours?address=' + encodeURIComponent(selected)); } catch { hours[selected] = null; }
    }
    if (selected && scroll && !rowsNow().some(r => r.address === selected)) { query = ''; onlyMine = false; groupFilter = null; $('search').value = ''; $('only-mine').checked = false; }
    if (selected && scroll && rowsNow().filter(r => !r.mine).findIndex(r => r.address === selected) >= 50) showAll = true;
    renderMine(); renderTable();
    if (scroll && selected) document.querySelector('tr.sel')?.scrollIntoView({ block: 'center' });
  }

  // ---- Share card: a PNG drawn on a canvas on this computer (nothing is uploaded) ----
  let shareFor = null, shareUrl = null;
  const C = { bg: '#000', ink: '#f2f3f5', ink2: '#c4c8ce', muted: '#8b9098', line: 'rgba(255,255,255,.16)', acc: '#f7931a', bad: '#d9534f' };
  async function fontsReady() {
    try { await Promise.all(['700 40px Tektur', '800 100px "VR Wide"', '400 20px "IBM Plex Mono"', '500 20px "IBM Plex Mono"', '600 20px "IBM Plex Sans"', '400 20px "IBM Plex Sans"'].map(f => document.fonts.load(f))); } catch {}
  }
  function cardData(address) {
    const r = (S?.rows ?? []).find(x => x.address === address);
    if (!r) return null;
    return { r, label: r.mine ?? (r.name ? r.name + ' ✓' : r.nick ?? null), of: S.network?.validators, at: S.dataAt };
  }
  function drawCard(cv, d) {
    const W = 1200, H = 630, x = cv.getContext('2d');
    cv.width = W; cv.height = H;
    x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,.09)';
    for (let i = 12; i < W; i += 24) for (let j = 12; j < H; j += 24) x.fillRect(i, j, 1.4, 1.4);
    x.strokeStyle = 'rgba(247,147,26,.6)'; x.lineWidth = 1; x.strokeRect(24.5, 24.5, W - 49, H - 49);
    const { r } = d;
    x.textBaseline = 'alphabetic';
    x.fillStyle = C.ink; x.font = '700 30px Tektur, sans-serif'; x.fillText(NAME, 60, 86);
    const nw = x.measureText(NAME).width;
    x.fillStyle = C.muted; x.font = '400 17px "IBM Plex Mono", monospace'; x.fillText(BY, 60 + nw + 16, 86);
    x.textAlign = 'right'; x.fillText((d.at ?? new Date().toISOString()).slice(0, 16).replace('T', ' ') + ' UTC', W - 60, 86); x.textAlign = 'left';
    x.fillStyle = C.line; x.fillRect(60, 110, W - 120, 1);
    // who
    x.fillStyle = C.ink; x.font = '600 30px "IBM Plex Sans", sans-serif';
    if (d.label) x.fillText(d.label, 60, 166);
    x.fillStyle = C.ink2; x.font = '400 19px "IBM Plex Mono", monospace';
    x.fillText(r.address.slice(0, 14) + '…' + r.address.slice(-8) + (r.license ? `   ${t('license')} #${r.license}` : ''), 60, d.label ? 198 : 166);
    // the place
    x.fillStyle = C.muted; x.font = '500 16px "IBM Plex Mono", monospace'; x.fillText(t('sharePlace').toUpperCase(), 60, 262);
    x.fillStyle = C.ink; x.font = '800 150px "VR Wide", sans-serif';
    const big = '#' + r.place1; x.fillText(big, 54, 400);
    const bw = x.measureText(big).width;
    const ch = r.prevPlace1 ? r.prevPlace1 - r.place1 : null;
    if (ch) { x.fillStyle = ch > 0 ? C.acc : C.bad; x.font = '500 40px "IBM Plex Mono", monospace'; x.fillText((ch > 0 ? '↑' : '↓') + Math.abs(ch), 54 + bw + 22, 330); }
    x.fillStyle = C.ink2; x.font = '400 22px "IBM Plex Mono", monospace';
    x.fillText(t('shareOf', { n: d.of ?? '—' }), 60 + 4, 444);
    // facts on the right
    const facts = [
      [t('place7'), '#' + r.placeN + (r.prevPlaceN && r.prevPlaceN !== r.placeN ? (r.prevPlaceN > r.placeN ? '  ↑' : '  ↓') + Math.abs(r.prevPlaceN - r.placeN) : '')],
      [t('v24'), num(r.d1)], [t('share') + ' · ' + t('p24'), pct(r.share1)], [t('streak'), t('streakDays', { n: r.streak ?? 0 })],
    ];
    let fy = 250;
    for (const [k, v] of facts) {
      x.fillStyle = C.muted; x.font = '500 15px "IBM Plex Mono", monospace'; x.fillText(k.toUpperCase(), 740, fy);
      x.fillStyle = C.ink; x.font = '500 32px "IBM Plex Mono", monospace'; x.fillText(v, 740, fy + 40);
      fy += 66;
    }
    x.fillStyle = C.line; x.fillRect(720, 226, 1, 246);
    // badges
    let bx = 60; const by = 498;
    x.font = '500 16px "IBM Plex Mono", monospace';
    for (const b of r.badges ?? []) {
      const s = t('b_' + b).toUpperCase(), w = x.measureText(s).width + 28;
      x.strokeStyle = C.acc; x.lineWidth = 1.5; x.strokeRect(bx + .5, by + .5, w, 38);
      x.fillStyle = C.acc; x.fillText(s, bx + 14, by + 25); bx += w + 12;
    }
    x.fillStyle = C.muted; x.font = '400 15px "IBM Plex Mono", monospace';
    x.fillText(t('shareFoot') + ' · explorer.trac.network', 60, 584);
  }
  async function drawShare() {
    const d = cardData(shareFor);
    const cv = $('share-canvas');
    if (!d) { closeShare(); return; }
    await fontsReady();
    drawCard(cv, d);
    if (shareUrl) URL.revokeObjectURL(shareUrl);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    shareUrl = blob ? URL.createObjectURL(blob) : null;
    const a = $('share-dl');
    a.href = shareUrl ?? '#';
    a.download = `${NAME}-${(d.label ?? d.r.address.slice(0, 12)).replace(/[^\w.-]+/g, '_')}-${(d.at ?? '').slice(0, 10)}.png`;
    $('share-open').href = location.href.split('#')[0] + '#share=' + d.r.address;
    // Inside the AgentHub tab the frame may not download or copy files: there the card opens in a new tab.
    const emb = document.documentElement.classList.contains('embedded');
    $('share-open').hidden = !emb; $('share-dl').hidden = emb; $('share-copy').hidden = emb;
    $('share-msg').textContent = '';
    $('share-copy').onclick = async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); $('share-msg').textContent = t('copied'); }
      catch { $('share-msg').textContent = t('copyFail'); }
    };
  }
  function openShare(address) { shareFor = address; $('share').hidden = false; drawShare(); }
  function closeShare() { shareFor = null; $('share').hidden = true; if (location.hash.startsWith('#share=')) history.replaceState(null, '', location.pathname); }

  function renderEvents() {
    const ol = $('events'); ol.replaceChildren();
    const ev = S?.events ?? [];
    if (!ev.length) { ol.append(h('li', { class: 'muted' }, t('noAlerts'))); return; }
    for (const e of ev.slice(0, 12)) {
      const tone = e.kind === 'cleared' ? 'ok' : e.level === 'bad' ? 'bad' : 'warn';
      ol.append(h('li', { class: tone }, h('span', { class: 'at' }, e.at.slice(5, 16).replace('T', ' ')),
        h('span', { class: 'what' }, h('b', {}, `${e.label} · ${t(e.kind)}`), judge(e))));
    }
  }

  function renderWatch() {
    const ul = $('wlist'); ul.replaceChildren();
    for (const m of S?.mine ?? []) {
      const b = h('button', { type: 'button', class: 'ghost', onclick: async () => {
        if (!armed.has(m.address)) { armed.add(m.address); b.textContent = t('sure'); setTimeout(() => { armed.delete(m.address); b.textContent = t('remove'); }, 4000); return; }
        armed.delete(m.address); await api('/api/unwatch', { address: m.address }); await load();
      } }, t('remove'));
      ul.append(h('li', {}, h('i', { class: 'lamp ' + (m.level === 'ok' ? 'ok' : m.level === 'warn' ? 'warn' : m.level === 'bad' ? 'bad' : '') }), h('b', {}, m.label), h('span', { class: 'mono' }, m.address), b));
    }
    if (document.activeElement !== $('interval-min')) $('interval-min').value = String(S?.settings?.intervalMinutes ?? 5);
    $('hub-alerts').checked = S?.settings?.hubAlerts !== false;
    $('hub-alerts').disabled = !S?.hubApi;
    $('hub-note').textContent = S?.hubApi ? (S.agentHub?.error ? 'AgentHub: ' + S.agentHub.error : '') : t('hubOff');
    $('keys-btn').hidden = !S?.hubApi;
    $('rules').textContent = t('alertRules', { n: S?.rules?.dropPlaces ?? 20 });
  }

  function render() {
    // While a name or signature is being typed into a card, the table is not redrawn under the cursor.
    const typing = !!document.activeElement?.closest?.('.idbox');
    applyLang(); renderTop(); renderMine(); renderNet(); renderBadges(); if (!typing) renderTable(); renderGroups(); renderEvents(); renderWatch();
    if (shareFor) drawShare();
  }

  async function load() {
    try {
      S = await api('/api/state');
      lang = S.lang ?? lang;
      S.mineJudged = Object.fromEntries((S.mine ?? []).map(m => [m.address, m.judgement]));
      if (S.dataAt !== load.at) { hours = {}; load.at = S.dataAt; if (selected) try { hours[selected] = await api('/api/hours?address=' + encodeURIComponent(selected)); } catch {} }
    } catch { /* keep the last picture */ }
    render();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try { const i = await api('/api/i18n'); TEXT = i.text; NAME = i.name ?? NAME; BY = i.by ?? BY; } catch {}
    for (const b of document.querySelectorAll('.lang button')) b.addEventListener('click', async () => { lang = b.dataset.lang; render(); await api('/api/lang', { lang }); });
    for (const b of document.querySelectorAll('#period button')) b.addEventListener('click', () => { period = b.dataset.p; renderTable(); });
    $('search').addEventListener('input', e => { query = e.target.value; renderTable(); });
    $('only-mine').addEventListener('change', e => { onlyMine = e.target.checked; renderTable(); });
    $('show-all').addEventListener('click', () => { showAll = true; renderTable(); });
    $('groups-btn').addEventListener('click', async () => {
      const r = await api('/api/settings', { groups: !S?.settings?.groups });
      $('groups-msg').textContent = r.ok ? t('saved') : errText(r);
      await load();
    });
    $('addtop').addEventListener('submit', async e => {
      e.preventDefault();
      const r = await api('/api/watch', { address: $('top-address').value, label: $('top-label').value });
      $('toperr').textContent = r.ok ? '' : errText(r);
      if (r.ok) { $('top-address').value = ''; $('top-label').value = ''; await load(); }
    });
    $('addform').addEventListener('submit', async e => {
      e.preventDefault();
      const r = await api('/api/watch', { address: $('add-address').value, label: $('add-label').value });
      $('adderr').textContent = r.ok ? '' : errText(r);
      if (r.ok) { $('add-address').value = ''; $('add-label').value = ''; await load(); }
    });
    $('share-close').addEventListener('click', closeShare);
    $('share').addEventListener('click', e => { if (e.target === $('share')) closeShare(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && shareFor) closeShare(); });
    $('hub-alerts').addEventListener('change', async e => {
      const r = await api('/api/settings', { hubAlerts: e.target.checked });
      $('interval-msg').textContent = r.ok ? t('saved') : errText(r);
    });
    $('keys-btn').addEventListener('click', async () => {
      const r = await api('/api/keys', {});
      $('adderr').textContent = r.ok ? '' : errText(r);
      $('keys-msg').textContent = r.ok ? t('keysSent') : '';
    });
    $('interval-min').addEventListener('change', async e => {
      const r = await api('/api/settings', { intervalMinutes: Number(e.target.value) });
      $('interval-msg').textContent = r.ok ? t('saved') : errText(r);
    });
    await load();
    const m = /^#share=(trac1[0-9a-z]{6,})$/.exec(location.hash);
    if (m) openShare(m[1]);
    const v = /^#v=(trac1[0-9a-z]{6,})$/.exec(location.hash);
    if (v) select(v[1], true);
    setInterval(load, 30_000);
  });
})();
