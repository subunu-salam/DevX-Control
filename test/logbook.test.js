// Harbormaster's memory, without AI: greetings by name, team changes, follow-ups, people and meeting mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeLogbook, parseWhen, spoken } from '../lib/logbook.js';

const DAY = 86400e3;
function rig({ ai = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logbook-'));
  let t = Date.parse('2026-12-23T07:00:00Z'); // 12:30 in India
  const apps = [
    { id: 'live-elister', name: 'Elister Med', hosted: true, repo: 'acme/elister', tagline: 'Clinic management' },
    { id: 'live-local-link', name: 'Local Link', hosted: true, repo: 'acme/locallink' },
  ];
  const monitor = { status: { 'live-elister': 'healthy', 'live-local-link': 'down' }, incidents: [{ app: 'live-local-link', end: null, cause: 'The database refused requests (plan limit).' }] };
  const commits = {
    'acme/elister': [
      { hash: 'a1', subject: 'feat: add AI CFO forecast', author: 'Claude', when: new Date(t - 2 * 3600e3).toISOString() },
      { hash: 'a2', subject: 'Fix invoice totals', author: 'Priyanshi Trivedi', when: new Date(t - 5 * 3600e3).toISOString() },
      { hash: 'a3', subject: 'Update README', author: 'subunu-salam', when: new Date(t - 6 * 3600e3).toISOString() },
    ],
    'acme/locallink': [{ hash: 'b1', subject: 'Switch to Turso', author: 'Claude', when: new Date(t - 30 * DAY).toISOString() }],
  };
  const publicGit = { log: async (repo) => commits[repo] || [] };
  const book = makeLogbook({ dataDir: dir, llm: ai, monitor, registry: { apps }, publicGit, now: () => t });
  return { book, dir, advance: (ms) => { t += ms; }, now: () => t };
}

test('dates are read the way people say them, in India time', () => {
  const now = Date.parse('2026-12-23T07:00:00Z'); // a Wednesday
  assert.equal(parseWhen('meeting tomorrow', now), '2026-12-24');
  assert.equal(parseWhen('demo on Friday', now), '2026-12-25');
  assert.equal(parseWhen('call on 2 Jan', now), '2027-01-02');
  assert.equal(parseWhen('nothing here', now), null);
  assert.equal(spoken('2026-12-23', now), 'today'); assert.equal(spoken('2026-12-22', now), 'yesterday');
});

test('Subunu is greeted by name with what Priyanshi changed and how the projects are', async () => {
  const { book } = rig();
  const h = await book.hello('subunu');
  assert.match(h.say, /^Good afternoon, Subunu\./);
  assert.match(h.say, /Priyanshi made 2 changes to Elister Med/);
  assert.doesNotMatch(h.say, /subunu-salam made/i); // his own change is not news to him
  assert.match(h.say, /Local Link is down/);
  assert.equal(h.changes[0].what, 'add AI CFO forecast');
});

test('Priyanshi hears the team, not her own changes', async () => {
  const { book } = rig();
  const h = await book.hello('priyanshi');
  assert.match(h.say, /Good afternoon, Priyanshi/);
  assert.match(h.say, /Subunu made 1 change to Elister Med/);
  assert.doesNotMatch(h.say, /Priyanshi made/);
});

test('a meeting mentioned today is asked about when it is due, and the answer closes it', async () => {
  const { book, advance } = rig();
  const r = await book.talk('subunu', "I'm actually going to meet the Elister team tomorrow");
  assert.match(r.say, /a meeting with the Elister team, tomorrow/);
  assert.equal(r.saved[0].type, 'followup');
  advance(DAY);
  const h = await book.hello('subunu');
  assert.match(h.say, /You have a meeting with the Elister team today\. Has it happened yet\?/);
  const a = await book.talk('subunu', 'Yes, they want the clinic dashboard by January');
  assert.match(a.say, /saved how it went/);
  const v = book.view('subunu');
  assert.equal(v.followups[0].state, 'done');
  assert.ok(v.notes.some((n) => /clinic dashboard by January/.test(n.text) && n.project === 'Elister Med'));
  const again = await book.hello('subunu');
  assert.doesNotMatch(again.say, /Has it happened/);
});

test('people are remembered and greeted by name in meeting mode', async () => {
  const { book } = rig();
  const p = await book.talk('subunu', 'Remember that Salim is the co-founder of Elister');
  assert.match(p.say, /Salim is the co-founder of Elister Med/);
  const m = await book.talk('subunu', "I'm with the Elister founders, Salim is here");
  assert.match(m.say, /Hello Salim, welcome\. It's good to have the co-founder of Elister Med with us\./);
  assert.equal(m.meeting.project, 'Elister Med');
  const o = await book.talk('subunu', 'Give them an overview');
  assert.match(o.say, /Elister Med, Clinic management, is live/);
  const done = await book.talk('subunu', 'The meeting is over');
  assert.match(done.say, /Meeting ended/); assert.equal(done.meeting, null);
});

test('development and business notes go to the right memory', async () => {
  const { book } = rig();
  await book.talk('priyanshi', 'Remember that we moved Local Link to a new Turso database');
  await book.talk('priyanshi', 'We decided to pitch the Healthcare Twin to Elister in January');
  const v = book.view('priyanshi');
  const dev = v.notes.find((n) => /Turso/.test(n.text)); const biz = v.notes.find((n) => /Healthcare Twin/.test(n.text));
  assert.equal(dev.kind, 'dev'); assert.equal(dev.project, 'Local Link');
  assert.equal(biz.kind, 'biz'); assert.equal(biz.project, 'Elister Med');
});

test('memory survives a restart', async () => {
  const { book, dir } = rig();
  await book.talk('subunu', 'Remember that Aisha is the CEO of Jumbo Travels');
  const again = makeLogbook({ dataDir: dir, monitor: { status: {}, incidents: [] }, registry: { apps: [] } });
  assert.equal(again.view('subunu').people[0].name, 'Aisha');
});

test('with an AI connected, its saves are applied and meeting mode follows it', async () => {
  const ai = { configured: () => true, json: async (msgs) => { assert.match(msgs[0].content, /Harbormaster/); return { say: 'Hello Salim, welcome to DevX.', people: [{ name: 'Salim', role: 'co-founder', org: 'Elister Med' }], remember: [{ kind: 'biz', text: 'Met Elister founders', project: 'Elister Med' }], followups: [{ text: 'send the proposal', due: '2026-12-26', project: 'Elister Med' }], meeting: { project: 'Elister Med', present: ['Salim'] } }; } };
  const { book } = rig({ ai });
  const r = await book.talk('subunu', 'Salim from Elister is here');
  assert.equal(r.say, 'Hello Salim, welcome to DevX.'); assert.equal(r.ai, true);
  assert.equal(r.meeting.present[0], 'Salim');
  const v = book.view('subunu'); assert.equal(v.people[0].role, 'co-founder'); assert.equal(v.followups[0].due, '2026-12-26');
});

test('if the AI fails, Harbormaster still answers from its own rules', async () => {
  const ai = { configured: () => true, json: async () => { throw new Error('quota'); } };
  const { book } = rig({ ai });
  const r = await book.talk('subunu', "What's the update on Local Link?");
  assert.match(r.say, /Local Link is currently down/); assert.equal(r.ai, false);
});
