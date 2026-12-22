// Team chat: DevX Harbor inside a Telegram group. Harbor posts each outage as its own thread (a war room) with the
// likely cause and an "I'm on it" button, replies in that thread when it recovers with a short write-up, remembers how
// the last outage of the same project ended, posts the morning briefing and waiting reviews, and answers commands
// (/status, /incidents, /briefing, /ack, /oncall). Questions that are not commands go to the AI model if one is set.
// Only the one group linked from Harbor (with a one-time code) is listened to; Telegram proves each call with a secret.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const ist = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const mins = (ms) => Math.max(1, Math.round(ms / 60000));
const ms = (v) => (v == null ? 'no answer' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const WORD = { healthy: 'Up', degraded: 'Slow', down: 'Down', crashing: 'Down', stopped: 'Stopped', unknown: 'Checking' };
const DOT = { healthy: '🟢', degraded: '🟡', down: '🔴', crashing: '🔴', stopped: '⚪', unknown: '⚪' };

export function makeTeamChat({ dataDir, harbor, hm, monitor, registry, autopilot = null, llm = null, base = () => '', fetchImpl = fetch, now = () => Date.now() }) {
  const file = path.join(dataDir, 'teamchat.json');
  let S = { secret: null, linkCode: null, chatId: null, chatTitle: null, bot: null, threads: {}, writeups: {}, reviewsSeen: 0, log: [] };
  try { S = { ...S, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first run */ }
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); const t = `${file}.tmp`; fs.writeFileSync(t, JSON.stringify(S), { mode: 0o600 }); fs.renameSync(t, file); };
  const token = () => harbor.telegramToken();
  const linked = () => !!(token() && S.chatId);
  const origin = () => (base() || '').replace(/\/$/, '');
  const live = () => registry.apps.filter((a) => a.hosted);
  const app = (id) => registry.apps.find((a) => a.id === id);
  const note = (msg) => { S.log.push({ t: now(), msg }); if (S.log.length > 60) S.log.splice(0, S.log.length - 60); };

  async function tg(method, body) {
    if (!token()) throw new Error('Save a Telegram bot token first.');
    const r = await fetchImpl(`https://api.telegram.org/bot${token()}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error(j.description || `Telegram said ${r.status}`); return j.result;
  }
  const say = (text, extra = {}) => tg('sendMessage', { chat_id: S.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

  /* ---------- setting up: webhook, then a one-time code typed in the group ---------- */
  async function connect(publicUrl) {
    const me = await tg('getMe', {}); S.bot = me.username;
    S.secret = crypto.randomBytes(24).toString('hex'); S.linkCode = String(crypto.randomInt(100000, 999999));
    const url = `${(publicUrl || origin()).replace(/\/$/, '')}/tg/hook`;
    if (!/^https:\/\//.test(url)) throw new Error('Harbor needs its public https address to receive Telegram messages.');
    await tg('setWebhook', { url, secret_token: S.secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
    note(`Connected the bot @${S.bot}. Waiting for /link ${S.linkCode} in the team group.`); save();
    return view();
  }
  async function unlink() { try { if (token()) await tg('deleteWebhook', {}); } catch { /* already gone */ } S = { ...S, secret: null, linkCode: null, chatId: null, chatTitle: null }; note('Team chat disconnected.'); save(); }
  const view = () => ({ token: !!token(), bot: S.bot, connected: !!S.secret, linkCode: S.chatId ? null : S.linkCode, chat: S.chatId ? { id: S.chatId, title: S.chatTitle } : null, ai: !!llm?.configured?.(), log: S.log.slice(-15).reverse() });

  /* ---------- war rooms: one thread per outage ---------- */
  const lastTime = (inc) => monitor.incidents.filter((i) => i.app === inc.app && i.end && i.id !== inc.id).sort((a, b) => b.end - a.end)[0];
  async function onOpen(inc) {
    if (!linked() || S.threads[inc.id]) return;
    const a = app(inc.app); const prev = lastTime(inc); const wu = prev && S.writeups[prev.id];
    const lines = [`🚨 <b>${esc(a?.name || inc.app)} is down</b>`, `Since ${ist(inc.start)} IST`, '',
      inc.cause && `<b>Likely cause:</b> ${esc(inc.cause)}`, inc.fix && `<b>What to do:</b> ${esc(inc.fix)}`,
      prev && `\n🧠 <b>Last time</b> (${ist(prev.start)}): down ${mins(prev.end - prev.start)} min${prev.cause ? `, ${esc(prev.cause)}` : ''}${wu?.by ? ` ${esc(wu.by)} handled it.` : ''}`,
      '', 'Discuss it in replies to this message. Tap below when you take it.'].filter((x) => x !== undefined && x !== null && x !== false);
    try {
      const m = await say(lines.join('\n'), { reply_markup: { inline_keyboard: [[{ text: "🙋 I'm on it", callback_data: `ack:${inc.id}` }, { text: '🔁 Check again', callback_data: `chk:${inc.id}` }], [{ text: 'Open in Harbor', url: `${origin()}/#/incidents` }]] } });
      S.threads[inc.id] = { msg: m.message_id, app: inc.app }; save();
    } catch (e) { note(`Could not post the outage: ${e.message}`); save(); }
  }
  async function onClose(inc) {
    const th = S.threads[inc.id]; if (!linked() || !th) return;
    const a = app(inc.app); const al = hm.view().open.find((o) => o.id === inc.id); const took = mins((inc.end || now()) - inc.start);
    const by = S.writeups[inc.id]?.by || al?.acked?.by || null;
    S.writeups[inc.id] = { app: inc.app, start: inc.start, end: inc.end || now(), cause: inc.cause || null, fix: inc.fix || null, by };
    const text = [`✅ <b>${esc(a?.name || inc.app)} is back up</b> after ${took} min.`, '', '<b>Write-up</b>', `• Down: ${ist(inc.start)} to ${ist(inc.end || now())} IST (${took} min)`,
      inc.cause && `• Likely cause: ${esc(inc.cause)}`, `• Handled by: ${by ? esc(by) : 'nobody acknowledged'}`, inc.fix && `• Next time: ${esc(inc.fix)}`].filter(Boolean).join('\n');
    try { await say(text, { reply_to_message_id: th.msg, allow_sending_without_reply: true }); await tg('editMessageReplyMarkup', { chat_id: S.chatId, message_id: th.msg, reply_markup: { inline_keyboard: [] } }).catch(() => {}); } catch (e) { note(`Could not post the recovery: ${e.message}`); }
    th.closed = true; save();
  }
  /** Every check: tell the group about changes waiting for review, once each. */
  async function sweep() {
    if (!linked() || !autopilot) return;
    const n = autopilot.pendingCount?.() || 0;
    if (n > S.reviewsSeen) { try { await say(`📝 <b>${n} change${n > 1 ? 's' : ''} waiting for review</b> from Autopilot.\nApprove or reject them in Harbor (sign-in required, so only the team can ship).`, { reply_markup: { inline_keyboard: [[{ text: 'Open reviews', url: `${origin()}/#/reviews` }]] } }); } catch { /* next time */ } }
    if (n !== S.reviewsSeen) { S.reviewsSeen = n; save(); }
  }

  /* ---------- answering the group ---------- */
  function statusText(q = '') {
    const list = live(); const one = q && list.find((a) => a.name.toLowerCase().includes(q.toLowerCase()) || a.id.includes(q.toLowerCase()));
    if (one) {
      const v = monitor.appView(one); const inc = monitor.incidents.find((i) => i.app === one.id && !i.end);
      return [`${DOT[v.status] || '⚪'} <b>${esc(one.name)}</b>: ${WORD[v.status] || v.status}`, `Response: ${ms(v.ms)} · Uptime today: ${v.uptime24h ?? '-'}%`, one.urls[0]?.url && `Site: ${esc(one.urls[0].url)}`,
        inc && `\n<b>Open incident</b> since ${ist(inc.start)} IST${inc.cause ? `\nLikely cause: ${esc(inc.cause)}` : ''}`].filter(Boolean).join('\n');
    }
    const down = list.filter((a) => ['down', 'crashing'].includes(monitor.status[a.id]));
    return [`<b>${down.length ? `${down.length} of ${list.length} need attention` : `All ${list.length} live projects are answering`}</b>`, '',
      ...list.map((a) => { const v = monitor.appView(a); return `${DOT[v.status] || '⚪'} ${esc(a.name)}: ${['down', 'crashing'].includes(v.status) ? 'down' : ms(v.ms)}`; }), '', 'Ask /status &lt;name&gt; for one project.'].join('\n');
  }
  function incidentsText() {
    const open = monitor.incidents.filter((i) => !i.end); const recent = monitor.incidents.filter((i) => i.end && now() - i.end < 86400e3);
    if (!open.length && !recent.length) return 'No incidents in the last 24 hours. 🌊';
    return [...open.map((i) => `🔴 <b>${esc(app(i.app)?.name || i.app)}</b> down for ${mins(now() - i.start)} min${i.cause ? `\n   ${esc(i.cause)}` : ''}`), ...recent.map((i) => `✅ ${esc(app(i.app)?.name || i.app)} recovered after ${mins(i.end - i.start)} min (${ist(i.end)})`)].join('\n');
  }
  function oncallText() {
    const v = hm.view(); const on = v.contacts.filter((c) => c.on).map((c) => c.name);
    return [`<b>On call:</b> ${on.length ? esc(on.join(', ')) : 'nobody yet (add people in Harbormaster)'}`, `<b>Critical:</b> ${esc(v.projects.filter((p) => p.critical).map((p) => p.name).join(', ') || 'none')}`, `<b>Outside watch:</b> ${v.watching ? `running, last check ${mins(now() - v.beat.t)} min ago` : 'not running'}`].join('\n');
  }
  const HELP = ['I keep watch over the DevX live projects. Commands:', '/status, or /status localink: how projects are doing', '/incidents: open and recent outages', '/briefing: today\'s summary', "/ack: you're taking the open outage (stops the WhatsApp reminders)", '/oncall: who gets woken', '', 'You can also mention me with a question.'].join('\n');

  async function ack(who, incId = null) {
    const open = hm.view().open.filter((o) => !o.acked && (!incId || o.id === incId));
    if (!open.length) return incId ? 'That outage is already taken or over.' : 'Nothing is waiting for someone to take it. 🌊';
    for (const o of open) {
      await hm.ack(o.id, null, null, who); S.writeups[o.id] = { ...(S.writeups[o.id] || {}), by: who };
      const th = S.threads[o.id]; if (th) await tg('editMessageReplyMarkup', { chat_id: S.chatId, message_id: th.msg, reply_markup: { inline_keyboard: [[{ text: `✅ ${who} is on it`, callback_data: 'noop' }], [{ text: 'Open in Harbor', url: `${origin()}/#/incidents` }]] } }).catch(() => {});
    }
    save(); return `👍 ${esc(who)} is on ${esc(open.map((o) => o.name).join(', '))}. WhatsApp reminders stopped and the on-call list was told.`;
  }
  async function ask(question) {
    if (!llm?.configured?.()) return `I only know commands for now (an AI model is not connected in Harbor).\n\n${HELP}`;
    const facts = [statusText(), '', incidentsText(), '', oncallText()].join('\n').replace(/<[^>]+>/g, '');
    try {
      const out = await llm.chat([{ role: 'system', content: 'You are Harbor, the operations assistant for DevX. Answer in at most 6 short lines, plainly, using only the live facts given. If the facts do not answer the question, say so and suggest a command (/status, /incidents, /briefing, /oncall).' }, { role: 'user', content: `Live facts:\n${facts}\n\nQuestion: ${question}` }], { maxTokens: 400, temperature: 0.2, timeout: 25000 });
      return esc(String(out || '').trim()).slice(0, 3500) || 'I could not work that out.';
    } catch { return 'The AI model did not answer just now. Try a command like /status.'; }
  }

  /** Telegram calls this for every message and button press. */
  async function handle(update, secretHeader) {
    if (!S.secret || secretHeader !== S.secret) return { ok: false, status: 401 };
    const msg = update.message; const cb = update.callback_query;
    if (msg?.text) {
      const chat = msg.chat; const text = msg.text.trim(); const who = msg.from?.first_name || msg.from?.username || 'Someone';
      const [cmd0, ...rest] = text.split(/\s+/); const cmd = cmd0.toLowerCase().replace(/@\S+$/, ''); const arg = rest.join(' ');
      if (!S.chatId) {
        if (cmd === '/link' && arg === S.linkCode) { S.chatId = chat.id; S.chatTitle = chat.title || chat.username || 'private chat'; S.linkCode = null; harbor.setChannels({ telegramChat: String(chat.id) }); note(`Linked to ${S.chatTitle}.`); save(); await tg('sendMessage', { chat_id: chat.id, parse_mode: 'HTML', text: `⚓ <b>DevX Harbor is now in this chat.</b>\nOutages, recoveries, the morning briefing and waiting reviews will be posted here.\n\n${HELP}` }); }
        return { ok: true };
      }
      if (chat.id !== S.chatId) return { ok: true }; // any other chat is ignored
      const mentioned = S.bot && text.toLowerCase().includes(`@${S.bot.toLowerCase()}`);
      let reply = null;
      if (cmd === '/status') reply = statusText(arg);
      else if (cmd === '/incidents') reply = incidentsText();
      else if (cmd === '/briefing') reply = esc((await harbor.briefing(null)).text);
      else if (cmd === '/ack' || cmd === '/onit') reply = await ack(who);
      else if (cmd === '/oncall') reply = oncallText();
      else if (cmd === '/help' || cmd === '/start') reply = HELP;
      else if (mentioned) reply = await ask(text.replace(new RegExp(`@${S.bot}`, 'ig'), '').trim());
      if (reply) await say(reply, { reply_to_message_id: msg.message_id, allow_sending_without_reply: true });
      return { ok: true };
    }
    if (cb && cb.message?.chat?.id === S.chatId) {
      const who = cb.from?.first_name || cb.from?.username || 'Someone'; const [kind, incId] = String(cb.data || '').split(':');
      let answer = '';
      if (kind === 'ack') { await ack(who, incId); answer = 'Marked as yours. Thanks!'; }
      else if (kind === 'chk') { const i = monitor.incidents.find((x) => x.id === incId); answer = !i ? 'Not found.' : i.end ? 'It has recovered.' : 'Still down. Harbor keeps checking every few minutes.'; }
      await tg('answerCallbackQuery', { callback_query_id: cb.id, text: answer || ' ' }).catch(() => {});
      return { ok: true };
    }
    return { ok: true };
  }
  async function test() { if (!linked()) throw new Error('Link a group first.'); await say(`⚓ Test from DevX Harbor. ${oncallText()}`); return true; }

  return { connect, unlink, view, handle, onOpen, onClose, sweep, test, linked, statusText, incidentsText };
}
