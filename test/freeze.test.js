// Harbor on Vercel is frozen between requests. These tests make sure a freeze never shows up as an outage.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Monitor, pausedDuring } from '../lib/monitor.js';

const hostedApp = (id) => ({ id, name: id, hosted: true, containers: [], urls: [{ url: `https://${id}.example.app`, host: `${id}.example.app`, probe: true }] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rig(ids, saved) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freeze-'));
  if (saved) fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(saved));
  const apps = ids.map(hostedApp); const sent = [];
  const registry = { apps, byId: new Map(apps.map((a) => [a.id, a])) };
  const monitor = new Monitor({ registry, docker: { list: async () => ({}), stats: async () => ({}) }, dataDir: dir, notify: async (t) => { sent.push(t); } });
  for (const a of apps) monitor.hosted[a.id] = { at: Infinity, results: {}, busy: null };
  const tick = async (answers) => {
    for (const a of apps) monitor.hosted[a.id].results[a.urls[0].url] = answers[a.id];
    await monitor.tick(); await Promise.allSettled([...monitor.pending]);
  };
  return { monitor, sent, tick, apps };
}

test('a check that spans a freeze is not trusted', async () => {
  await sleep(300);
  const t0 = performance.now(); const until = t0 + 1700; while (performance.now() < until) { /* the process is stuck, like a frozen copy */ }
  assert.equal(pausedDuring(t0), true);
  await sleep(400);
  assert.equal(pausedDuring(performance.now() - 100), false);
});

test('every project unreachable at the same moment is Harbor losing its connection, not an outage', async () => {
  const { monitor, sent, tick } = rig(['a', 'b', 'c', 'd']);
  const up = { ok: true, status: 200, ms: 150 }; const gone = { ok: false, status: 0, ms: 0, err: 'TimeoutError' };
  await tick({ a: up, b: up, c: up, d: up }); await tick({ a: up, b: up, c: up, d: up });
  for (let i = 0; i < 4; i++) await tick({ a: gone, b: gone, c: gone, d: gone });
  assert.equal(monitor.incidents.length, 0);
  assert.deepEqual(Object.values(monitor.status), ['healthy', 'healthy', 'healthy', 'healthy']);
  assert.ok(!sent.some((t) => /ALERT/.test(t)), sent.join('|'));
  assert.ok(monitor.blind);
});

test('one project really down while the others answer is still an outage', async () => {
  const { monitor, sent, tick } = rig(['a', 'b', 'c', 'd']);
  const up = { ok: true, status: 200, ms: 150 }; const crash = { ok: false, status: 500, ms: 0, hdr: { vercelError: 'FUNCTION_INVOCATION_FAILED' } };
  await tick({ a: up, b: up, c: up, d: up }); await tick({ a: up, b: up, c: up, d: up });
  for (let i = 0; i < 3; i++) await tick({ a: crash, b: up, c: up, d: up });
  assert.equal(monitor.incidents.length, 1); assert.equal(monitor.incidents[0].app, 'a');
  assert.equal(monitor.status.a, 'down'); assert.ok(!monitor.blind);
  assert.ok(sent.some((t) => /ALERT: a is down/.test(t)));
});

test('false mass outages from before the fix are removed from history, real ones stay', () => {
  const t = Date.parse('2026-12-22T09:22:13.807Z'); const day = '2026-12-22'; const ids = ['a', 'b', 'c', 'd', 'e'];
  const incidents = [
    ...ids.slice(0, 4).map((id) => ({ id: `I-x-${id}`, app: id, start: t, end: t + 60000, status: 'down' })),
    { id: 'I-real-e', app: 'e', start: t - 3600e3, end: null, status: 'down', kind: 'crash' },
    { id: 'I-lone-b', app: 'b', start: t - 600e3, end: t + 60000, status: 'down', kind: 'slow' }, // a frozen check on its own
  ];
  const hist = Object.fromEntries(ids.map((id) => [id, [{ t: t - 15000, s: 'h', ms: 120 }, { t, s: id === 'e' ? 'd' : 'd', ms: null }, { t: t + 15000, s: id === 'e' ? 'd' : 'h', ms: 130 }]]));
  const days = Object.fromEntries(ids.map((id) => [id, { [day]: id === 'e' ? [1, 3] : [2, 3] }]));
  const events = [{ id: 1, t: t + 5, type: 'status', app: 'a', msg: 'a is down (was healthy)', level: 'bad' }, { id: 2, t: t - 3600e3, type: 'status', app: 'e', msg: 'e is down', level: 'bad' }, { id: 3, t: t - 900e3, type: 'status', app: 'c', msg: 'c is down (was healthy)', level: 'bad' }];
  const { monitor } = rig(ids, { hist, days, events, incidents });
  assert.deepEqual(monitor.incidents.map((i) => i.id), ['I-real-e']);
  assert.deepEqual(monitor.events.map((e) => e.id), [2]);
  assert.deepEqual(monitor.days.a[day], [2, 2]); // the false down reading no longer counts against uptime
  assert.equal(monitor.hist.a.length, 2);
  assert.equal(monitor.hist.e.length, 3); // e was really down then: its readings stay
  assert.deepEqual(monitor.days.e[day], [1, 3]);
  assert.equal(monitor.forgetFalseAlarms(), 0); // running it again changes nothing
});
