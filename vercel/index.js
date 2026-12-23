// Vercel entry point. Vercel has no Docker daemon, so the panel runs in demo mode here: sample apps and simulated containers.
// What people change (settings, logins, themes, users, drafts, job logs) is kept in a private Blob store, see state.js.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeState, blobStore } from './state.js';
import { cleanHosted } from '../lib/hosted.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
env.DEMO = '1';
env.DATA_DIR ||= '/tmp/devx-fleet';
env.APPS_DIR ||= '/tmp/devx-apps';
env.APPS_JSON ||= path.join(root, 'apps.demo.json');
env.AUTO_BACKUP ||= '0';
env.NO_DOCKER = '1';
env.AI_GATEWAY ||= '1';
env.GITHUB_PUBLIC ||= env.VERCEL_GIT_REPO_OWNER || ''; // whose public repos to offer until a GitHub App is connected
const gitBin = path.join(root, 'git/bin'); // packed by scripts/vercel-build.mjs
if (fs.existsSync(gitBin)) env.PATH = `${gitBin}${path.delimiter}${env.PATH || ''}`;
if (env.AWS_LAMBDA_FUNCTION_NAME) env.HOME = '/tmp';
const dir = env.DATA_DIR;
env.JOB_DIR ||= path.join(dir, 'jobs');
const at = (f) => path.join(dir, f);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const hasStore = () => !!(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID || env.STATE_STORE);

let cur = null; let boot = null; let lastKept = Date.now();
let reloads = 0; let demo = null; let jobsPending = () => false;
let state = null; let storage = 'off'; let active = 0; let syncing = null; let checked = 0; let saving = Promise.resolve();

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(at(f), 'utf8')); } catch { return null; } };
const writeJson = (f, o) => fs.writeFileSync(at(f), JSON.stringify(o), { mode: 0o600 });
const DEMO_PARTS = ['fleet', 'tables', 'docs'];
const demoToDisk = () => writeJson('demo.json', Object.fromEntries(DEMO_PARTS.map((k) => [k, demo[k].snapshot()])));
const demoFromDisk = () => { const j = readJson('demo.json'); if (j) DEMO_PARTS.forEach((k) => demo[k].restore(j[k])); };

/** First run: skip the checklist (it installs things on a real server) and switch on the optional Orbit features for the sample apps. */
function seed() {
  if (!fs.existsSync(at('setup.json'))) writeJson('setup.json', { done: true, by: 'vercel', at: Date.now() });
  if (!fs.existsSync(at('settings.json'))) {
    const on = Object.fromEntries(['debt', 'dna', 'proving', 'ghosts', 'universes', 'revenue', 'mirror', 'brain', 'gift', 'talk', 'rooms', 'orbit'].map((k) => [k, true]));
    const { apps } = JSON.parse(fs.readFileSync(env.APPS_JSON, 'utf8'));
    writeJson('settings.json', { autoPull: {}, orbitApps: Object.fromEntries(apps.map((a) => [a.id, on])) });
  }
}
/** Live projects to watch, from LIVE_APPS: a JSON list of { id, name, url, repo }. Only used until the list is saved; after that it is edited in the panel. */
function seedLive() {
  if (!env.LIVE_APPS) return false;
  if (fs.existsSync(at('projects.json'))) return fixAddresses();
  const taken = new Set(JSON.parse(fs.readFileSync(env.APPS_JSON, 'utf8')).apps.map((a) => a.id)); const out = [];
  try { for (const x of JSON.parse(env.LIVE_APPS)) { try { const a = cleanHosted(x, (id) => taken.has(id)); taken.add(a.id); out.push(a); } catch (e) { console.warn(`LIVE_APPS: ${x?.name || 'entry'} skipped: ${e.message}`); } } } catch { console.error('LIVE_APPS is not valid JSON'); return false; }
  writeJson('projects.json', out); return true;
}
/** A corrected address in LIVE_APPS reaches the saved list. Projects removed in the panel stay removed. */
function fixAddresses() {
  let want; try { want = new Map(JSON.parse(env.LIVE_APPS).map((x) => [x.id, x])); } catch { console.error('LIVE_APPS is not valid JSON'); return; }
  const list = readJson('projects.json'); if (!Array.isArray(list)) return; let n = 0;
  const next = list.map((a) => {
    const x = a.hosted && want.get(a.id); if (!x) return a;
    try { const c = cleanHosted(x); if (c.urls[0].url === a.urls?.[0]?.url && c.urls[0].path === a.urls[0].path) return a; n++; return { ...a, urls: c.urls, tagline: c.tagline }; } catch { return a; }
  });
  if (n) { writeJson('projects.json', next); console.log(`${n} project address(es) updated from LIVE_APPS`); }
  return n > 0;
}
/** Saved accounts outlive a deploy. If INIT_PASSWORD was changed in Vercel since, that new password wins for the first admin. */
function applyPassword(users) {
  const mark = crypto.createHmac('sha256', env.SESSION_SECRET).update(env.INIT_PASSWORD).digest('hex');
  const was = readJson('seed.json')?.mark;
  if (was === mark) return;
  if (was) users.setPassword((env.INIT_USERS || 'admin').split(',')[0].trim().toLowerCase(), env.INIT_PASSWORD);
  writeJson('seed.json', { mark });
}

async function load() {
  demoFromDisk();
  const m = await import(`../server.js?r=${reloads++}`);
  applyPassword(m.users);
  await m.monitor.tick();
  cur = m;
}

const start = () => (boot ||= (async () => {
  // No fallback password: a public panel must never start with the one printed in the README.
  for (const k of ['INIT_PASSWORD', 'SESSION_SECRET']) if (!env[k]) throw new Error(`Set ${k} in the Vercel project settings, then redeploy.`);
  fs.mkdirSync(dir, { recursive: true });
  const [{ docker }, { demoTables }, { demoDocs }, jobs] = await Promise.all([import('../lib/docker.js'), import('../lib/dbx.js'), import('../lib/mongox.js'), import('../lib/jobs.js')]);
  demo = { fleet: docker, tables: demoTables, docs: demoDocs }; jobsPending = jobs.jobsPending;
  let restored = false;
  if (hasStore()) {
    try {
      const store = env.STATE_STORE ? (await import(env.STATE_STORE)).default : await blobStore(`state/${env.VERCEL_ENV || 'local'}.json.gz`);
      state = makeState({ dir, store });
      const apply = await state.fetch(); apply?.(); restored = !!apply; storage = 'ok';
    } catch (e) { state = null; storage = 'error'; console.error('saved data not loaded:', e.name, e.message); }
  }
  if (restored) { await load(); state.settle(); } // reading back what was saved is not a change
  seed(); const listChanged = seedLive();
  if (!restored || listChanged) { cur?.stop(); await load(); }
  if (state) await save(); // keeps anything seeded just now
  later(selfCheck());
})().catch((e) => { boot = null; throw e; }));

/** One line in the Vercel logs that says which outside parts work. No secrets, no repo contents. */
async function selfCheck() {
  const t = (p, ms = 25000) => Promise.race([p, sleep(ms).then(() => { throw new Error('timeout'); })]).catch((e) => `failed: ${e.message}`);
  const { github, publicGit, registry, llm } = cur; const live = registry.apps.filter((a) => a.hosted); const repo = live.find((a) => a.repo)?.repo;
  const [repos, tree, model] = await Promise.all([t(github.repos().then((r) => `${r.length} repos`)), repo ? t(publicGit.tree(repo).then((r) => `${r.files.length} files`)) : 'no repo', llm.configured() ? t(llm.chat([{ role: 'user', content: 'Reply with the word ok.' }], { maxTokens: 60, timeout: 20000 }).then(() => 'answers')) : 'not connected']);
  const preview = await t(Promise.all(live.map(async (x) => { try { const r = await fetch(x.urls[0].url, { signal: AbortSignal.timeout(75000) }); return [x.id, r.status, /<html|<!doctype/i.test(await r.text())]; } catch (e) { return [x.id, e.name, false]; } })).then((l) => ({ ready: l.filter(([, st, h]) => st === 200 && h).length, not: l.filter(([, st, h]) => st !== 200 || !h).map(([id, st]) => `${id} ${st}`) })), 80000);
  const one = live.find((x) => x.repo); const code = one ? await t(publicGit.checkout(one.repo, `${one.path}-check`, process.env.GITHUB_TOKEN || '').then((free) => { free(); return 'ok'; })) : 'no repo';
  console.log('self-check', JSON.stringify({ preview, code, storage, saved: !!state?.version, live: live.length, up: live.filter((a) => cur.monitor.status[a.id] === 'healthy').length, repos, tree, ai: model }));
}

/** Pick up changes saved by another copy of the app. */
const sync = () => (syncing ||= (async () => {
  try {
    const apply = await state.fetch(); storage = 'ok';
    if (!apply || active || cur.working()) return;
    cur.stop(); apply(); await load(); state.settle();
  } catch (e) { storage = 'error'; console.error('saved data not refreshed:', e.name, e.message); } finally { syncing = null; }
})());

const save = () => (saving = saving.then(async () => {
  if (!state) return;
  try { cur.monitor.save(); demoToDisk(); const merged = await state.save(); storage = 'ok'; if (merged) { cur.stop(); await load(); state.settle(); } } catch (e) { storage = 'error'; console.error('changes not saved:', e.name, e.message); }
}));

const jobsDone = async (ms) => { const end = Date.now() + ms; while (jobsPending() && Date.now() < end) await sleep(100); };
const allDone = async (ms) => { const end = Date.now() + ms; while ((jobsPending() || cur.working()) && Date.now() < end) await sleep(300); };
/** Keep this copy running after the reply, so longer jobs can finish. */
const later = (p) => { const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.(); if (ctx?.waitUntil) ctx.waitUntil(p); };

/** Hold back the end of a reply until the change behind it is saved, and tell the browser which version it has seen. */
function saveBeforeReply(req, res) {
  active++;
  const end = res.end.bind(res); let left = false;
  const leave = () => { if (!left) { left = true; active--; } };
  res.end = (...args) => {
    (async () => {
      await jobsDone(8000); await save();
      if (jobsPending() || cur.working()) later(allDone(240000).then(save));
      if (state && !res.headersSent) {
        const had = res.getHeader('Set-Cookie'); const mine = `dc_v=${state.version}; Path=/; HttpOnly; Secure; SameSite=Strict`;
        res.setHeader('Set-Cookie', [...(had ? [had].flat() : []), mine]);
      }
    })().catch((e) => console.error(e.message)).finally(() => { leave(); end(...args); });
    return res;
  };
  res.on('close', leave);
}

export default async function handler(req, res) {
  try {
    if (req.headers['x-vercel-oidc-token']) env.AI_GATEWAY_OIDC = req.headers['x-vercel-oidc-token']; // short-lived, refreshed on every request
    await start();
    if (syncing) await syncing;
    const url = req.url.split('?')[0];
    if (url === '/healthz') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ok: true, lastTick: cur.monitor.lastTick, storage, saved: state?.version || null })); }
    if (state) {
      const seen = +(/(?:^|;\s*)dc_v=(\d+)/.exec(req.headers.cookie || '')?.[1] || 0);
      const watching = /^\/api\/v1\/(autopilot|reviews)(\/|$)/.test(url) && Date.now() - checked > 10000; // a scan may be running in another copy
      const writes = url.startsWith('/cron/') || url.startsWith('/ack/') || url.startsWith('/tg/') || url.startsWith('/api/v1/voice/'); // watch, acknowledge and team chat must see the latest alerts, or two copies could both wake people
      if (writes || (req.method === 'GET' && (watching || url === '/api/v1/session'))) { checked = Date.now(); await sync(); } else if (seen > state.version) await sync(); // newer data exists, or a page was just opened
    }
    // Timers pause while a copy is idle, so refresh before answering if the last sample is old.
    if (Date.now() - cur.monitor.lastTick > 20000) await cur.monitor.tick();
    if (cur.monitor.pending.size) later(Promise.allSettled([...cur.monitor.pending]).then(save)); // alerts finish after the reply, then are saved so no other copy repeats them
    if (state && Date.now() - lastKept > 600000 && cur.monitor.lastTick > lastKept) { lastKept = Date.now(); later(save()); } // uptime history and incidents outlive this copy
    if ((!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !url.startsWith('/preview/')) || url.startsWith('/cron/') || url.startsWith('/ack/') || url.startsWith('/tg/') || url.startsWith('/api/v1/voice/')) saveBeforeReply(req, res);
    cur.app.handle(req, res);
  } catch (e) {
    console.error('startup failed:', e.message);
    res.statusCode = 503; res.setHeader('Content-Type', 'text/plain'); res.end('DevX Harbor is not configured yet. Check the deployment logs.');
  }
}
