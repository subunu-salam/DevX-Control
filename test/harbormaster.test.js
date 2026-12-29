import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeHarbormaster, maskPhone } from '../lib/harbormaster.js';
import { ackHtml } from '../lib/harborpages.js';

function rig({ probeOk = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-'));
  const apps = [
    { id: 'live-local-link', name: 'Local Link', hosted: true, urls: [{ url: 'https://www.locallink.shop', probe: true }] },
    { id: 'live-sufra', name: 'Sufra POS', hosted: true, urls: [{ url: 'https://sufra.example.com', probe: true }] },
  ];
  const registry = { apps, byId: new Map(apps.map((a) => [a.id, a])) };
  const monitor = { incidents: [], status: {} };
  const sent = []; let t = Date.UTC(2026, 11, 22, 7, 0);
  const fetchImpl = async (u) => { const q = new URL(u).searchParams; sent.push({ phone: q.get('phone'), text: q.get('text'), apikey: q.get('apikey') }); return { ok: true, status: 200, text: async () => 'Message queued' }; };
  const hm = makeHarbormaster({ dataDir: dir, key: 'test-key', monitor, registry, fetchImpl, probe: async () => ({ ok: probeOk, status: probeOk ? 200 : 500 }), now: () => t, wait: async () => {}, base: () => 'https://devx-harbor.vercel.app' });
  return { dir, hm, monitor, sent, tick: (min) => { t += min * 60000; }, at: () => t };
}
const open = (monitor, app, at) => { const inc = { id: `I-x-${app}`, app, start: at, end: null, status: 'down', cause: 'The app crashes on every request (Turso).', fix: 'Check Turso usage.' }; monitor.incidents.push(inc); return inc; };

test('a confirmed outage on a critical project alerts everyone, repeats until acknowledged, then reports recovery', async () => {
  const { dir, hm, monitor, sent, tick, at } = rig();
  hm.addContact({ name: 'Priyanshi', phone: '+91 98765 43210', apikey: '123456' });
  hm.addContact({ name: 'Salam', phone: '+971501234567', apikey: 'abc789' });
  const inc = open(monitor, 'live-local-link', at());
  await hm.onOpen(inc);
  assert.equal(sent.length, 2); assert.match(sent[0].text, /ALERT: Local Link is DOWN/); assert.match(sent[0].text, /Likely cause: .*Turso/);
  const link = /https:\/\/devx-harbor\.vercel\.app\/ack\/(\S+)\/(\w+)\/(\S+)/.exec(sent[0].text); assert.ok(link, sent[0].text);
  assert.notEqual(sent[0].text, sent[1].text, 'each person gets their own link');

  tick(5); assert.equal(await hm.sweep(), 0, 'too soon to repeat');
  tick(6); assert.equal(await hm.sweep(), 1); assert.match(sent.at(-1).text, /STILL DOWN \(reminder 1 of 3\)/);

  const r = await hm.ack(decodeURIComponent(link[1]), link[2], link[3]);
  assert.equal(r.ok, true); assert.equal(r.by, 'Priyanshi');
  assert.match(sent.at(-1).text, /Priyanshi is on Local Link/); assert.equal(sent.at(-1).phone, '+971501234567', 'only the others are told');
  assert.match(ackHtml(r), /You are on it/);
  tick(30); assert.equal(await hm.sweep(), 0, 'no reminders after an acknowledgement');

  inc.end = at(); await hm.onClose(inc);
  assert.match(sent.at(-1).text, /Local Link is back up after \d+ min\. Priyanshi was on it/);
  assert.equal((await hm.ack(decodeURIComponent(link[1]), link[2], link[3])).already, true, 'tapping again just says it is taken');
  assert.equal((await hm.ack(decodeURIComponent(link[1]), link[2], 'forged-signature1')).ok, false, 'a forged link is refused');
  assert.equal((await hm.ack('I-nope', link[2], link[3])).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a project that answers on the second look does not wake anyone', async () => {
  const { dir, hm, monitor, sent, at } = rig({ probeOk: true });
  hm.addContact({ name: 'Priyanshi', phone: '+919876543210', apikey: '123456' });
  const inc = open(monitor, 'live-local-link', at());
  await hm.onOpen(inc); inc.end = at(); await hm.onClose(inc);
  assert.equal(sent.length, 0); assert.match(hm.view().log[0].msg + hm.view().log.at(-1).msg, /Nobody was woken/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('non-critical projects alert once; reminders stop after the limit', async () => {
  const { dir, hm, monitor, sent, tick, at } = rig();
  hm.addContact({ name: 'Priyanshi', phone: '+919876543210', apikey: '123456' });
  const inc = open(monitor, 'live-sufra', at()); await hm.onOpen(inc);
  tick(30); assert.equal(await hm.sweep(), 0); assert.equal(sent.length, 1);
  hm.setRules({ critical: ['live-sufra'], maxRepeats: 2, repeatMin: 5 });
  for (let i = 0; i < 6; i++) { tick(6); await hm.sweep(); }
  assert.equal(sent.length, 3, 'first alert plus 2 reminders');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('keys are encrypted at rest, numbers are masked, bad input is refused', () => {
  const { dir, hm } = rig();
  const c = hm.addContact({ name: 'Priyanshi', phone: '+919876543210', apikey: 'SECRETKEY99' });
  assert.equal(c.phone, maskPhone('+919876543210')); assert.doesNotMatch(c.phone, /9876543/);
  const disk = fs.readFileSync(path.join(dir, 'harbormaster.json'), 'utf8'); assert.doesNotMatch(disk, /SECRETKEY99/);
  assert.doesNotMatch(JSON.stringify(hm.view()), /SECRETKEY99|9876543210/);
  assert.throws(() => hm.addContact({ name: 'X', phone: '98765', apikey: '1234' }), /country code/);
  assert.throws(() => hm.addContact({ name: 'X', phone: '+919876543211', apikey: 'a b' }), /API key/);
  assert.throws(() => hm.addContact({ name: 'Y', phone: '+919876543210', apikey: '1234' }), /already/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the outside watcher is tracked, so a stopped pinger shows up', () => {
  const { dir, hm, tick } = rig();
  assert.equal(hm.view().watching, false);
  hm.beat('github-actions', { headers: { host: 'devx-harbor.vercel.app' } });
  assert.equal(hm.view().watching, true); assert.equal(hm.view().beat.source, 'github-actions');
  tick(20); assert.equal(hm.view().watching, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
