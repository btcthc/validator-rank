#!/usr/bin/env node
// validator-rank: ranking of Trac mainnet validators (read-only).
// Commands: start | stop | status | health | once | holders [cancel] | add <address> [name] | remove <address> | mcp
//           [--data DIR] [--port N]
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const command = args[0];
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const data = resolve(opt('--data') ?? process.env.VRANK_DATA ?? join(homedir(), '.validator-rank'));
const positional = args.slice(1).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] ?? '').startsWith('--'));
const out = value => process.stdout.write(JSON.stringify(value, null, 1) + '\n');

const { daemonRunning } = await import('../src/proc.mjs');
const { runDaemon, runPass } = await import('../src/daemon.mjs');
switch (command) {
  case 'start': {
    const run = await daemonRunning(data);
    if (run) { out({ running: true, already: true, url: run.url }); break; }
    await runDaemon(data, { port: opt('--port') ? Number(opt('--port')) : undefined });
    break;
  }
  case 'stop': {
    const run = await daemonRunning(data);
    if (run) {
      try { process.kill(run.pid, 'SIGTERM'); } catch {}
      for (let n = 0; n < 50 && await daemonRunning(data); n++) await new Promise(r => setTimeout(r, 100));
    }
    const still = !!(await daemonRunning(data));
    out({ running: still });
    process.exitCode = still ? 1 : 0;
    break;
  }
  case 'status':
  case 'health': {
    const run = await daemonRunning(data);
    const { statusOf } = await import('../src/status.mjs');
    out(statusOf(data, { running: !!run, port: run?.port ?? null }));
    break;
  }
  case 'once': {
    const s = await runPass(data);
    const { rows, ...rest } = s;
    out({ ...rest, rows: rows.length });
    break;
  }
  case 'holders': {
    const { requestHolders } = await import('../src/holders.mjs');
    out(requestHolders(data, positional[0] === 'cancel' ? 'cancel' : 'start'));
    break;
  }
  case 'add':
  case 'remove': {
    const { addWatch, removeWatch } = await import('../src/watchlist.mjs');
    const r = command === 'add' ? addWatch(data, positional[0], positional.slice(1).join(' ') || undefined) : removeWatch(data, positional[0]);
    out(r);
    process.exitCode = r.ok ? 0 : 1;
    break;
  }
  case 'mcp': {
    const { startMcp } = await import('../src/mcp.mjs');
    await startMcp(data);
    break;
  }
  default:
    process.stderr.write('Usage: validator-rank start|stop|status|health|once|holders [cancel]|add ADDRESS [NAME]|remove ADDRESS|mcp [--data DIR] [--port N]\n');
    process.exitCode = 2;
}
