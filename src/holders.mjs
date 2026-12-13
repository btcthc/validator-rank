// The on-demand scan of every holder: read the holder list, then validator-info of each holder, to find license
// holders that stayed silent (they never show up in the records). Runs only when the owner asks on the command line
// ("validator-rank holders"; thousands of requests, so not on the page or for agents), shares the one request queue with the regular passes, saves its
// progress as it goes and resumes after a restart or an error.
import { files, readJson, writeJson } from './store.mjs';
import { reason } from './explorer.mjs';

export const RETRY_MS = 2 * 60_000;

export const loadJob = data => readJson(files(data).holders, null) ?? { status: 'idle' };

/** Ask the daemon to scan (or stop). Returns the job as it is now. */
export function requestHolders(data, action = 'start', now = Date.now()) {
  const f = files(data);
  const job = loadJob(data);
  if (action === 'cancel') {
    if (job.status === 'running' || job.status === 'requested' || job.status === 'failed') { job.status = 'cancelled'; job.finishedAt = now; writeJson(f.holders, job); }
    return { ok: true, job };
  }
  if (job.status === 'running' || job.status === 'requested') return { ok: true, job, already: true };
  // A stopped or failed scan resumes; a finished one starts over.
  const resume = (job.status === 'cancelled' || job.status === 'failed') && Array.isArray(job.list);
  const next = resume ? { ...job, status: 'requested', requestedAt: now, error: null }
    : { status: 'requested', requestedAt: now, phase: 'list', next: 0, count: null, list: [], i: 0, found: 0, last: job.status === 'done' ? job.result ?? null : null };
  writeJson(f.holders, next);
  return { ok: true, job: next };
}

/**
 * Run the scan until it is done, cancelled (the file says so) or fails. info: the daemon's shared validator-info cache,
 * saveInfo(): writes it. Holders found with a license or the validator role go into it.
 */
export async function runHolders(data, { explorer, info, saveInfo, log = () => {}, now = () => Date.now() }) {
  const f = files(data);
  let job = loadJob(data);
  if (job.status !== 'requested' && job.status !== 'running') return job;
  job = { ...job, status: 'running', startedAt: job.startedAt ?? now() };
  writeJson(f.holders, job);
  const cancelled = () => loadJob(data).status === 'cancelled';
  try {
    if (job.phase === 'list') {
      for (;;) {
        const { list, next, count } = await explorer.holders(job.next);
        job.list.push(...list); job.next = next; job.count = count ?? job.count;
        if (job.list.length % 200 < 20) { if (cancelled()) return loadJob(data); writeJson(f.holders, job); }
        if (list.length < 20 || (job.count && job.next >= job.count)) break;
      }
      job.list = [...new Set(job.list)];
      job.phase = 'info'; job.i = 0; writeJson(f.holders, job);
      log(`holders: ${job.list.length} holders, checking each`);
    }
    while (job.i < job.list.length) {
      const a = job.list[job.i];
      const i = await explorer.info(a);
      if (i.license || i.validator) { info[a] = { at: now(), ...i }; job.found++; }
      job.i++;
      if (job.i % 25 === 0) { if (cancelled()) { saveInfo(); return loadJob(data); } writeJson(f.holders, job); saveInfo(); }
    }
    saveInfo();
    const licensed = job.list.filter(a => info[a]?.license || info[a]?.validator);
    job = { status: 'done', finishedAt: now(), startedAt: job.startedAt, result: { holders: job.list.length, found: licensed.length, licensed } };
    writeJson(f.holders, job);
    log(`holders: done, ${licensed.length} license holders`);
    return job;
  } catch (e) {
    saveInfo();
    job.status = 'failed'; job.error = reason(e); job.failedAt = now();
    writeJson(f.holders, job);
    log(`holders: stopped (${job.error}), resumes in ${RETRY_MS / 60_000} min`);
    return job;
  }
}

/** Progress as the page, panels and tools see it. */
export function jobView(job, { silentOf = () => null } = {}) {
  const total = job.phase === 'list' ? job.count : job.list?.length ?? null;
  const last = job.status === 'done' ? job.result : job.last ?? null;
  return {
    status: job.status, phase: job.phase ?? null,
    listed: job.list?.length ?? null, holders: job.count ?? job.list?.length ?? null,
    done: job.phase === 'info' ? job.i : 0, total, found: job.found ?? null,
    error: job.error ?? null, startedAt: job.startedAt ?? null, finishedAt: job.finishedAt ?? null,
    last: last ? { holders: last.holders, found: last.found, silent: silentOf(last.licensed ?? []) } : null,
  };
}
