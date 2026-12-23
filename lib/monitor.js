// Fleet monitor: samples containers, stats and HTTP health on an interval; keeps history, incidents, cert/DNS facts.
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import dns from 'node:dns/promises';

const DEMO = !!process.env.DEMO;
const HIST_CAP = 2880; // 12h at 15s
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

// A serverless copy (Vercel) is frozen between requests. A check that spans a freeze wakes up "timed out",
// with an inflated time, though the site was fine. Such checks are not trusted.
let beat = performance.now(); const pauses = [];
setInterval(() => { const n = performance.now(); if (n - beat > 1500) { pauses.push([beat, n]); if (pauses.length > 50) pauses.shift(); } beat = n; }, 250).unref?.();
export const pausedDuring = (t0, t1 = performance.now()) => t1 - beat > 1500 || pauses.some(([a, b]) => b > t0 && a < t1);
/** Incidents from before this fix where 4+ projects on different hosts "went down" in the same second were Harbor's own freezes. */
const REPAIR_BEFORE = Date.parse('2026-12-22T10:30:00Z');

export class Monitor {
  /** @param {{registry:any, docker:any, dataDir:string, notify:(msg:string)=>void, intervalMs?:number}} o */
  constructor({ registry, docker, dataDir, notify, intervalMs = 15000 }) {
    Object.assign(this, { registry, docker, dataDir, notify, intervalMs });
    this.file = path.join(dataDir, 'state.json');
    this.containers = {}; this.stats = {}; this.checks = {};
    this.hist = {}; this.days = {}; this.events = []; this.incidents = []; this.stopped = new Set();
    this.status = {}; this.streak = {}; this.announced = {}; this.cert = {}; this.dnsInfo = {}; this.lastTick = 0; this.error = null;
    this.#load();
  }

  #load() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.hist = j.hist || {}; this.days = j.days || {}; this.events = j.events || []; this.incidents = j.incidents || []; this.stopped = new Set(j.stopped || []);
    } catch { /* first run */ }
    this.forgetFalseAlarms();
  }

  /** Removes outages that were really Harbor pausing, from before the fix: many projects failing in the same second,
   *  and "did not answer in time" outages (a frozen check looks exactly like that). Real failures such as crashes stay. Safe to run again. */
  forgetFalseAlarms(before = REPAIR_BEFORE) {
    const hosted = new Set(this.registry.apps.filter((a) => a.hosted).map((a) => a.id)); let n = 0;
    const old = this.incidents.filter((i) => hosted.has(i.app) && i.start < before);
    const group = (key) => { const m = new Map(); for (const i of old) if (key(i)) m.set(key(i), [...(m.get(key(i)) || []), i]); return [...m.values()].filter((g) => new Set(g.map((i) => i.app)).size >= 4).flat(); };
    const drop = new Set([...group((i) => i.start), ...group((i) => i.end), ...old.filter((i) => ['slow', 'sleep'].includes(i.kind))]);
    if (drop.size) {
      const times = [...drop].flatMap((i) => [i.start, i.end].filter(Boolean));
      this.incidents = this.incidents.filter((i) => !drop.has(i));
      this.events = this.events.filter((e) => !(e.type === 'status' && hosted.has(e.app) && times.some((t) => Math.abs(e.t - t) < 10000)));
      n += drop.size;
    }
    // status lines from before the fix stay only around a real outage
    const realAround = (app, t) => this.incidents.some((i) => i.app === app && t >= i.start - 60000 && t <= (i.end || Infinity) + 60000);
    const evBefore = this.events.length;
    this.events = this.events.filter((e) => !(e.type === 'status' && hosted.has(e.app) && e.t < before && !realAround(e.app, e.t)));
    n += evBefore - this.events.length;
    // down readings from before the fix count only while a real outage was open
    for (const id of hosted) {
      const h = this.hist[id]; if (!h) continue;
      const real = this.incidents.filter((i) => i.app === id);
      this.hist[id] = h.filter((s) => {
        if (!(s.s === 'd' && s.t < before) || real.some((i) => s.t >= i.start - 60000 && s.t <= (i.end || Infinity))) return true;
        const d = this.days[id]?.[dayKey(s.t)]; if (d && d[1] > 0) d[1]--; n++; return false;
      });
    }
    return n;
  }
  save() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ hist: this.hist, days: this.days, events: this.events.slice(-500), incidents: this.incidents.slice(-200), stopped: [...this.stopped] }));
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error('state save failed:', e.message); }
  }

  event(type, app, msg, level = 'info') {
    const e = { id: (this.events.at(-1)?.id || 0) + 1, t: Date.now(), type, app, msg, level };
    this.events.push(e);
    if (this.events.length > 600) this.events.splice(0, this.events.length - 500);
    return e;
  }

  async #probe(url, path_) {
    const t0 = performance.now();
    if (DEMO && process.env.DEMO_PROBES) { const want = JSON.parse(process.env.DEMO_PROBES)[new URL(url).hostname]; if (want) return want >= 500 ? { ok: false, status: want, ms: 0, hdr: { vercelError: 'FUNCTION_INVOCATION_FAILED' } } : { ok: true, status: want, ms: 60 + Math.round(Math.random() * 120) }; } // local previews only
    try {
      const r = await fetch(url + (path_ || ''), { redirect: 'manual', signal: AbortSignal.timeout(7000), headers: { 'user-agent': 'DevX-Harbor/1.0' } });
      const ms = Math.round(performance.now() - t0);
      const hdr = { server: r.headers.get('server') || '', vercelError: r.headers.get('x-vercel-error') || '' };
      // keep what a failing page said, so the likely cause can be worked out (DevX Harbor incidents)
      const body = r.status >= 400 ? (await r.text().catch(() => '')).slice(0, 1500) : (r.body?.cancel?.().catch(() => {}), '');
      if (pausedDuring(t0)) return { paused: true };
      return { ok: r.status < 500, status: r.status, ms, hdr, ...(body ? { body } : {}) };
    } catch (e) {
      if (pausedDuring(t0)) return { paused: true };
      return { ok: false, status: 0, ms: Math.round(performance.now() - t0), err: e.cause?.code || e.name };
    }
  }

  /** @param {{wait?: boolean}} o  wait: finish every outside check now (used by the outside pinger). */
  async tick({ wait = false } = {}) {
    try {
      const [list, stats] = await Promise.all([this.docker.list(), this.docker.stats().catch(() => this.stats)]);
      this.containers = list; this.stats = stats; this.error = null;
    } catch (e) { this.error = e.message; return; }

    const now = Date.now();
    const hostedApps = this.registry.apps.filter((a) => a.hosted);
    await Promise.all(hostedApps.map((a) => this.#probeHosted(a, now, wait)));
    // Every project on every host unreachable at once means Harbor lost its own connection, not that they all broke.
    const seenNow = hostedApps.map((a) => Object.values(this.hosted[a.id]?.results || {})).filter((v) => v.length);
    this.blind = seenNow.length >= 3 && seenNow.every((v) => v.every((r) => !r.ok && !r.status)) ? now : 0;
    await Promise.all(this.registry.apps.map(async (app) => {
      const cs = app.containers.map((n) => this.containers[n]);
      const running = cs.filter((c) => c?.state === 'running').length;
      if (app.hosted && this.blind) return; // keep the last known status until Harbor can see out again
      const crashing = cs.some((c) => c && (c.state === 'restarting' || c.state === 'dead'));

      // HTTP probes
      const results = {};
      await Promise.all(app.urls.filter((u) => u.probe).map(async (u) => {
        if (app.hosted) { results[u.url] = this.hosted[app.id]?.results[u.url] || { ok: false, status: 0, ms: 0, waiting: true }; return; }
        if (DEMO) {
          const up = running > 0;
          results[u.url] = { ok: up, status: up ? 200 : 0, ms: up ? Math.round(30 + Math.random() * 90 + (app.id === 'voicebite' ? 80 : 0)) : 0 };
        } else {
          results[u.url] = running ? await this.#probe(u.url, u.path) : { ok: false, status: 0, ms: 0, err: 'no running container' };
        }
      }));
      this.checks[app.id] = results;

      const vals = Object.values(results);
      const probesOk = vals.every((r) => r.ok);
      let status;
      if (app.hosted) status = !vals.length || vals.some((r) => r.waiting) ? 'unknown' : probesOk ? 'healthy' : vals.some((r) => r.ok) ? 'degraded' : 'down';
      else if (running === 0) status = this.stopped.has(app.id) ? 'stopped' : 'down';
      else if (crashing) status = 'crashing';
      else if (running < app.containers.length || !probesOk) status = 'degraded';
      else status = 'healthy';

      if (status === 'unknown') { this.status[app.id] = status; return; } // a watched app that has not answered its first check yet
      if (app.hosted && this.status[app.id] === 'unknown') { delete this.status[app.id]; delete this.announced[app.id]; }

      // flap guard: announce only after two consecutive identical samples
      const prev = this.status[app.id];
      this.streak[app.id] = prev === status ? (this.streak[app.id] || 0) + 1 : 1;
      if (this.announced[app.id] === undefined) this.announced[app.id] = status;
      if (this.streak[app.id] >= 2 && this.announced[app.id] !== status) {
        const from = this.announced[app.id];
        this.announced[app.id] = status;
        const bad = ['down', 'crashing', 'degraded'].includes(status);
        const msg = `${app.name} is ${status} (was ${from})`;
        this.event('status', app.id, msg, status === 'healthy' ? 'ok' : bad ? 'bad' : 'info');
        this.#incident(app, status, bad, now, msg);
      } else if (this.streak[app.id] >= 2 && ['down', 'crashing'].includes(status) && !this.incidents.some((i) => i.app === app.id && !i.end)) {
        this.#incident(app, status, true, now, `${app.name} is ${status}`); // already down when watching started
      }
      this.status[app.id] = status;

      // sample
      const st = app.containers.map((n) => this.stats[n]).filter(Boolean);
      const timed = app.hosted ? vals.filter((r) => r.ok) : vals;
      const ms = timed.length ? Math.round(timed.reduce((s, r) => s + r.ms, 0) / timed.length) : null;
      const sample = {
        t: now, s: status[0], ms: ms || null,
        cpu: +st.reduce((s, x) => s + x.cpu, 0).toFixed(2),
        mem: Math.round(st.reduce((s, x) => s + x.mem, 0)),
      };
      const h = (this.hist[app.id] ||= []);
      h.push(sample);
      if (h.length > HIST_CAP) h.splice(0, h.length - HIST_CAP);

      if (status !== 'stopped') {
        const d = ((this.days[app.id] ||= {})[dayKey(now)] ||= [0, 0]);
        d[1]++; if (status === 'healthy' || status === 'degraded') d[0]++;
        if (ms != null) { d[2] = (d[2] || 0) + ms; d[3] = (d[3] || 0) + 1; } // for monthly averages
      }
    }));
    this.lastTick = now;
    if (this.afterTick) this.#send(this.afterTick());
  }

  /** Opens an incident when a project goes down and closes it when it recovers; the alert carries the likely cause. */
  #incident(app, status, bad, now, msg) {
    const open = this.incidents.find((i) => i.app === app.id && !i.end);
    if (bad && !open) {
      const inc = { id: `I-${now.toString(36)}-${app.id}`.slice(0, 48), app: app.id, start: now, end: null, status };
      this.incidents.push(inc); if (this.incidents.length > 250) this.incidents.splice(0, this.incidents.length - 200);
      this.#send(Promise.resolve(this.explain?.(inc)).catch(() => {}).then(() => Promise.allSettled([this.notify(`ALERT: ${msg}${inc.cause ? `\nLikely cause: ${inc.cause}\nWhat to do: ${inc.fix}` : ''}`), this.onOpen?.(inc)])));
    } else if (bad && open) open.status = status;
    else if (!bad && open) { open.end = now; this.#send(Promise.allSettled([this.notify(`RECOVERED: ${msg} after ${Math.max(1, Math.round((now - open.start) / 60000))} min`), this.onClose?.(open)])); }
    else if (status === 'healthy') this.#send(this.notify(`RECOVERED: ${msg}`));
  }
  /** Alerts still being sent, so a short-lived copy (Vercel) can wait for them before it stops. */
  pending = new Set();
  #send(p) { const q = Promise.resolve(p).catch(() => {}).finally(() => this.pending.delete(q)); this.pending.add(q); return q; }

  hosted = {};
  /** Apps on other hosts: ask them at most once a minute, and never hold up the rest for a slow one. */
  async #probeHosted(app, now, wait = false) {
    const h = (this.hosted[app.id] ||= { at: 0, results: {}, busy: null });
    if (!h.busy && (now - h.at > 55000 || wait)) {
      h.at = now;
      h.busy = Promise.all(app.urls.filter((u) => u.probe).map(async (u) => {
        let r = await this.#probe(u.url, u.path);
        if (r.paused) r = await this.#probe(u.url, u.path); // woke up mid-check: ask again now that we are awake
        if (!r.paused && !r.ok && !r.status) r = await this.#probe(u.url, u.path);
        if (r.paused) { h.at = 0; return; } // still not a fair reading: keep the last one and try on the next check
        if (r.status === 404) r.ok = false; /* nothing lives at this address */ if (!r.ok) r.ms = 0; h.results[u.url] = r;
      })).finally(() => { h.busy = null; });
    }
    if (h.busy && (wait || !Object.keys(h.results).length)) await Promise.race([h.busy, new Promise((r) => { setTimeout(r, wait ? 40000 : 2500).unref?.(); })]);
  }
  checkCerts() { return this.#certs(); }

  async #certs() {
    const hosts = [...new Set(this.registry.apps.flatMap((a) => a.urls.map((u) => u.host)))];
    await Promise.all(hosts.map(async (host) => {
      if (DEMO && !this.registry.apps.some((a) => a.hosted && a.urls.some((u) => u.host === host))) { this.cert[host] = { validTo: Date.now() + (30 + (host.length % 50)) * 86400e3, issuer: "Let's Encrypt" }; this.dnsInfo[host] = { ips: [this.registry.serverIp], match: true }; return; }
      try {
        const info = await new Promise((resolve, reject) => {
          const s = tls.connect({ host, port: 443, servername: host, timeout: 6000 }, () => {
            const c = s.getPeerCertificate(); s.end();
            resolve({ validTo: new Date(c.valid_to).getTime(), issuer: c.issuer?.O || c.issuer?.CN || '' });
          });
          s.on('error', reject); s.on('timeout', () => { s.destroy(); reject(new Error('timeout')); });
        });
        this.cert[host] = info;
      } catch (e) { this.cert[host] = { error: e.message }; }
      try {
        const ips = await dns.resolve4(host);
        const away = this.registry.apps.some((a) => a.hosted && a.urls.some((u) => u.host === host)); // it is not meant to point at this server
        this.dnsInfo[host] = { ips, match: away || !this.registry.serverIp || ips.includes(this.registry.serverIp) };
      } catch (e) { this.dnsInfo[host] = { ips: [], match: false, error: e.code || e.message }; }
    }));
  }

  start() {
    const loop = async () => { try { await this.tick(); } catch (e) { console.error('tick failed', e); } };
    loop();
    this.#certs();
    this.timers = [
      setInterval(loop, this.intervalMs),
      setInterval(() => this.save(), 60000),
      setInterval(() => this.#certs(), 30 * 60000),
    ];
    for (const t of this.timers) t.unref?.();
  }
  stop() { this.timers?.forEach(clearInterval); this.save(); }

  uptime(appId, daysBack) {
    const d = this.days[appId] || {};
    let up = 0, tot = 0;
    for (let i = 0; i < daysBack; i++) {
      const v = d[dayKey(Date.now() - i * 86400e3)];
      if (v) { up += v[0]; tot += v[1]; }
    }
    return tot ? +((up / tot) * 100).toFixed(2) : null;
  }

  /** Aggregate view for one app (no secrets). */
  appView(app) {
    const containers = app.containers.map((name) => {
      const c = this.containers[name] || { state: 'missing' };
      return { name, ...c, stats: this.stats[name] || null, role: /-db$/.test(name) ? 'database' : /-agent|-api$/.test(name) ? 'service' : 'app' };
    });
    const h = this.hist[app.id] || [];
    const last = h.at(-1);
    const spark = h.slice(-60);
    const checks = app.urls.map((u) => ({
      label: u.label, url: u.url, probed: u.probe, ...(this.checks[app.id]?.[u.url] || {}),
      cert: this.cert[u.host] || null, dns: this.dnsInfo[u.host] || null,
    }));
    const startedMs = containers.filter((c) => c.state === 'running' && c.started).map((c) => Date.parse(c.started));
    return {
      id: app.id, hosted: !!app.hosted, name: app.name, tagline: app.tagline, group: app.group, stack: app.stack, repo: app.repo,
      status: this.status[app.id] || 'unknown', containers, checks,
      db: app.db, urls: app.urls.map(({ label, url }) => ({ label, url })),
      cpu: last?.cpu ?? 0, mem: last?.mem ?? 0, ms: last?.ms ?? null,
      restarts: containers.reduce((s, c) => s + (c.restarts || 0), 0),
      since: startedMs.length ? Math.min(...startedMs) : null,
      uptime24h: this.uptime(app.id, 1), uptime30d: this.uptime(app.id, 30),
      spark: { ms: spark.map((s) => s.ms), cpu: spark.map((s) => s.cpu), mem: spark.map((s) => s.mem) },
      stopped: this.stopped.has(app.id),
    };
  }

  history(appId, windowMs) {
    const h = (this.hist[appId] || []).filter((s) => s.t >= Date.now() - windowMs);
    const step = Math.max(1, Math.ceil(h.length / 160));
    const out = h.filter((_, i) => i % step === 0);
    return { t: out.map((s) => s.t), ms: out.map((s) => s.ms), cpu: out.map((s) => s.cpu), mem: out.map((s) => s.mem), s: out.map((s) => s.s) };
  }
}
