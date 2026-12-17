// Long-running operations (redeploy, backup) with replayable output for SSE.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const jobs = new Map();
// Optional: keep finished job logs on disk, so another copy of the app (or a restart) can still show them.
const DIR = process.env.JOB_DIR || '';
const KEEP = 30;
function store(job) {
  if (!DIR) return;
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const { id, kind, appId, startedAt, lines, code } = job;
    fs.writeFileSync(path.join(DIR, `${id}.json`), JSON.stringify({ id, kind, appId, startedAt, lines, code, done: true }), { mode: 0o600 });
    const old = fs.readdirSync(DIR).map((f) => ({ f, t: fs.statSync(path.join(DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t).slice(KEEP);
    old.forEach(({ f }) => fs.rmSync(path.join(DIR, f), { force: true }));
  } catch (e) { console.error('job log not stored:', e.message); }
}
function restore(id) {
  if (!DIR || !/^[0-9a-f]{12}$/.test(String(id))) return undefined;
  try { return { ...JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), 'utf8')), subs: new Set() }; } catch { return undefined; }
}

export function createJob(kind, appId, runner) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, kind, appId, startedAt: Date.now(), lines: [], subs: new Set(), done: false, code: null };
  const log = (text) => {
    for (const l of String(text).replace(/\r/g, '\n').split('\n')) {
      if (!l) continue;
      job.lines.push(l);
      if (job.lines.length > 3000) job.lines.shift();
      job.subs.forEach((fn) => fn({ line: l }));
    }
  };
  jobs.set(id, job);
  (async () => {
    try { job.code = await runner(log); }
    catch (e) { log(`error: ${e.message}`); job.code = 1; }
    job.done = true; store(job);
    job.subs.forEach((fn) => fn({ done: true, code: job.code }));
    setTimeout(() => jobs.delete(id), 30 * 60e3).unref?.();
  })();
  return job;
}

export const getJob = (id) => jobs.get(id) || restore(id);
export const jobsPending = () => [...jobs.values()].some((j) => !j.done);
export const runningJob = (kind, appId) => [...jobs.values()].find((j) => j.kind === kind && j.appId === appId && !j.done);
