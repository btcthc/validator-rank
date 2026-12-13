// AgentHub notifications (AgentHub 0.2.43+ app API). When AgentHub starts the app it passes AGENTHUB_APP_API
// (http://127.0.0.1:<port>/app-api/v1, loopback only) and AGENTHUB_APP_TOKEN. Open alerts go to POST /alerts (the hub
// shows them on its page, as system notifications and in Telegram, as the person set it up); when the condition is
// gone, POST /alerts/clear. Started without AgentHub, this module does nothing.
// What was sent is kept in hub-alerts.json, so every alert is sent once and cleared once; a failed call is tried again
// on the next pass. The hub allows 20 alerts an hour per app.
import { files, readJson, writeJson } from './store.mjs';

/**
 * Origins of the AgentHub page (AGENT_HUB_ORIGIN, or the origin of AGENTHUB_APP_API), in both loopback spellings, for
 * the page's frame-ancestors: the hub shows this page in a frame. Empty when started without AgentHub.
 */
export function hubOrigins(env = process.env) {
  const out = new Set();
  for (const raw of [env.AGENT_HUB_ORIGIN, env.AGENTHUB_APP_API]) {
    const u = raw ? URL.parse(String(raw)) : null;
    if (!u || u.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) || !u.port) continue;
    for (const host of ['127.0.0.1', 'localhost']) out.add(`http://${host}:${u.port}`);
  }
  return [...out];
}

export function hubApi(env = process.env) {
  const url = String(env.AGENTHUB_APP_API ?? '');
  const token = String(env.AGENTHUB_APP_TOKEN ?? '');
  if (!token || !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}\/app-api\/v1$/.test(url)) return null;
  return {
    async call(path, body) {
      const r = await fetch(url + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const text = (await r.text()).slice(0, 4096);
      if (!r.ok) throw Object.assign(new Error(`AgentHub answered ${r.status}`), { status: r.status, body: text });
      return text ? JSON.parse(text) : {};
    },
  };
}

/** wanted: [{ key, level: 'warn'|'alarm', title, text }] — the alerts that should be open now. */
export async function syncHubAlerts(data, wanted, { api = hubApi(), log = () => {}, enabled = true } = {}) {
  if (!api) return { available: false };
  const f = files(data);
  const state = readJson(f.hubAlerts, { sent: {} }) ?? { sent: {} };
  const sent = state.sent ?? {};
  const want = enabled ? wanted : [];
  let raised = 0, cleared = 0, error = null;
  try {
    for (const a of want) {
      const was = sent[a.key];
      if (was && was.level === a.level && was.title === a.title) continue;
      await api.call('/alerts', { level: a.level, key: a.key, title: a.title, text: a.text, path: '/' });
      sent[a.key] = { level: a.level, title: a.title, at: Date.now() }; raised++;
    }
    for (const key of Object.keys(sent)) {
      if (want.some(a => a.key === key)) continue;
      await api.call('/alerts/clear', { key });
      delete sent[key]; cleared++;
    }
  } catch (e) {
    error = e.status ? `HTTP ${e.status}` : e.message;
    log(`AgentHub alerts: ${error}; trying again next pass`);
  }
  writeJson(f.hubAlerts, { sent, at: Date.now(), error });
  return { available: true, raised, cleared, error, open: Object.keys(sent).length };
}

/** Ask the person's agent (AgentHub inbox) to add my validators from the wallets in AgentHub Keys. */
export async function keysTask({ api = hubApi() } = {}) {
  if (!api) return { ok: false, code: 'noHub', params: {}, error: 'Open this page through AgentHub to use its Keys.' };
  try {
    const r = await api.call('/tasks', { title: 'Add my Trac validators from AgentHub Keys', tool: 'watch_from_keys', args: {} });
    return { ok: true, id: r?.id ?? null };
  } catch (e) { return e.status === 429 ? { ok: false, code: 'tooMany', params: {}, error: 'Too many requests; try again in an hour.' }
    : { ok: false, code: 'hubRefused', params: { msg: String(e.message).slice(0, 80) }, error: `AgentHub did not take the task (${e.message}).` }; }
}
