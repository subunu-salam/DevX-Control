// Harbormaster's memory, without AI: greetings by name, team changes, follow-ups, people and meeting mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeLogbook, parseWhen, parseTime, spokenTime, spoken } from '../lib/logbook.js';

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
  assert.match(h.say, /^Hi Subunu, how are you doing\?/);
  assert.match(h.say, /Priyanshi made 2 changes to Elister Med/);
  assert.doesNotMatch(h.say, /subunu-salam made/i); // his own change is not news to him
  assert.match(h.say, /Local Link is down/);
  assert.equal(h.changes[0].what, 'add AI CFO forecast');
});

test('Priyanshi hears the team, not her own changes', async () => {
  const { book } = rig();
  const h = await book.hello('priyanshi');
  assert.match(h.say, /^Hi Priyanshi, how are you doing\?/);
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
  assert.match(m.say, /Hi Salim, how are you\? It's good to have the co-founder of Elister Med with us\./);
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
  const r = await book.talk('subunu', 'Let me tell you about the Elister visit');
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

test('times are read the way people say them', () => {
  assert.equal(parseTime('meeting at 12 PM'), '12:00'); assert.equal(parseTime('call at 3:30pm'), '15:30');
  assert.equal(parseTime('demo at 3'), '15:00'); assert.equal(parseTime('at noon'), '12:00'); assert.equal(parseTime('tomorrow'), null);
  assert.equal(spokenTime('12:00'), '12 PM'); assert.equal(spokenTime('15:30'), '3:30 PM');
});

test("the meeting Subunu mentioned is raised at its hour, and 'they are with me' greets the guests", async () => {
  const { book, advance } = rig(); // 12:30 in India on the 23rd
  await book.talk('subunu', 'Remember that Salim is the founder of Elister');
  const r = await book.talk('subunu', 'Tomorrow we have the Elister meeting at 12 PM');
  assert.match(r.say, /tomorrow at 12 PM/);
  advance(DAY - 3 * 3600e3); // 09:30 next day: too early to ask, only a reminder
  const early = await book.hello('subunu');
  assert.match(early.say, /Just a reminder: you have .*Elister meeting at 12 PM today/);
  assert.doesNotMatch(early.say, /Are you in the meeting/);
  advance(150 * 60000); // 12:00
  const h = await book.hello('subunu');
  assert.match(h.say, /^Hi Subunu, how are you doing\?/);
  assert.match(h.say, /You have .*Elister meeting at 12 PM\. Are you in it now\?$/);
  const a = await book.talk('subunu', "Yeah, I'm in the meeting, they are with me");
  assert.match(a.say, /Hi Salim, how are you\? It's good to have the founder of Elister Med with us\./);
  assert.equal(a.meeting.project, 'Elister Med');
  assert.equal(book.view('subunu').followups[0].state, 'done');
});

test('anyone named as being here is greeted, known or not', async () => {
  const { book } = rig();
  const a = await book.talk('subunu', 'Suhail is with me');
  assert.match(a.say, /^Hi Suhail, how are you\?/);
});

test('tasks given to the team are tracked, explained, and greeted back to the person', async () => {
  const { book } = rig();
  const a = await book.talk('subunu', 'Assign the Local Link database fix to Suhail by Friday');
  assert.match(a.say, /Suhail is on the Local Link database fix, due Friday/);
  const w = await book.talk('subunu', 'What is Suhail working on?');
  assert.match(w.say, /Suhail is on the Local Link database fix/);
  const i = await book.talk('subunu', 'Any issues on Local Link?');
  assert.match(i.say, /Local Link is down/);
  const s = await book.talk('subunu', 'How is Local Link going?');
  assert.match(s.say, /In progress: Suhail on the Local Link database fix/);
  const h = await book.hello('suhail');
  assert.match(h.say, /^Hi Suhail, how are you doing\?.*You have 1 task from the team: the Local Link database fix/);
  const d = await book.talk('subunu', 'Suhail finished the Local Link database fix');
  assert.match(d.say, /Marked done/);
});

test('issues are explained with who is on them, and kept discreet while a guest is in the meeting', async () => {
  const { book } = rig();
  await book.talk('subunu', 'Assign the Local Link database fix to Suhail by Friday');
  const r = await book.talk('subunu', 'What are the issues in Local Link?');
  assert.match(r.say, /Local Link is down: the database refused requests \(plan limit\)\. Being handled: Suhail is on the Local Link database fix, due/);
  await book.talk('subunu', 'Remember that Salim is the founder of Elister');
  await book.talk('subunu', "I'm in a meeting with the Elister team, Salim is with me");
  const m = await book.talk('subunu', 'What are the issues in Local Link?');
  assert.doesNotMatch(m.say, /plan limit|Suhail/);
  assert.match(m.say, /after the meeting/);
});

test('"Tomorrow we have the Elister meeting at 12 PM" is kept as "the Elister meeting"', async () => {
  const { book } = rig();
  const r = await book.talk('subunu', 'Tomorrow we have the Elister meeting at 12 PM');
  assert.match(r.say, /^Done\. I'll remind you tomorrow at 12 PM: the Elister meeting\./);
});

test('"meeting at 7:40, set a reminder and update me when it starts" said at 7:38 PM rings at 7:40 PM and waits for the answer', async () => {
  const { book, advance } = rig(); advance(7 * 3600e3 + 8 * 60e3); // 19:38 in India
  const r = await book.talk('subunu', 'okay so that thing is I have a meeting schedule at 7:40 can you just set a reminder and update me when it starts');
  assert.match(r.say, /remind you today at 7:40 PM: a meeting/);
  const [u] = book.upcoming('subunu'); assert.equal(u.time, '19:40'); assert.equal(u.at, Date.parse('2026-12-23T14:10:00Z'));
  advance(2 * 60e3);
  const ring = book.ring('subunu', u.id);
  assert.match(ring.say, /^Subunu, it's 7:40 PM\. A meeting is starting now\. Are you in it\?/);
  assert.deepEqual(book.upcoming('subunu').map((x) => x.kind), ['debrief']); // next: "how did it go?" at 8:40 PM
  const snooze = await book.talk('subunu', 'remind me again in 10 minutes');
  assert.match(snooze.say, /remind you again at 7:50 PM/);
  assert.equal(book.upcoming('subunu')[0].time, '19:50');
});

test('reminders said in other ways', async () => {
  const { book, advance } = rig(); advance(7 * 3600e3 + 8 * 60e3); // 19:38
  assert.match((await book.talk('subunu', 'remind me to call Salim in 10 minutes')).say, /today at 7:48 PM: a call with Salim/);
  assert.match((await book.talk('subunu', 'I have a call with the Jumbo team at 9')).say, /today at 9 PM: a call with the Jumbo team/);
  assert.match((await book.talk('subunu', 'set a reminder for the standup at 10 am')).say, /tomorrow at 10 AM: the standup/);
});

test('a new reminder said while another waits for an answer stays a new reminder', async () => {
  const { book, advance } = rig(); advance(7 * 3600e3 + 8 * 60e3); // 19:38
  await book.talk('subunu', 'I have a meeting at 7:40');
  advance(2 * 60e3); book.ring('subunu', book.upcoming('subunu')[0].id);
  const r = await book.talk('subunu', 'remind me to call Salim in 10 minutes');
  assert.match(r.say, /today at 7:50 PM: a call with Salim/);
  const again = await book.talk('subunu', 'remind me again in 20 minutes');
  assert.match(again.say, /^Okay, I'll remind you again at 8 PM\./); // the 7:40 meeting was still waiting for an answer
  assert.match((await book.talk('subunu', 'remind me again in 5 minutes')).say, /remind you today at 7:45 PM: your reminder/);
});

test('guests: "Salim from Elister is here" greets Salim, not Elister', async () => {
  const { book } = rig();
  await book.talk('subunu', 'Remember that Salim is the founder of Elister');
  assert.match((await book.talk('subunu', 'Salim from Elister is here')).say, /^Hi Salim, how are you\? It's good to have the founder of Elister/);
});
