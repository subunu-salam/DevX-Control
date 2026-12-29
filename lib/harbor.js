// DevX Harbor: what the watched projects need from you. Everything here comes from real checks, real repos and real
// history: likely causes of an outage, plan limits, a health score, missing settings, client status pages and a daily
// briefing. When something cannot be known (no token, no history yet) it says so instead of guessing a number.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { usedEnvNames } from './envscan.js';

/* ------------------------------------------------------------------ services a project depends on */
// `free` is what tends to happen when a free plan runs out. Only well known behaviour, no figures that change often.
export const PROVIDERS = [
  { id: 'vercel', name: 'Vercel', kind: 'Hosting', usage: 'https://vercel.com/dashboard', free: 'Hobby projects can be paused when a monthly usage limit is reached.' },
  { id: 'render', name: 'Render', kind: 'Hosting', usage: 'https://dashboard.render.com', free: 'Free web services sleep after about 15 minutes without visitors and take up to a minute to wake.' },
  { id: 'turso', name: 'Turso', kind: 'Database', usage: 'https://app.turso.tech', free: 'When the plan quota is used up, reads or writes are blocked until the plan changes or the month resets.', deps: [/^@libsql\//, /^@tursodatabase\//], env: /^TURSO_|LIBSQL/ },
  { id: 'atlas', name: 'MongoDB Atlas', kind: 'Database', usage: 'https://cloud.mongodb.com', free: 'Free clusters have a small storage cap and slow down or refuse writes near it.', deps: [/^mongodb$/, /^mongoose$/], env: /^(MONGO|MONGODB)_?/ },
  { id: 'neon', name: 'Neon', kind: 'Database', usage: 'https://console.neon.tech', free: 'Free projects stop answering when the monthly compute allowance is used up.', deps: [/^@neondatabase\//], env: /NEON/ },
  { id: 'supabase', name: 'Supabase', kind: 'Database', usage: 'https://supabase.com/dashboard', free: 'Free projects are paused after a period without activity.', deps: [/^@supabase\//], env: /^SUPABASE_|_SUPABASE_/ },
  { id: 'upstash', name: 'Upstash', kind: 'Cache', usage: 'https://console.upstash.com', free: 'Requests fail once the free daily or monthly allowance is used.', deps: [/^@upstash\//], env: /^UPSTASH_|^KV_REST/ },
  { id: 'firebase', name: 'Firebase', kind: 'Backend', usage: 'https://console.firebase.google.com', free: 'Spark plan quotas reset daily; calls fail once one is used up.', deps: [/^firebase(-admin)?$/], env: /^FIREBASE_|_FIREBASE_/ },
  { id: 'blob', name: 'Vercel Blob', kind: 'Storage', usage: 'https://vercel.com/dashboard/stores', free: 'Counts toward the Vercel account usage.', deps: [/^@vercel\/(blob|kv)$/], env: /^BLOB_READ_WRITE_TOKEN$/ },
  { id: 'gemini', name: 'Google Gemini', kind: 'AI', usage: 'https://aistudio.google.com', free: 'Free keys have per-minute and per-day request limits; over them, calls return errors.', deps: [/^@google\/(genai|generative-ai)$/], env: /^(GEMINI|GOOGLE)_(API_)?KEY|GOOGLE_GENERATIVE_AI/ },
  { id: 'openai', name: 'OpenAI', kind: 'AI', usage: 'https://platform.openai.com/usage', free: 'Calls fail when the prepaid credit runs out.', deps: [/^openai$/, /^@ai-sdk\/openai$/], env: /^OPENAI_/ },
  { id: 'cloudinary', name: 'Cloudinary', kind: 'Images', usage: 'https://console.cloudinary.com', free: 'Free accounts have monthly credits; uploads and transforms stop when they run out.', deps: [/^cloudinary$/, /^next-cloudinary$/], env: /^CLOUDINARY_/ },
  { id: 'resend', name: 'Resend', kind: 'Email', usage: 'https://resend.com/overview', free: 'Free plans have a daily sending limit.', deps: [/^resend$/], env: /^RESEND_/ },
];
const byId = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));
export const hostOf = (url = '') => (/\.vercel\.app(\/|$)/.test(url) ? 'vercel' : /\.onrender\.com(\/|$)/.test(url) ? 'render' : null);

/** Services a repo uses, from its package files and the settings its code reads. */
export function providersFrom({ deps = [], envNames = [], url = '', server = '' }) {
  const ids = new Set();
  const host = hostOf(url) || (/vercel/i.test(server) ? 'vercel' : /render/i.test(server) ? 'render' : null);
  if (host) ids.add(host);
  for (const p of PROVIDERS) if (p.deps?.some((re) => deps.some((d) => re.test(d))) || (p.env && envNames.some((n) => p.env.test(n)))) ids.add(p.id);
  return [...ids].map((id) => byId[id]);
}

/* ------------------------------------------------------------------ likely cause of an outage */
const LIMIT_WORDS = /(usage|plan|quota|billing|rate)[ -]?limit|limit (exceeded|reached)|exceeded (the|your) .{0,30}(quota|limit|allowance)|upgrade (your|the) plan|quota exceeded|reads are blocked|writes are blocked|payment required|out of credits|insufficient[_ ]quota/i;
const named = (text) => PROVIDERS.find((p) => new RegExp(`\\b${p.name.split(' ')[0]}\\b`, 'i').test(text));
const clip = (s, n = 220) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * The most likely reason a project is not answering, from what the last check saw.
 * @returns {{ kind: string, cause: string, fix: string, evidence: string[] }}
 */
export function diagnose({ check = {}, cert = null, commits = [], providers = [], now = Date.now() }) {
  const ev = []; const st = check.status || 0; const body = clip(check.body, 400); const vErr = check.hdr?.vercelError || '';
  if (st) ev.push(`The site answered HTTP ${st}.`); else if (check.err) ev.push(`No answer: ${check.err}.`);
  if (vErr) ev.push(`Vercel reported ${vErr}.`);
  if (body && st >= 400) ev.push(`The page said: "${clip(body, 140)}"`);
  const recent = commits.find((c) => c.when && now - Date.parse(c.when) < 6 * 3600e3);
  if (recent) ev.push(`Latest change ${Math.max(1, Math.round((now - Date.parse(recent.when)) / 60000))} min before the check: "${clip(recent.subject, 90)}" by ${recent.author || 'someone'}.`);
  const limitUser = providers.find((p) => !['vercel', 'render'].includes(p.id));
  const out = (kind, cause, fix) => ({ kind, cause, fix, evidence: ev });

  if (LIMIT_WORDS.test(body) || st === 402 || /DEPLOYMENT_DISABLED|DEPLOYMENT_PAUSED|USAGE/.test(vErr)) {
    const p = named(body) || (/DEPLOYMENT_|USAGE/.test(vErr) || st === 402 ? byId.vercel : limitUser);
    return out('plan', `${p ? p.name : 'A service this project uses'} has reached a plan limit.`, p ? `Open ${p.name} (${p.usage}), check usage, and upgrade the plan or wait for the reset.` : 'Check the usage pages of the services this project uses.');
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(check.err || '')) return out('dns', 'The web address does not lead anywhere: the domain or its DNS record is missing.', 'Check that the domain is still registered and its DNS points to the host.');
  if (/CERT|SSL|TLS/i.test(check.err || '') || (cert?.validTo && cert.validTo < now)) return out('cert', 'The HTTPS certificate is invalid or has expired, so browsers refuse the site.', 'Renew the certificate at the host, or check the domain settings there.');
  if (/DEPLOYMENT_NOT_FOUND/.test(vErr) || st === 404) return out('missing', 'Nothing is deployed at this address any more.', 'Check that the project still exists at the host and the address is right.');
  if (st === 503 && /suspend/i.test(body)) return out('plan', 'The host has suspended the service.', 'Open the host dashboard to see why (often billing or a free-plan rule).');
  if (!st && providers.some((p) => p.id === 'render') && /Timeout|ETIMEDOUT|UND_ERR/i.test(check.err || '')) return out('sleep', 'The Render free plan puts the app to sleep, and it did not wake in time.', 'Open the site once to wake it, or move it to a paid plan to keep it awake.');
  if (/FUNCTION_INVOCATION_TIMEOUT/.test(vErr) || /Timeout/i.test(check.err || '')) return out('slow', 'The app took too long to answer, usually a slow or unreachable database.', limitUser ? `Check that ${limitUser.name} is reachable and within its plan.` : 'Check the database and any outside service it calls.');
  if (recent && st >= 500) return out('change', `It started right after a code change: "${clip(recent.subject, 90)}".`, 'Roll back to the previous deployment at the host, then look at that change.');
  if (/FUNCTION_INVOCATION_FAILED/.test(vErr) || st >= 500) {
    return out('crash', limitUser ? `The app's server code fails on every request. The usual reasons are a missing setting or ${limitUser.name} refusing requests (for example a plan limit).` : 'The app\'s server code fails on every request, usually because a setting is missing or a service it calls is down.', limitUser ? `Check ${limitUser.name} usage at ${limitUser.usage}, then the host's logs.` : 'Check the host\'s logs and the project\'s settings.');
  }
  if (!st) return out('down', 'The site could not be reached at all.', 'Open it in a browser to confirm, then check the host status page.');
  return out('other', `The site answered with HTTP ${st}.`, 'Open the site and the host logs to see what changed.');
}

/* ------------------------------------------------------------------ health score */
const grade = (n) => (n >= 90 ? 'A' : n >= 75 ? 'B' : n >= 60 ? 'C' : 'D');
/** 0 to 100 from uptime, speed, certificate, incidents and code findings. Parts with no data are left out, not guessed. */
export function healthScore({ uptime7d = null, medianMs = null, certDays = null, incidents7d = 0, openIncident = false, findings = null, behind = 0 }) {
  const parts = [];
  if (uptime7d != null) parts.push({ id: 'uptime', label: 'Uptime, 7 days', max: 40, got: Math.max(0, 40 - (100 - uptime7d) * 8), note: `${uptime7d}%` });
  if (medianMs != null) parts.push({ id: 'speed', label: 'Speed', max: 20, got: medianMs <= 300 ? 20 : medianMs >= 3000 ? 0 : 20 * (1 - Math.log(medianMs / 300) / Math.log(10)), note: `${medianMs} ms typical` });
  if (certDays != null) parts.push({ id: 'cert', label: 'Certificate', max: 10, got: certDays >= 21 ? 10 : certDays >= 7 ? 5 : 0, note: `renews in ${certDays} days` });
  parts.push({ id: 'incidents', label: 'Incidents, 7 days', max: 15, got: openIncident ? 0 : Math.max(0, 15 - incidents7d * 5), note: openIncident ? 'one is open now' : `${incidents7d} incident${incidents7d === 1 ? '' : 's'}` });
  if (findings) { const pen = findings.high * 5 + findings.med * 2 + findings.low * 0.5 + Math.min(5, behind); parts.push({ id: 'code', label: 'Code', max: 15, got: Math.max(0, 15 - pen), note: findings.high + findings.med + findings.low ? `${findings.high} serious, ${findings.med} medium findings` : 'no open findings' }); }
  const max = parts.reduce((s, p) => s + p.max, 0); const got = parts.reduce((s, p) => s + p.got, 0);
  const score = max ? Math.round((got / max) * 100) : null;
  return { score, grade: score == null ? null : grade(score), parts: parts.map((p) => ({ ...p, got: Math.round(p.got * 10) / 10 })), weakest: [...parts].sort((a, b) => a.got / a.max - b.got / b.max)[0]?.id || null };
}

/* ------------------------------------------------------------------ settings a project needs */
const EXAMPLES = /(^|\/)\.env\.(example|sample|template|dist|local\.example)$|(^|\/)env\.example$/;
export function declaredIn(text) { return [...String(text || '').matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,60})\s*=/gm)].map((m) => m[1]); }
/** Compare what the code reads with what the example file lists and what the host has. host = null when unknown. */
/** Set by the host itself on every deploy, so never missing and never worth listing in .env.example. */
const PLATFORM = /^(PORT|NODE_ENV|RENDER|RENDER_[A-Z0-9_]+|IS_PULL_REQUEST|VERCEL[A-Z0-9_]*|K_SERVICE|FLY_[A-Z0-9_]+|RAILWAY_[A-Z0-9_]+)$/;
export function compareSettings({ used, declared, host }) {
  const u = new Set(used.filter((n) => !PLATFORM.test(n))), d = new Set(declared), hs = host ? new Set(host) : null;
  const pub = (n) => /^(NEXT_PUBLIC_|VITE_|REACT_APP_|EXPO_PUBLIC_|PUBLIC_)/.test(n);
  return {
    used: [...u].sort(), declared: [...d].sort(),
    missingOnHost: hs ? [...u].filter((n) => !hs.has(n)).sort() : null,
    notInExample: [...u].filter((n) => !d.has(n)).sort(),
    unused: [...d].filter((n) => !u.has(n) && !pub(n)).sort(),
  };
}

/* ------------------------------------------------------------------ storage */
export function makeHarbor({ dataDir, key, publicGit, monitor, registry, autopilot, gitx, notify, fetchImpl = fetch }) {
  const file = path.join(dataDir, 'harbor.json');
  let S = { pages: [], channels: {}, tokens: {}, sentOn: null };
  try { S = { ...S, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first run */ }
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); const t = `${file}.tmp`; fs.writeFileSync(t, JSON.stringify(S), { mode: 0o600 }); fs.renameSync(t, file); };
  const k = crypto.createHash('sha256').update(`harbor:${key || 'no-key'}`).digest();
  const seal = (v) => { if (!v) return null; const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', k, iv); const e = Buffer.concat([c.update(String(v)), c.final()]); return [iv, c.getAuthTag(), e].map((b) => b.toString('base64')).join('.'); };
  const open = (v) => { try { const [iv, tag, e] = String(v).split('.').map((b) => Buffer.from(b, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', k, iv); d.setAuthTag(tag); return Buffer.concat([d.update(e), d.final()]).toString(); } catch { return null; } };
  const secret = (name) => (S.tokens[name] ? open(S.tokens[name]) : null) || process.env[{ vercel: 'VERCEL_TOKEN', render: 'RENDER_API_KEY', telegram: 'TELEGRAM_TOKEN' }[name]] || null;
  const live = () => registry.apps.filter((a) => a.hosted);

  /* --- repo facts, cached: dependencies, settings read, recent commits --- */
  const facts = new Map();
  const reading = new Map();
  function repoFacts(a, fresh = false) {
    const hit = facts.get(a.id); if (a.repo && (!hit || fresh || Date.now() - hit.at >= 30 * 60000) && reading.has(a.id)) return reading.get(a.id);
    const job = readRepo(a, fresh, hit); if (a.repo) { reading.set(a.id, job); job.finally(() => reading.delete(a.id)).catch(() => {}); } return job;
  }
  async function readRepo(a, fresh, hit) { if (!a.repo) return { deps: [], used: [], declared: [], commits: [], at: Date.now() };
    if (hit && !fresh && Date.now() - hit.at < 30 * 60000) return hit;
    const t = await publicGit.tree(a.repo); const read = (p) => publicGit.file(a.repo, p).catch(() => '');
    const deps = new Set(); for (const f of t.files.filter((f) => /(^|\/)package\.json$/.test(f.path) && !/node_modules/.test(f.path)).slice(0, 8)) { try { const j = JSON.parse(await read(f.path)); for (const n of Object.keys({ ...j.dependencies, ...j.devDependencies })) deps.add(n); } catch { /* not JSON */ } }
    for (const f of t.files.filter((f) => /(^|\/)requirements\.txt$/.test(f.path)).slice(0, 3)) for (const l of String(await read(f.path)).split('\n')) { const n = /^[A-Za-z0-9_.-]+/.exec(l.trim())?.[0]; if (n) deps.add(n.toLowerCase()); }
    const used = await usedEnvNames(t.files, read, 220);
    const declared = new Set(); for (const f of t.files.filter((f) => EXAMPLES.test(f.path)).slice(0, 4)) for (const n of declaredIn(await read(f.path))) declared.add(n);
    const commits = await publicGit.log(a.repo, 8).catch(() => []);
    const v = { deps: [...deps], used, declared: [...declared], commits, at: Date.now() };
    facts.set(a.id, v); return v;
  }
  const providersOf = async (a) => { let f = { deps: [], used: [] }; try { f = await repoFacts(a); } catch { /* repo unreadable: host only */ } const c = Object.values(monitor.checks[a.id] || {})[0] || {}; return providersFrom({ deps: f.deps, envNames: [...f.used, ...(f.declared || [])], url: a.urls[0]?.url, server: c.hdr?.server }); };

  /** Adds the likely cause to a new incident. Called by the monitor when a project goes down. */
  /** Give a likely cause at once from what the check saw, then refine it with repo facts (commits, services) when they arrive in time. */
  async function explain(inc, waitMs = 8000) {
    const a = registry.apps.find((x) => x.id === inc.app); if (!a) return;
    const check = Object.values(monitor.checks[a.id] || {})[0] || {}; const cert = monitor.cert[a.urls[0]?.host] || null;
    const cached = facts.get(a.id);
    const quick = diagnose({ check, cert, commits: cached?.commits || [], providers: cached ? providersFrom({ deps: cached.deps, envNames: cached.used, url: a.urls[0]?.url, server: check.hdr?.server }) : providersFrom({ url: a.urls[0]?.url, server: check.hdr?.server }), now: inc.start });
    Object.assign(inc, quick, { explained: Date.now() });
    if (!a.repo) return;
    const timeout = new Promise((ok) => setTimeout(ok, waitMs, null));
    const f = await Promise.race([repoFacts(a).catch(() => null), timeout]); if (!f) return;
    let providers = []; try { providers = await providersOf(a); } catch { /* keep the quick list */ }
    Object.assign(inc, diagnose({ check, cert, commits: f.commits, providers, now: inc.start }), { explained: Date.now() });
  }

  /* --- per project summary --- */
  async function project(a) {
    const view = monitor.appView(a); const h = (monitor.hist[a.id] || []).map((s) => s.ms).filter((v) => v != null).sort((x, y) => x - y);
    const incidents = monitor.incidents.filter((i) => i.app === a.id); const week = incidents.filter((i) => Date.now() - i.start < 7 * 86400e3);
    const certTo = view.checks.map((c) => c.cert?.validTo).filter(Boolean); const certDays = certTo.length ? Math.floor((Math.min(...certTo) - Date.now()) / 86400e3) : null;
    const fl = autopilot?.state?.().findings?.filter((f) => f.app === a.id && f.state !== 'resolved') || null; const scanned = !!autopilot?.state?.().apps?.[a.id];
    const findings = fl && scanned ? { high: fl.filter((f) => ['critical', 'high'].includes(f.sev)).length, med: fl.filter((f) => f.sev === 'med').length, low: fl.filter((f) => f.sev === 'low').length } : null;
    const health = healthScore({ uptime7d: monitor.uptime(a.id, 7), medianMs: h.length ? h[Math.floor(h.length / 2)] : null, certDays, incidents7d: week.length, openIncident: incidents.some((i) => !i.end), findings, behind: gitx?.status?.(a)?.behind || 0 });
    return { id: a.id, name: a.name, url: a.urls[0]?.url, repo: a.repo || null, status: view.status, ms: view.ms, uptime24h: view.uptime24h, uptime30d: view.uptime30d, certDays, health, open: incidents.find((i) => !i.end) || null };
  }

  async function limits(allow) {
    return Promise.all(live().filter((x) => !allow || allow.has(x.id)).map(async (a) => {
      let providers = []; let err = null; try { providers = await providersOf(a); } catch (e) { err = e.message; }
      const mine = monitor.incidents.filter((i) => i.app === a.id); const hits = mine.filter((i) => ['plan', 'sleep'].includes(i.kind));
      const hit = hits.find((i) => !i.end); const open = mine.find((i) => !i.end); const recentSlow = (monitor.hist[a.id] || []).some((s) => s.ms > 10000);
      const blamed = (i) => (p) => !!i && (i.cause || '').includes(p.name) && p.kind !== 'Hosting';
      const suspect = !hit && open && providers.some(blamed(open));
      return {
        id: a.id, name: a.name, url: a.urls[0]?.url, status: monitor.status[a.id] || 'unknown', readError: err,
        state: hit ? 'hit' : suspect || hits.length || recentSlow ? 'watch' : 'ok',
        note: hit ? hit.cause : suspect ? `Down right now. ${open.cause} ${open.fix || ''}`.trim() : hits.length ? `Hit a limit before: ${hits[0].cause}` : recentSlow ? 'Took over 10 seconds to answer at least once today, which is what a sleeping free plan looks like.' : null,
        providers: providers.map((p) => ({ id: p.id, name: p.name, kind: p.kind, usage: p.usage, free: p.free, hit: blamed(hit || (suspect ? open : null))(p) })),
      };
    }));
  }


  /* --- host settings, when a token is saved --- */
  async function hostKeys(a) {
    const seenBy = String(Object.values(monitor.checks[a.id] || {})[0]?.hdr?.server || '').toLowerCase();
    const host = hostOf(a.urls[0]?.url || '') || (seenBy.includes('vercel') ? 'vercel' : seenBy.includes('render') ? 'render' : null);
    if (host === 'vercel' && secret('vercel')) {
      const q = new URLSearchParams({ repoUrl: `https://github.com/${a.repo}` }); if (S.channels.vercelTeam) q.set('teamId', S.channels.vercelTeam);
      const auth = { authorization: `Bearer ${secret('vercel')}` };
      const p = await (await fetchImpl(`https://api.vercel.com/v10/projects?${q}`, { headers: auth, signal: AbortSignal.timeout(15000) })).json();
      const proj = (p.projects || [])[0]; if (!proj) return { source: 'Vercel', error: 'No Vercel project is linked to this repo for that token.' };
      const e = await (await fetchImpl(`https://api.vercel.com/v9/projects/${proj.id}/env${S.channels.vercelTeam ? `?teamId=${S.channels.vercelTeam}` : ''}`, { headers: auth, signal: AbortSignal.timeout(15000) })).json();
      return { source: `Vercel project ${proj.name}`, keys: [...new Set((e.envs || []).filter((x) => !x.target || x.target.includes('production')).map((x) => x.key))] };
    }
    if (host === 'render' && secret('render')) {
      const auth = { authorization: `Bearer ${secret('render')}`, accept: 'application/json' };
      const list = await (await fetchImpl('https://api.render.com/v1/services?limit=100', { headers: auth, signal: AbortSignal.timeout(15000) })).json();
      const svc = (list || []).map((x) => x.service).find((s) => s?.serviceDetails?.url === a.urls[0].url.replace(/\/$/, '') || (s?.repo || '').endsWith(`/${a.repo}`));
      if (!svc) return { source: 'Render', error: 'No Render service matches this project for that key.' };
      const e = await (await fetchImpl(`https://api.render.com/v1/services/${svc.id}/env-vars?limit=100`, { headers: auth, signal: AbortSignal.timeout(15000) })).json();
      return { source: `Render service ${svc.name}`, keys: (e || []).map((x) => x.envVar?.key).filter(Boolean) };
    }
    return { source: host === 'vercel' ? 'Vercel' : host === 'render' ? 'Render' : 'the host', error: host ? `Save a ${host === 'vercel' ? 'Vercel token' : 'Render API key'} on this page to compare with the host.` : 'This host cannot be read yet.' };
  }
  async function settingsCheck(a) {
    if (!a.repo) return { id: a.id, name: a.name, error: 'Link a GitHub repo to this project first.' };
    const f = await repoFacts(a, true); let host;
    try { host = await hostKeys(a); } catch (e) { host = { source: 'the host', error: `Could not read the host: ${e.message}` }; }
    return { id: a.id, name: a.name, checked: Date.now(), host: { source: host.source, error: host.error || null, count: host.keys?.length ?? null }, ...compareSettings({ used: f.used, declared: f.declared, host: host.keys || null }) };
  }

  /* --- daily briefing --- */
  let extra = null;
  async function briefing(allow) {
    const rows = []; for (const a of live().filter((x) => !allow || allow.has(x.id))) rows.push(await project(a));
    const day = Date.now() - 86400e3; const inc = monitor.incidents.filter((i) => (!allow || allow.has(i.app)) && (!i.end || i.end > day));
    const down = rows.filter((r) => ['down', 'crashing', 'degraded'].includes(r.status)); const slow = rows.filter((r) => r.ms > 1500).sort((x, y) => y.ms - x.ms);
    const certs = rows.filter((r) => r.certDays != null && r.certDays < 14);
    const scored = rows.filter((r) => r.health.score != null); const avg = scored.length ? Math.round(scored.reduce((s, r) => s + r.health.score, 0) / scored.length) : null;
    const reviews = autopilot?.pendingCount?.(allow) || 0;
    const items = [];
    items.push({ level: down.length ? 'bad' : 'ok', text: down.length ? `${down.length} of ${rows.length} projects need attention: ${down.map((r) => r.name).join(', ')}.` : `All ${rows.length} projects are up.` });
    for (const r of down) if (r.open?.cause) items.push({ level: 'bad', app: r.id, text: `${r.name}: ${r.open.cause} ${r.open.fix || ''}`.trim() });
    const closed = inc.filter((i) => i.end); if (closed.length) items.push({ level: 'info', text: `${closed.length} incident${closed.length > 1 ? 's' : ''} recovered in the last 24 hours.` });
    if (slow.length) items.push({ level: 'warn', text: `Slowest: ${slow.slice(0, 3).map((r) => `${r.name} ${r.ms >= 1000 ? `${(r.ms / 1000).toFixed(1)} s` : `${r.ms} ms`}`).join(', ')}.` });
    for (const c of certs) items.push({ level: 'warn', app: c.id, text: `${c.name}: certificate renews in ${c.certDays} days.` });
    if (reviews) items.push({ level: 'info', text: `${reviews} change${reviews > 1 ? 's' : ''} waiting for your review.` });
    if (avg != null) items.push({ level: 'info', text: `Average health score: ${avg} out of 100.` });
    const when = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
    if (extra && !allow) { try { for (const l of await extra()) items.push({ level: 'info', text: l }); } catch { /* the team part is a bonus */ } }
    const text = [`DevX Harbor briefing, ${when}`, '', ...items.map((i) => `${i.level === 'bad' ? '[!] ' : i.level === 'warn' ? '[~] ' : '- '}${i.text}`)].join('\n');
    return { when, items, text, rows: rows.map(({ id, name, status, ms, uptime24h, health }) => ({ id, name, status, ms, uptime24h, score: health.score, grade: health.grade })), avg };
  }
  async function sendBriefing({ force = false } = {}) {
    const today = new Date().toISOString().slice(0, 10);
    if (!force && S.sentOn === today) return { sent: false, reason: 'Already sent today.' };
    const b = await briefing(null); const sent = await send(b.text); if (sent) { S.sentOn = today; save(); }
    return { sent, reason: sent ? null : 'No channel is set up. Add a Telegram bot or a webhook on the Briefing page.' };
  }

  /* --- alert channels: Telegram and any webhook (Slack, Discord, Google Chat, n8n ...) --- */
  const channelsReady = () => !!((secret('telegram') && (S.channels.telegramChat || process.env.TELEGRAM_CHAT)) || S.channels.webhook || process.env.ALERT_WEBHOOK);
  async function send(text, { telegram = true } = {}) {
    const jobs = []; const chat = S.channels.telegramChat || process.env.TELEGRAM_CHAT;
    if (telegram && secret('telegram') && chat) jobs.push(fetchImpl(`https://api.telegram.org/bot${secret('telegram')}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }), signal: AbortSignal.timeout(10000) }).then((r) => r.ok));
    const hook = S.channels.webhook || process.env.ALERT_WEBHOOK; if (hook) jobs.push(fetchImpl(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(10000) }).then((r) => r.ok));
    if (!jobs.length) return false;
    const r = await Promise.allSettled(jobs); return r.some((x) => x.status === 'fulfilled' && x.value);
  }
  function setChannels(b) {
    if (b.telegramToken !== undefined) S.tokens.telegram = b.telegramToken ? seal(String(b.telegramToken).trim()) : null;
    if (b.vercelToken !== undefined) S.tokens.vercel = b.vercelToken ? seal(String(b.vercelToken).trim()) : null;
    if (b.renderKey !== undefined) S.tokens.render = b.renderKey ? seal(String(b.renderKey).trim()) : null;
    for (const f of ['telegramChat', 'webhook', 'vercelTeam']) if (b[f] !== undefined) S.channels[f] = String(b[f] || '').trim().slice(0, 300) || null;
    if (S.channels.webhook && !/^https:\/\//.test(S.channels.webhook)) { S.channels.webhook = null; throw new Error('The webhook must start with https://'); }
    save();
  }
  const channelView = () => ({ telegram: !!secret('telegram'), telegramChat: S.channels.telegramChat || (process.env.TELEGRAM_CHAT ? 'set on the host' : null), webhook: S.channels.webhook ? S.channels.webhook.replace(/^(https:\/\/[^/]+\/).+$/, '$1...') : process.env.ALERT_WEBHOOK ? 'set on the host' : null, vercel: !!secret('vercel'), vercelTeam: S.channels.vercelTeam || null, render: !!secret('render'), ready: channelsReady(), sentOn: S.sentOn, cron: !!process.env.CRON_SECRET });

  /* --- client status pages --- */
  const slugOk = (s) => /^[a-z0-9][a-z0-9-]{2,40}$/.test(s);
  function savePage(b, existing = null) {
    const title = String(b.title || '').trim().slice(0, 60); if (!title) throw new Error('Give the page a client name.');
    const apps = [...new Set((b.apps || []).map(String))].filter((id) => live().some((a) => a.id === id)); if (!apps.length) throw new Error('Choose at least one live project.');
    const names = Object.fromEntries(apps.map((id) => [id, String(b.names?.[id] || live().find((a) => a.id === id).name).trim().slice(0, 60)]));
    if (existing) { Object.assign(existing, { title, apps, names }); save(); return existing; }
    let slug = String(b.slug || title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30); if (slug.length < 3) slug = `${slug}-status`;
    slug = `${slug}-${crypto.randomBytes(3).toString('hex')}`; // not guessable from the client's name alone
    if (!slugOk(slug)) throw new Error('Could not make an address from that name.');
    const p = { slug, title, apps, names, created: Date.now() }; S.pages.push(p); save(); return p;
  }
  const removePage = (slug) => { const n = S.pages.length; S.pages = S.pages.filter((p) => p.slug !== slug); if (S.pages.length === n) throw new Error('No such page.'); save(); };
  /** What a client may see: their project names, status, uptime and incident causes. No addresses, repos or settings. */
  function publicStatus(slug) {
    const p = S.pages.find((x) => x.slug === slug); if (!p) return null;
    const days = 30; const keys = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86400e3).toISOString().slice(0, 10));
    const projects = p.apps.map((id) => {
      const d = monitor.days[id] || {}; const st = monitor.status[id] || 'unknown';
      return { name: p.names[id], status: ['healthy'].includes(st) ? 'up' : st === 'degraded' ? 'partial' : st === 'unknown' ? 'checking' : 'down', uptime30d: monitor.uptime(id, 30), days: keys.map((k) => (d[k]?.[1] ? +((d[k][0] / d[k][1]) * 100).toFixed(1) : null)),
        incidents: monitor.incidents.filter((i) => i.app === id && Date.now() - i.start < 30 * 86400e3).slice(-5).reverse().map((i) => ({ start: i.start, end: i.end || null, cause: i.kind === 'plan' ? 'Service limit at a provider' : i.kind === 'change' ? 'Problem after an update' : i.kind === 'sleep' ? 'Slow start after idle time' : 'Service interruption' })) };
    });
    const first = Math.min(...p.apps.map((id) => Object.keys(monitor.days[id] || {}).sort()[0]).filter(Boolean).map((k) => Date.parse(k)), Date.now());
    return { title: p.title, projects, days: keys, since: first, updated: monitor.lastTick || Date.now(), all: projects.every((x) => x.status === 'up') };
  }
  /** Numbers for a monthly report. */
  function report(slug, month) {
    const p = S.pages.find((x) => x.slug === slug); if (!p) return null;
    const m = /^\d{4}-\d{2}$/.test(month || '') ? month : new Date().toISOString().slice(0, 7);
    const start = Date.parse(`${m}-01T00:00:00Z`); const end = new Date(start); end.setUTCMonth(end.getUTCMonth() + 1);
    const keys = []; for (let t = start; t < +end; t += 86400e3) keys.push(new Date(t).toISOString().slice(0, 10));
    const projects = p.apps.map((id) => {
      const d = monitor.days[id] || {}; let up = 0, tot = 0, msS = 0, msN = 0;
      const daily = keys.map((k) => { const v = d[k]; if (!v?.[1]) return null; up += v[0]; tot += v[1]; msS += v[2] || 0; msN += v[3] || 0; return +((v[0] / v[1]) * 100).toFixed(1); });
      const inc = monitor.incidents.filter((i) => i.app === id && i.start >= start && i.start < +end);
      return { name: p.names[id], uptime: tot ? +((up / tot) * 100).toFixed(2) : null, avgMs: msN ? Math.round(msS / msN) : null, daily, incidents: inc.map((i) => ({ start: i.start, end: i.end || null, minutes: Math.round(((i.end || Date.now()) - i.start) / 60000), cause: i.cause || 'Under investigation' })), checks: tot };
    });
    return { title: p.title, month: m, label: new Date(start).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), days: keys, projects };
  }

  return { setBriefingExtra: (fn) => { extra = fn; }, telegramToken: () => secret('telegram'), project, limits, settingsCheck, briefing, sendBriefing, send, setChannels, channelView, explain, repoFacts, providersOf,
    pages: () => S.pages, savePage, removePage, publicStatus, report, live };
}
