// MCP tools for agents (prefix vrank_ in AgentHub). They read the collector's files; none makes a network request,
// signs or moves anything. vrank_watch changes only this app's own list of my validators.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { checkAddress, explorerLink } from './address.mjs';
import { VERSION } from './explorer.mjs';
import { daemonRunning } from './proc.mjs';
import { groupsView, loadState, rowView, statusOf, tableRows } from './status.mjs';
import { loadClaims, makeChallenge, removeClaim, verifyClaim } from './claims.mjs';
import { nickname } from './nickname.mjs';
import { files, readJson } from './store.mjs';
import { addWatch, addWatchMany, isLicense, loadSettings, loadWatch, removeWatch } from './watchlist.mjs';
import { licenseLookup } from './server.mjs';
import { APP_NAME } from './brand.mjs';

const json = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value });
const fail = value => ({ ...json({ ok: false, ...value }), isError: true });

export const HOW = 'Validations are counted from the public records of the Trac mainnet explorer (field va: who validated each record) '
  + 'over the last 24 h and 7 days. Place = 1 + the number of validators with more validations (equal counts share a place). '
  + 'The table has every validator that validated in the 7 days, the watched ones, and license holders found by the holders scan (CLI only). '
  + 'placeChange24h/7d: places gained since a day ago (positive = up). A day without downtime: every 4-hour UTC block of the day has a validation. '
  + 'Badges: top10w (place over 7 days 10 or better), clean7 (7+ days without downtime), climb20 (place over 24 h 20+ better than a week ago), '
  + 'newcomer (first validation in the last 7 days), veteran (first record on the network 60+ days ago and 7+ days without downtime); '
  + 'tags = badges plus silent (no validation in 24 h). Alerts for my validators: silent longer than usual for it; place over 24 h fell sharply in a day; '
  + 'role lost (validator, then not a validator on two reads 25+ min apart: alarm; the owner re-adds it with /add_writer); balance under 0.5 TNK (warn) or 0.33 TNK (alarm). '
  + 'activeBlocks.d7: share of the complete 4-hour UTC blocks of the window with at least one validation (d30 once 30 days of history exist); '
  + 'networkPercentile: share of active validators at or below it; chanceEmptyBlock: probability a block is empty by chance at its pace (e^-λ). '
  + 'estimatedEarningsTnk: an estimate from the fees of the records it validated (type 12: 0.015 TNK; transfers and Add/RemoveWriter: 0.0225 TNK), '
  + 'assuming it did not deploy the subnet; not a balance. Balances are in TNK. '
  + 'Identity: nickname (two words from a hash of the address, the same everywhere), verifiedName (a signed name: proven by an ed25519 signature of the '
  + 'validator key over a TracRank challenge), group (probably one owner, off by default: validators that received TNK from the same wallet; a hint, not proof).';

export const SIGN_HOW = 'Sign the exact text (UTF-8 bytes, with its line breaks) with the validator wallet\'s ed25519 secret key, '
  + 'for example with trac-crypto-api: sign(Buffer.from(text, "utf8"), secretKey).toString("hex"). Send back only the signature.';

export function buildServer(data) {
  const server = new McpServer({ name: 'validator-rank', title: APP_NAME, version: VERSION });

  server.registerTool('status', {
    description: 'Trac mainnet validator ranking, overview: my validators (watched list) with places over 24 h and 7 days, '
      + 'validations, share, last validation, license, balance in TNK, active 4-hour blocks, estimated earnings, and a level (ok, '
      + 'warn = silent longer than usual for it or low balance, bad = far longer, role lost or very low balance, info, unknown) with the reason and the alert limits; '
      + 'the network (validators, active in the last hour, 24 h and 7 days, median validations, licenses seen, leader, incident); data freshness '
      + '(stale is true when the explorer data is older than 30 min; coverHours of 168 while the first week fills); url of the page; recent alerts. '
      + 'Read-only, refreshed every 5–10 min.',
    inputSchema: {},
  }, async () => {
    const run = await daemonRunning(data);
    const { panels, events, ...s } = statusOf(data, { lang: 'en', running: !!run, port: run?.port ?? null });
    return json({ ...s, events: events.slice(0, 10), how: HOW });
  });

  server.registerTool('table', {
    description: 'The ranking table of Trac mainnet validators: place, validations and share over 24 h and 7 days, last '
      + 'validation, license, balance in TNK, active 4-hour blocks, estimated earnings; my validators are marked (mine: their name). Sorted by period; filter by a '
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
      + 'license, balance in TNK, active 4-hour blocks with the network percentile, estimated earnings (24 h, 7 d, 30 d), whether it is mine, '
      + 'the level, role and balance alerts and alert limits (for mine), and validations per hour over the last 7 days '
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
    if (!r) return json({ ok: true, found: false, address: c.address, nickname: nickname(c.address), explorer: explorerLink(c.address),
      note: 'Not in the table: no validation in the last 7 days and not a license holder known to the app (the owner can run "validator-rank holders" on the command line to find silent ones).' });
    return json({ ok: true, found: true, ...rowView(r), of: s.network.validators, explorer: explorerLink(c.address),
      judgement: j && { level: j.level, key: j.key, params: j.params, limits: j.limits },
      role: s.roleAlerts?.find(x => x.address === c.address) ?? null, balanceAlert: s.balanceAlerts?.find(x => x.address === c.address) ?? null,
      ownerGroup: r.group ? groupsView(s, { id: r.group }).groups[0] ?? null : null,
      hourly: h?.by?.[c.address] ? { start: new Date(h.start).toISOString(), stepMinutes: 60, counts: h.by[c.address] } : null });
  });

  server.registerTool('groups', {
    description: 'Probable owner groups of Trac mainnet validators (off by default; the owner turns them on on the page): validators that received TNK from the same wallet (or from one '
      + 'another) are shown as "operator <nickname of that wallet>: N validators", with the wallet and the validators it funded as the '
      + 'reason. A hint, not proof. Wallets that funded more than 10 validators (exchanges, distributors) are listed apart and not used. '
      + 'Filled in the background (a few validators every pass); scanned / of tells how far.',
    inputSchema: { address: z.string().optional().describe('Only the group of this trac1… validator.') },
  }, async ({ address }) => {
    const s = loadState(data);
    if (!s) return json({ ok: true, waiting: true, note: 'The first pass has not finished yet; ask again in a few minutes.' });
    if (!loadSettings(data).groups) return json({ ok: true, enabled: false, groups: [], note: 'Owner groups are off. The owner can turn them on on the page (they read about 3 explorer requests per validator, once).' });
    if (address) {
      const c = checkAddress(address);
      if (!c.ok) return fail({ error: c.error });
      const r = s.rows.find(x => x.address === c.address);
      return json({ ok: true, address: c.address, nickname: nickname(c.address), ...(r?.group ? groupsView(s, { id: r.group }) : { groups: [], note: 'Not in a group (or its funding is not read yet).' }) });
    }
    return json({ ok: true, ...groupsView(s) });
  });

  server.registerTool('claim', {
    description: 'Signed validator names (with a check mark). action "challenge" {address, name}: returns the exact text the '
      + 'validator\'s owner must sign with the validator\'s own Trac key (ed25519, the same key as the address; valid 7 days). '
      + 'action "verify" {address, signature, message?}: checks the signature (hex or base64) against the public key inside the address and '
      + 'keeps the name; message is needed only for a text made by another TracRank. "list": verified names. "remove" {address}. '
      + 'Never ask for or read a key: the owner signs on their own machine and sends only the signature.',
    inputSchema: {
      action: z.enum(['challenge', 'verify', 'list', 'remove']).describe('What to do.'),
      address: z.string().optional().describe('The validator address, trac1….'),
      name: z.string().max(40).optional().describe('challenge: the name to show, 2–32 characters.'),
      signature: z.string().max(200).optional().describe('verify: the signature, 128 hex characters or base64.'),
      message: z.string().max(1000).optional().describe('verify: the full signed text, only if it was made by another TracRank.'),
    },
  }, async ({ action, address, name, signature, message }) => {
    if (action === 'list') return json({ ok: true, names: Object.entries(loadClaims(data).names).map(([a, x]) => ({ address: a, name: x.name, at: new Date(x.at).toISOString() })),
      pending: Object.entries(loadClaims(data).pending).map(([a, x]) => ({ address: a, name: x.name, date: x.date })) });
    if (!address) return fail({ error: 'Give the address.' });
    const r = action === 'challenge' ? makeChallenge(data, address, name)
      : action === 'verify' ? verifyClaim(data, address, signature, { message: message || null }) : removeClaim(data, address);
    return r.ok ? json(action === 'challenge' ? { ...r, howToSign: SIGN_HOW } : r) : fail(r);
  });

  server.registerTool('watch', {
    description: 'My validators: list them, add one (by trac1… address or license number, with a short name) or remove one. My validators '
      + 'are highlighted on the page and in the tables, and alerts are raised when one is silent longer than usual for it, loses its role '
      + 'or runs low on TNK. Up to 50. Only this app\'s own list changes; nothing on the network.',
    inputSchema: {
      action: z.enum(['list', 'add', 'remove']).optional().describe('list (default without an address), add (default with an address) or remove.'),
      address: z.string().optional().describe('A Trac mainnet address, trac1…, or a license number like 129 (add only; looked up in the table).'),
      label: z.string().optional().describe('Short name shown on the page, e.g. "node 1". At most 40 characters.'),
      addresses: z.array(z.string()).max(50).optional().describe('add: several trac1… addresses at once (names are given automatically).'),
    },
  }, async ({ action, address, label, addresses }) => {
    const act = action ?? (address || addresses?.length ? 'add' : 'list');
    if (act === 'list') return json({ ok: true, mine: loadWatch(data) });
    if (act === 'add' && addresses?.length) { const r = addWatchMany(data, [...addresses, ...(address ? [address] : [])]); return r.ok ? json({ ...r, mine: loadWatch(data) }) : fail(r); }
    if (!address) return fail({ error: 'Give the address.' });
    const r = act === 'add' ? (isLicense(address) ? addWatchMany(data, [address], label, { byLicense: n => licenseLookup(data, n) }) : addWatch(data, address, label)) : removeWatch(data, address);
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
