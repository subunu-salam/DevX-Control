import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTeamChat } from '../lib/teamchat.js';
import { makeHarbormaster } from '../lib/harbormaster.js';

function rig({ ai = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-'));
  const apps = [{ id: 'live-local-link', name: 'Local Link', hosted: true, containers: [], urls: [{ url: 'https://www.locallink.shop', probe: true }] }, { id: 'live-sufra', name: 'Sufra POS', hosted: true, containers: [], urls: [{ url: 'https://sufra.example.com', probe: true }] }];
  const registry = { apps, byId: new Map(apps.map((a) => [a.id, a])) };
  const monitor = { incidents: [], status: { 'live-local-link': 'down', 'live-sufra': 'healthy' }, appView: (a) => ({ status: monitor.status[a.id], ms: a.id === 'live-sufra' ? 120 : null, uptime24h: 99 }) };
  const calls = []; let channels = {};
  const fetchImpl = async (u, o) => { const method = u.split('/').pop(); const body = JSON.parse(o.body); calls.push({ method, body }); return { ok: true, status: 200, json: async () => ({ ok: true, result: method === 'getMe' ? { username: 'devx_harbor_bot' } : method === 'sendMessage' ? { message_id: 100 + calls.length } : true }) }; };
  const harbor = { telegramToken: () => '123:abc', setChannels: (b) => { channels = { ...channels, ...b }; }, briefing: async () => ({ text: 'DevX Harbor briefing, Tuesday\n- All good' }) };
  const hm = makeHarbormaster({ dataDir: dir, key: 'k', monitor, registry, fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'ok' }), probe: async () => ({ ok: false, status: 500 }), wait: async () => {} });
  const autopilot = { n: 0, pendingCount() { return this.n; } };
  const tc = makeTeamChat({ dataDir: dir, harbor, hm, monitor, registry, autopilot, llm: ai, base: () => 'https://devx-harbor.vercel.app', fetchImpl });
  return { dir, tc, hm, monitor, calls, autopilot, channels: () => channels };
}
const msg = (chatId, text, first = 'Priyanshi') => ({ message: { message_id: 7, chat: { id: chatId, title: 'DevX team' }, from: { first_name: first }, text } });

test('the group is linked only with the one-time code, and only that group is heard', async () => {
  const { dir, tc, calls, channels } = rig();
  const v = await tc.connect('https://devx-harbor.vercel.app');
  const hook = calls.find((c) => c.method === 'setWebhook'); assert.equal(hook.body.url, 'https://devx-harbor.vercel.app/tg/hook'); assert.ok(hook.body.secret_token);
  const secret = hook.body.secret_token;
  assert.equal((await tc.handle(msg(-5, `/link ${v.linkCode}`), 'wrong')).status, 401, 'a call without the secret is refused');
  await tc.handle(msg(-5, '/link 000000'), secret); assert.equal(tc.linked(), false, 'a wrong code links nothing');
  await tc.handle(msg(-5, `/link ${v.linkCode}`), secret); assert.equal(tc.linked(), true); assert.equal(channels().telegramChat, '-5', 'the briefing now goes to the group');
  const before = calls.length; await tc.handle(msg(-99, '/status'), secret); assert.equal(calls.length, before, 'another chat is ignored');
  await tc.handle(msg(-5, '/status'), secret); assert.match(calls.at(-1).body.text, /1 of 2 need attention/);
  await tc.handle(msg(-5, '/status sufra'), secret); assert.match(calls.at(-1).body.text, /Sufra POS<\/b>: Up/);
  await tc.handle(msg(-5, '/briefing'), secret); assert.match(calls.at(-1).body.text, /briefing/);
  await tc.handle(msg(-5, '@devx_harbor_bot is localink ok?'), secret); assert.match(calls.at(-1).body.text, /AI model is not connected/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an outage becomes a thread: I am on it stops reminders, recovery posts a write-up, the next outage remembers it', async () => {
  const { dir, tc, hm, monitor, calls, autopilot } = rig();
  const v = await tc.connect('https://devx-harbor.vercel.app'); const secret = calls.find((c) => c.method === 'setWebhook').body.secret_token;
  await tc.handle(msg(-5, `/link ${v.linkCode}`), secret);
  hm.addContact({ name: 'Salam', phone: '+971501234567', apikey: 'abc123' });
  const inc = { id: 'I-1', app: 'live-local-link', start: Date.now() - 600000, end: null, cause: 'Turso refuses requests.', fix: 'Check Turso usage.' }; monitor.incidents.push(inc);
  await hm.onOpen(inc); assert.equal(hm.isOpen('I-1'), true); await tc.onOpen(inc);
  const post = calls.filter((c) => c.method === 'sendMessage').at(-1); assert.match(post.body.text, /Local Link is down/); assert.match(post.body.text, /Turso/);
  assert.equal(post.body.reply_markup.inline_keyboard[0][0].callback_data, 'ack:I-1');
  await tc.handle({ callback_query: { id: 'cb1', data: 'ack:I-1', from: { first_name: 'Priyanshi' }, message: { chat: { id: -5 } } } }, secret);
  assert.equal(hm.view().open[0].acked.by, 'Priyanshi'); assert.ok(calls.some((c) => c.method === 'editMessageReplyMarkup' && /Priyanshi is on it/.test(JSON.stringify(c.body))));
  inc.end = Date.now(); await tc.onClose(inc);
  const wu = calls.filter((c) => c.method === 'sendMessage').at(-1); assert.match(wu.body.text, /back up<\/b> after 10 min/); assert.match(wu.body.text, /Handled by: Priyanshi/); assert.ok(wu.body.reply_to_message_id, 'posted in the same thread');
  const again = { id: 'I-2', app: 'live-local-link', start: Date.now(), end: null, cause: 'Server error.' }; monitor.incidents.push(again); await tc.onOpen(again);
  assert.match(calls.filter((c) => c.method === 'sendMessage').at(-1).body.text, /Last time.*Priyanshi handled it/s);
  autopilot.n = 2; await tc.sweep(); assert.match(calls.at(-1).body.text, /2 changes waiting for review/); const n = calls.length; await tc.sweep(); assert.equal(calls.length, n, 'told once');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('questions go to the AI model with live facts when one is connected', async () => {
  let seen = ''; const ai = { configured: () => true, chat: async (m) => { seen = m[1].content; return 'Local Link is down because Turso refuses requests.'; } };
  const { dir, tc, calls } = rig({ ai }); const v = await tc.connect('https://devx-harbor.vercel.app'); const secret = calls.find((c) => c.method === 'setWebhook').body.secret_token;
  await tc.handle(msg(-5, `/link ${v.linkCode}`), secret); await tc.handle(msg(-5, '@devx_harbor_bot why is localink down?'), secret);
  assert.match(seen, /Local Link/); assert.match(calls.at(-1).body.text, /Turso/);
  fs.rmSync(dir, { recursive: true, force: true });
});
