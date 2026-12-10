// MCP tools for agents (prefix vrank_ in AgentHub). They read the collector's files; none makes a network request,
// signs or moves anything. vrank_watch changes only this app's own list of my validators.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { checkAddress, explorerLink } from './address.mjs';
import { VERSION } from './explorer.mjs';
import { requestHolders } from './holders.mjs';
import { loadState, rowView, statusOf, tableRows } from './status.mjs';
import { files, readJson } from './store.mjs';
import { addWatch, addWatchMany, loadWatch, removeWatch } from './watchlist.mjs';
import { APP_NAME } from './brand.mjs';

const json = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
const fail = value => ({ ...json({ ok: false, ...value }), isError: true });

export const HOW = 'Validations are counted from the public records of the Trac mainnet explorer (field va: who validated each record) '
  + 'over the last 24 h and 7 days. Place = 1 + the number of validators with more validations (equal counts share a place). '
  + 'The table has every validator that validated in the 7 days, the watched ones, and license holders found by the holders scan. '
  + 'placeChange24h/7d: places gained since a day ago (positive = up). A day without downtime: every 4-hour UTC block of the day has a validation. '
  + 'Badges: top10w (place over 7 days 10 or better), clean7 (7+ days without downtime), climb20 (place over 24 h 20+ better than a week ago), '
  + 'newcomer (first validation in the last 7 days). Alerts for my validators: silent longer than usual for it; place over 24 h fell sharply in a day.';

export function buildServer(data) {
  const server = new McpServer({ name: 'validator-rank', title: APP_NAME, version: VERSION });

  server.registerTool('status', {
    description: 'Trac mainnet validator ranking, overview: my validators (watched list) with places over 24 h and 7 days, '
      + 'validations, share, last validation, license, balance in TRAC and a level (ok, warn = silent longer than usual for it, '
      + 'bad = far longer, info, unknown) with the reason and the alert limits; the network (validators, active, median '
      + 'validations, licenses seen, leader); data freshness (stale is true when the explorer data is older than 30 min; '
      + 'coverHours of 168 while the first week fills); the holders scan; recent alerts. Read-only, refreshed every 5–10 min. '
      + 'scanHolders: true starts the on-demand scan of every holder (finds silent license holders; thousands of gentle requests, about 2 h).',
    inputSchema: {
      scanHolders: z.boolean().optional().describe('true: start (or resume) the scan of all holders to find silent license holders. Runs in the background, about 2 h.'),
    },
  }, async ({ scanHolders }) => {
    if (scanHolders) requestHolders(data, 'start');
    const { panels, events, ...s } = statusOf(data, { lang: 'en' });
    return json({ ...s, events: events.slice(0, 10), how: HOW });
  });

  server.registerTool('table', {
    description: 'The ranking table of Trac mainnet validators: place, validations and share over 24 h and 7 days, last '
      + 'validation, license, balance in TRAC; my validators are marked (mine: their name). Sorted by period; filter by a '
      + 'search text (part of an address, a name, or a license number) or mine only. Returns total and the rows asked for.',
    inputSchema: {
      period: z.enum(['24h', '7d']).optional().describe('Rank by validations over 24h (default) or 7d.'),
      limit: z.number().int().min(1).max(500).optional().describe('How many rows, 1 to 500 (default 25).'),
      offset: z.number().int().min(0).optional().describe('Skip this many rows first (default 0), for paging.'),
      search: z.string().max(120).optional().describe('Filter: part of a trac1 address, a name of mine, or a license number like 129.'),
      mine: z.boolean().optional().describe('true: only my validators.'),
    },
  }, async ({ period, limit, offset, search, mine }) => {
    const s = loadState(data);
    if (!s) return json({ ok: true, waiting: true, note: 'The first pass has not finished yet; ask again in a few minutes.' });
    const rows = tableRows(s, { period, search, mine });
    const now = Date.now();
    return json({ ok: true, period: period ?? '24h', total: rows.length, validators: s.network.validators, dataAt: new Date(s.dataAt ?? s.updated).toISOString(),
      coverHours: Math.round((s.network.coverHours ?? 0) * 10) / 10, rows: rows.slice(offset ?? 0, (offset ?? 0) + (limit ?? 25)).map(r => rowView(r, now)), how: HOW });
  });

  server.registerTool('validator', {
    description: 'One Trac mainnet validator by address: places and validations over 24 h and 7 days, share, last validation, '
      + 'license, balance, whether it is mine, the level and alert limits (for mine), and validations per hour over the last 7 days '
      + '(168 numbers, oldest first, the last one is the current hour) for a chart. Not in the table: says so.',
    inputSchema: { address: z.string().describe('A Trac mainnet address, trac1… (public; no key needed).') },
  }, async ({ address }) => {
    const c = checkAddress(address);
    if (!c.ok) return fail({ error: c.error });
    const s = loadState(data);
    if (!s) return json({ ok: true, waiting: true, note: 'The first pass has not finished yet; ask again in a few minutes.' });
    const r = s.rows.find(x => x.address === c.address);
    const h = readJson(files(data).hours, null);
    const j = s.mine?.find(m => m.address === c.address) ?? null;
    if (!r) return json({ ok: true, found: false, address: c.address, explorer: explorerLink(c.address),
      note: 'Not in the table: no validation in the last 7 days and not a license holder known to the app (run vrank_status {scanHolders: true} to find silent ones).' });
    return json({ ok: true, found: true, ...rowView(r), of: s.network.validators, explorer: explorerLink(c.address),
      judgement: j && { level: j.level, key: j.key, params: j.params, limits: j.limits },
      hourly: h?.by?.[c.address] ? { start: new Date(h.start).toISOString(), stepMinutes: 60, counts: h.by[c.address] } : null });
  });

  server.registerTool('watch', {
    description: 'My validators: list them, add one (with a short name) or remove one. My validators are highlighted on the '
      + 'page and in the tables, and an alert is raised when one is silent longer than usual for it. Up to 50. Only this app\'s '
      + 'own list changes; nothing on the network.',
    inputSchema: {
      action: z.enum(['list', 'add', 'remove']).optional().describe('list (default without an address), add (default with an address) or remove.'),
      address: z.string().optional().describe('A Trac mainnet address, trac1….'),
      label: z.string().optional().describe('Short name shown on the page, e.g. "node 1". At most 40 characters.'),
      addresses: z.array(z.string()).max(50).optional().describe('add: several trac1… addresses at once (names are given automatically).'),
    },
  }, async ({ action, address, label, addresses }) => {
    const act = action ?? (address || addresses?.length ? 'add' : 'list');
    if (act === 'list') return json({ ok: true, mine: loadWatch(data) });
    if (act === 'add' && addresses?.length) { const r = addWatchMany(data, [...addresses, ...(address ? [address] : [])]); return r.ok ? json({ ...r, mine: loadWatch(data) }) : fail(r); }
    if (!address) return fail({ error: 'Give the address.' });
    const r = act === 'add' ? addWatch(data, address, label) : removeWatch(data, address);
    return r.ok ? json({ ...r, mine: loadWatch(data) }) : fail(r);
  });

  server.registerTool('watch_from_keys', {
    description: 'Add my Trac mainnet validators from the wallets in AgentHub Keys (the person pressed "From AgentHub Keys" on the '
      + 'page). Returns the steps: read the public addresses with hub_keys, keep the trac1… ones (not testtrac1…), show them to the '
      + 'person and add only the ones the person confirms with vrank_watch {addresses}. Changes nothing by itself.',
    inputSchema: {},
  }, async () => json({ ok: true, mine: loadWatch(data), steps: [
    'Call hub_keys. Use only the public addresses it shows (keys[].public.address); never ask for or read a key file.',
    'Keep addresses that start with trac1 (Trac mainnet). Skip testtrac1… (testnet) and the ones already in "mine".',
    'Show the person the addresses with the app and key they come from, and ask which of them run a validator.',
    'Call vrank_watch with { action: "add", addresses: [the confirmed ones] }; then vrank_status shows their places.',
    'If there is no trac1 address, tell the person and suggest adding the validator address by hand on the page.',
  ] }));

  return server;
}

export async function startMcp(data) {
  await buildServer(data).connect(new StdioServerTransport());
}
