// One scenario per rule in lib/playbook.js. Times are India time (UTC+5:30).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeLogbook, allTimes } from '../lib/logbook.js';
import { PLAYBOOK } from '../lib/playbook.js';

const at = (hhmm, day = '2026-12-29') => { const [h, m] = hhmm.split(':').map(Number); return Date.parse(`${day}T00:00:00Z`) + ((h * 60 + m) - 330) * 60e3; };
function rig({ ai = null, start = '09:00' } = {}) {
  let t = at(start);
  const apps = [{ id: 'live-elister', name: 'Elister Med', hosted: true }, { id: 'live-local-link', name: 'Local Link', hosted: true }];
  const book = makeLogbook({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pb-')), monitor: { status: { 'live-elister': 'healthy', 'live-local-link': 'healthy' }, incidents: [] }, registry: { apps }, publicGit: { log: async () => [] }, llm: ai, now: () => t });
  return { book, go: (hhmm, day) => { t = at(hhmm, day); }, say: async (x) => (await book.talk('subunu', x)).say };
}
const notes = (book) => book._state().notes.map((n) => n.text);

test('every rule in the playbook has a title, a when and a then', () => {
  assert.ok(PLAYBOOK.length >= 12);
  for (const r of PLAYBOOK) { assert.ok(r.id && r.title && r.when && r.then, r.id); }
});

test('debrief-on-open: a meeting at 12, Harbor reopened at 2, it asks how it went, without "you told me"', async () => {
  const { book, go, say } = rig();
  await say('Remember that Salim is the co-founder of Elister Med');
  await say('I have a meeting with the Elister team at 12 PM today');
  go('14:00');
  const h = await book.hello('subunu');
  assert.match(h.say, /^Hi Subunu, how are you doing\?/);
  assert.match(h.say, /You had a meeting with the Elister team today at 12 PM, right\? How did it go\? Tell me the useful points and I'll note them down\.$/);
  assert.doesNotMatch(h.say, /you told me|stored|my memory/i);
});

test('debrief-capture: every point saved, "X will" becomes a task, the next meeting a reminder, until "that\'s all"', async () => {
  const { book, go, say } = rig();
  await say('I have a meeting with the Elister team at 12 PM today');
  go('14:00'); await book.hello('subunu');
  assert.match(await say('It went well. They want the accounts module live by 15 January and they liked the new dashboard'),
    /^Good to hear\. I've noted that they want the accounts module live by 15 January and they liked the new dashboard\. Anything else from the meeting\?$/);
  assert.match(await say('Suhail will send them the pricing proposal by Friday. Next meeting is on Monday at 4 PM'),
    /I've set a task for Suhail and a reminder for the next meeting on Monday at 4 PM\. Anything else/);
  assert.match(await say("no that's all"), /^Thanks\. Everything from a meeting with the Elister team is saved, 4 points in all\.$/);
  const n = notes(book);
  assert.ok(n.includes('A meeting with the Elister team (29 Dec): They want the accounts module live by 15 January'));
  assert.ok(n.includes('A meeting with the Elister team (29 Dec): They liked the new dashboard'));
  assert.equal(book._state().tasks[0].who, 'Suhail');
  const next = book.view('subunu').followups.find((f) => /next meeting/.test(f.text)); assert.equal(next.time, '16:00'); assert.equal(next.due, '2027-01-04');
  go('15:00'); assert.doesNotMatch((await book.hello('subunu')).say, /How did it go/); // asked once it is talked through: never again
});

test('debrief-on-open: "later" asks again two hours on; at most twice', async () => {
  const { book, go, say } = rig();
  await say('I have a call with Jumbo at 11 am');
  go('13:00'); assert.match((await book.hello('subunu')).say, /How did it go/);
  assert.match(await say('later'), /ask you about it a bit later/);
  go('14:00'); assert.doesNotMatch((await book.hello('subunu')).say, /How did it go/);
  go('15:30'); assert.match((await book.hello('subunu')).say, /How did it go/);
  await say('not now');
  go('18:00'); assert.doesNotMatch((await book.hello('subunu')).say, /How did it go/); // two asks, then it stops
});

test('debrief-missed: cancelled with no date asks for one; the answer sets the new reminder', async () => {
  const { book, go, say } = rig();
  await say('I have a meeting with the Elister team at 12 PM today');
  go('14:00'); await book.hello('subunu');
  assert.match(await say('It got cancelled'), /didn't happen\. Is there a new date for it\?/);
  assert.match(await say('Thursday at 3 pm'), /^Rescheduled\. I'll remind you on Thursday at 3 PM: a meeting with the Elister team\./);
});

test('debrief-missed: postponed with the new day in the same sentence', async () => {
  const { book, go, say } = rig();
  await say('I have a meeting with the Elister team at 12 PM today');
  go('14:00'); await book.hello('subunu');
  assert.match(await say('It was postponed to tomorrow at 11 am'), /didn't happen\. I'll remind you tomorrow at 11 AM: a meeting with the Elister team\./);
});

test('live-check: opening Harbor during the meeting asks if you are in it, and guests are greeted', async () => {
  const { book, go, say } = rig();
  await say('Remember that Salim is the co-founder of Elister Med');
  await say('I have a meeting with the Elister team at 12 PM today');
  go('12:10');
  assert.match((await book.hello('subunu')).say, /You have a meeting with the Elister team at 12 PM\. Are you in it now\?$/);
  assert.match(await say("Yes I'm in the meeting, they are with me"), /Hi Salim, how are you\? It's good to have the co-founder of Elister Med with us\./);
});

test('meeting-end: "the meeting is over" asks how it went straight away', async () => {
  const { book, go, say } = rig();
  await say('I have a meeting with the Elister team at 12 PM today');
  go('12:05'); await book.hello('subunu'); await say("I'm in the meeting, Salim is with me");
  go('12:50');
  assert.match(await say('The meeting is over'), /^Meeting ended\. How did it go\?/);
  assert.match(await say('They want a demo of the pharmacy module'), /I've noted that they want a demo of the pharmacy module/);
});

test('remind-later: opening Harbor in the morning mentions the meeting later today', async () => {
  const { book, go, say } = rig();
  await say('I have a meeting with the Elister team at 4 pm today');
  go('10:00'); assert.match((await book.hello('subunu')).say, /Just a reminder: you have a meeting with the Elister team at 4 PM today\./);
});

test('reminder-set: Harbor sets reminders itself, even with an AI that answers badly', async () => {
  const badAi = { configured: () => true, json: async () => ({ say: 'Okay.' }), chat: async () => 'Okay.' };
  const { say, go, book } = rig({ ai: badAi });
  go('19:38');
  assert.match(await say('okay so that thing is I have a meeting schedule at 7:40 can you just set a reminder and update me when it starts'), /^Done\. I'll remind you today at 7:40 PM: a meeting\./);
  assert.match(await say('remind me to call Salim in 10 minutes'), /today at 7:48 PM: a call with Salim/);
  assert.equal(book.upcoming('subunu').filter((x) => x.kind === 'start').length, 2);
});

test('reminder-confirm: two times heard, it asks before saving; "yes" saves', async () => {
  const { say, go, book } = rig(); go('20:03');
  assert.deepEqual(allTimes("did you understand that time it's 20.08 sorry 4 like call me and remind me at 8:00 p.m. today"), ['20:08', '20:00']);
  const r = await say("did you understand that time it's 20.08 sorry 4 like call me and remind me at 8:00 p.m. today");
  assert.match(r, /^I heard more than one time there\. Did you mean .+ at 8 PM\? Say yes, or tell me the right time\.$/);
  assert.equal(book.upcoming('subunu').length, 0);
  assert.match(await say('no, 8:04'), /^Done\. I'll remind you today at 8:04 PM/);
});

test('reminder-confirm: a time already passed today offers tomorrow', async () => {
  const { say, go } = rig(); go('20:30');
  assert.match(await say('remind me about the standup at 9 am today'), /^9 AM has already passed today\. Did you mean the standup tomorrow at 9 AM, or a different time\?$/);
  assert.match(await say('yes'), /^Done\. I'll remind you tomorrow at 9 AM: the standup\./);
});

test('reminder-ring and debrief-ring: at the start it asks if you are in it; at the end, how it went', async () => {
  const { book, go, say } = rig();
  await say('I have a meeting with the Elister team at 12 PM today');
  const [start, end] = book.upcoming('subunu');
  assert.equal(start.kind, 'start'); assert.equal(end.kind, 'debrief'); assert.equal(end.at - start.at, 3600e3);
  go('12:00'); assert.match(book.ring('subunu', start.id, 'start').say, /it's 12 PM\. A meeting with the Elister team is starting now\. Are you in it\?/);
  go('13:00'); assert.match(book.ring('subunu', end.id, 'debrief').say, /should be over by now\. How did it go\?/);
  assert.match(await say('Good, they signed the contract'), /I've noted that they signed the contract/);
});

test('tasks: "Suhail will ... by Friday" and "I will ..." are tracked', async () => {
  const { say, book } = rig();
  assert.match(await say('Suhail will fix the Local Link database by Friday'), /^Got it\. Suhail will fix the Local Link database, due/);
  assert.match(await say('I will share the deck tomorrow'), /^Got it\. Subunu will share the deck, due tomorrow/);
  assert.match(await say('It will rain tomorrow'), /^(?!Got it)/);
  assert.equal(book._state().tasks.length, 2);
});

test('ai-role: an empty AI answer is never shown as "Okay."', async () => {
  const emptyAi = { configured: () => true, json: async () => ({ say: '' }), chat: async () => '' };
  const { say } = rig({ ai: emptyAi });
  const r = await say('How is the team doing this week?');
  assert.notEqual(r.trim(), 'Okay.'); assert.ok(r.length > 20);
});

test('scheduling: every example in the rulebook saves the right day, time and end', async () => {
  const cases = [
    ['09:00', 'I have a meeting with the Elister team at 12 PM today', '2026-12-29 12:00 a meeting with the Elister team'],
    ['09:00', 'Tomorrow we have the Elister meeting at 12 PM', '2026-12-30 12:00 the Elister meeting'],
    ['19:38', 'Meeting at 7:40', '2026-12-29 19:40 a meeting'],
    ['10:00', 'Call with Jumbo at 9', '2026-12-29 21:00 a call with Jumbo'],
    ['10:00', 'Remind me to call Salim in 10 minutes', '2026-12-29 10:10 a call with Salim'],
    ['10:00', 'Demo for Nexus on Friday at 3', '2027-01-01 15:00 a demo for Nexus'],
    ['09:00', 'I have a meeting from 12 to 1:30 with the Elister team', '2026-12-29 12:00-13:30 a meeting with the Elister team'],
    ['09:00', 'Client call at 3 pm till 4:30', '2026-12-29 15:00-16:30 the client call'],
    ['09:00', 'Schedule a meeting with Salim tomorrow at 11', '2026-12-30 11:00 a meeting with Salim'],
  ];
  for (const [clock, said, want] of cases) {
    const { book, go } = rig(); go(clock);
    await book.talk('subunu', said);
    const f = book.view('subunu').followups[0];
    assert.equal(`${f.due} ${f.time}${f.end ? `-${f.end}` : ''} ${f.text}`, want, said);
  }
});

test('scheduling: a meeting with an end time is asked about at that end time', async () => {
  const { book } = rig();
  await book.talk('subunu', 'I have a meeting from 12 to 1:30 with the Elister team');
  const end = book.upcoming('subunu').find((x) => x.kind === 'debrief');
  assert.equal(end.at, at('13:30'));
});
