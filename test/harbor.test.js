import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diagnose, healthScore, compareSettings, providersFrom, declaredIn, makeHarbor } from '../lib/harbor.js';
import { statusHtml, reportHtml } from '../lib/harborpages.js';
import { Monitor } from '../lib/monitor.js';

const turso = providersFrom({ deps: ['@libsql/client', 'next'], url: 'https://x.vercel.app' });

test('services are found from packages, settings and the address', () => {
  assert.deepEqual(turso.map((p) => p.id), ['vercel', 'turso']);
  assert.deepEqual(providersFrom({ envNames: ['MONGODB_URI', 'GEMINI_API_KEY'], url: 'https://y.onrender.com' }).map((p) => p.id), ['render', 'atlas', 'gemini']);
  assert.deepEqual(providersFrom({ url: 'https://shop.example.com', server: 'Vercel' }).map((p) => p.id), ['vercel']);
});

test('likely causes come from what the check saw', () => {
  assert.equal(diagnose({ check: { status: 500, body: 'SQL read operations are forbidden (reads are blocked, do you need to upgrade your plan?)' }, providers: turso }).kind, 'plan');
  const crash = diagnose({ check: { status: 500, hdr: { vercelError: 'FUNCTION_INVOCATION_FAILED' } }, providers: turso });
  assert.equal(crash.kind, 'crash'); assert.match(crash.cause, /Turso/); assert.ok(crash.evidence.some((e) => /FUNCTION_INVOCATION_FAILED/.test(e)));
  assert.equal(diagnose({ check: { status: 0, err: 'ENOTFOUND' } }).kind, 'dns');
  assert.equal(diagnose({ check: { status: 0, err: 'TimeoutError' }, providers: providersFrom({ url: 'https://a.onrender.com' }) }).kind, 'sleep');
  assert.equal(diagnose({ check: { status: 402 } }).kind, 'plan');
  assert.equal(diagnose({ check: { status: 404, hdr: { vercelError: 'DEPLOYMENT_NOT_FOUND' } } }).kind, 'missing');
  const now = Date.now();
  const change = diagnose({ check: { status: 502 }, commits: [{ subject: 'Switch payments to v2', author: 'priya', when: new Date(now - 20 * 60000).toISOString() }], now });
  assert.equal(change.kind, 'change'); assert.match(change.cause, /payments/);
  assert.equal(diagnose({ check: { status: 0, err: 'CERT_HAS_EXPIRED' } }).kind, 'cert');
});

test('health score uses only the parts it has data for', () => {
  const good = healthScore({ uptime7d: 100, medianMs: 180, certDays: 60, incidents7d: 0, findings: { high: 0, med: 0, low: 0 } });
  assert.equal(good.score, 100); assert.equal(good.grade, 'A');
  const bad = healthScore({ uptime7d: 92, medianMs: 2400, certDays: 3, incidents7d: 2, openIncident: true, findings: { high: 2, med: 1, low: 0 } });
  assert.ok(bad.score < 40, bad.score); assert.equal(bad.grade, 'D');
  const partial = healthScore({ uptime7d: 100 });
  assert.equal(partial.parts.map((p) => p.id).join(), 'uptime,incidents'); assert.equal(partial.score, 100);
  assert.equal(healthScore({ uptime7d: 99, medianMs: 300 }).weakest, 'uptime');
});

test('settings check compares code, example file and host', () => {
  assert.deepEqual(declaredIn('# comment\nDATABASE_URL=\nexport SECRET_KEY="x"\nlower=1'), ['DATABASE_URL', 'SECRET_KEY']);
  const r = compareSettings({ used: ['DATABASE_URL', 'GEMINI_API_KEY', 'NEXT_PUBLIC_SITE'], declared: ['DATABASE_URL', 'OLD_KEY', 'NEXT_PUBLIC_X'], host: ['DATABASE_URL', 'NEXT_PUBLIC_SITE'] });
  assert.deepEqual(r.missingOnHost, ['GEMINI_API_KEY']); assert.deepEqual(r.notInExample, ['GEMINI_API_KEY', 'NEXT_PUBLIC_SITE']); assert.deepEqual(r.unused, ['OLD_KEY']);
  assert.equal(compareSettings({ used: ['A'], declared: [], host: null }).missingOnHost, null);
});

/* a monitor over one watched project whose answers the test controls */
function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harbor-'));
  const app = { id: 'shop', name: 'Shop', hosted: true, repo: 'acme/shop', containers: [], urls: [{ url: 'https://shop.vercel.app', host: 'shop.vercel.app', probe: true }] };
  const registry = { apps: [app], byId: new Map([[app.id, app]]) }; const sent = [];
  const monitor = new Monitor({ registry, docker: { list: async () => ({}), stats: async () => ({}) }, dataDir: dir, notify: async (t) => { sent.push(t); } });
  const publicGit = { tree: async () => ({ files: [{ path: 'package.json', size: 40 }, { path: '.env.example', size: 20 }, { path: 'lib/db.js', size: 60 }] }), file: async (_r, p) => ({ 'package.json': '{"dependencies":{"@libsql/client":"1"}}', '.env.example': 'TURSO_URL=\n', 'lib/db.js': 'process.env.TURSO_URL; process.env.TURSO_TOKEN' })[p], log: async () => [] };
  const harbor = makeHarbor({ dataDir: dir, key: 'k', publicGit, monitor, registry, autopilot: null, gitx: null, notify: monitor.notify, fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  monitor.explain = (i) => harbor.explain(i);
  let answer = { ok: true, status: 200, ms: 120 };
  monitor.hosted.shop = { at: Infinity, results: {}, busy: null };
  const tick = async (a) => { answer = a; monitor.hosted.shop.results[app.urls[0].url] = answer; await monitor.tick(); await Promise.allSettled([...monitor.pending]); };
  return { dir, monitor, harbor, sent, tick };
}

test('an outage opens one incident with a likely cause, the alert carries it, and recovery closes it', async () => {
  const { dir, monitor, harbor, sent, tick } = rig();
  await tick({ ok: true, status: 200, ms: 120 }); await tick({ ok: true, status: 200, ms: 130 });
  const fail = { ok: false, status: 500, ms: 0, hdr: { vercelError: 'FUNCTION_INVOCATION_FAILED' }, body: 'A server error has occurred' };
  await tick(fail); await tick(fail); await tick(fail);
  assert.equal(monitor.incidents.length, 1); const inc = monitor.incidents[0];
  assert.equal(inc.kind, 'crash'); assert.match(inc.cause, /Turso/); assert.ok(!inc.end);
  assert.ok(sent.some((t) => /ALERT: Shop is down/.test(t) && /Likely cause/.test(t)), sent.join('|'));
  await tick({ ok: true, status: 200, ms: 140 }); await tick({ ok: true, status: 200, ms: 150 });
  assert.ok(monitor.incidents[0].end); assert.ok(sent.some((t) => /RECOVERED/.test(t)));
  const lim = await harbor.limits(null); assert.deepEqual(lim[0].providers.map((p) => p.id), ['vercel', 'turso']);
  const b = await harbor.briefing(null); assert.match(b.text, /DevX Harbor briefing/); assert.match(b.text, /recovered/);
  monitor.save(); const again = new Monitor({ registry: { apps: [] }, docker: {}, dataDir: dir, notify: () => {} }); assert.equal(again.incidents.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a project already down when watching starts still gets an incident', async () => {
  const { dir, monitor, tick } = rig();
  const fail = { ok: false, status: 0, ms: 0, err: 'ENOTFOUND' };
  await tick(fail); await tick(fail);
  assert.equal(monitor.incidents.length, 1); assert.equal(monitor.incidents[0].kind, 'dns');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('status pages show only what the client should see, and reports add up', async () => {
  const { dir, harbor, tick } = rig();
  await tick({ ok: true, status: 200, ms: 100 }); await tick({ ok: true, status: 200, ms: 200 });
  assert.throws(() => harbor.savePage({ title: 'Acme', apps: [] }), /at least one/);
  const p = harbor.savePage({ title: 'Acme Corp', apps: ['shop'], names: { shop: 'Online shop' } });
  assert.match(p.slug, /^acme-corp-[0-9a-f]{6}$/);
  const s = harbor.publicStatus(p.slug); assert.equal(s.projects[0].name, 'Online shop'); assert.equal(s.projects[0].status, 'up');
  const html = statusHtml(s); assert.match(html, /Online shop/); assert.doesNotMatch(html, /shop\.vercel\.app|acme\/shop|<script/);
  const r = harbor.report(p.slug, new Date().toISOString().slice(0, 7)); assert.equal(r.projects[0].avgMs, 150); assert.equal(r.projects[0].uptime, 100);
  assert.match(reportHtml(r), /Acme Corp/); assert.equal(harbor.publicStatus('nope'), null); assert.match(statusHtml(null), /does not exist/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('saved tokens are encrypted on disk and never shown back', async () => {
  const { dir, harbor } = rig();
  harbor.setChannels({ telegramToken: '123:secret-token', telegramChat: '42', webhook: 'https://hooks.example.com/abc/def' });
  const disk = fs.readFileSync(path.join(dir, 'harbor.json'), 'utf8'); assert.doesNotMatch(disk, /secret-token/);
  const v = harbor.channelView(); assert.equal(v.telegram, true); assert.equal(v.ready, true); assert.doesNotMatch(JSON.stringify(v), /secret-token|abc\/def/);
  assert.throws(() => harbor.setChannels({ webhook: 'http://plain.example.com' }), /https/);
  fs.rmSync(dir, { recursive: true, force: true });
});
