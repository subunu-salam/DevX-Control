// Harbormaster: the always-on watch. When a live project goes down it checks again to be sure, then sends every
// on-call contact a WhatsApp message (CallMeBot) with the likely cause and a personal acknowledge link. Critical
// projects (LocaLink by default) are repeated until someone acknowledges or the project recovers.
// Keys are stored encrypted with VAULT_KEY; phone numbers are only ever shown masked.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PHONE = /^\+[1-9]\d{7,14}$/;
const APIKEY = /^[A-Za-z0-9]{4,24}$/;
const LOG_CAP = 300;
export const maskPhone = (p) => (p ? `${p.slice(0, 3)} ${'•'.repeat(Math.max(0, p.length - 7))}${p.slice(-4)}` : '');
const ist = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export function makeHarbormaster({ dataDir, key, monitor, registry, fetchImpl = fetch, probe, now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), base = () => '' }) {
  const file = path.join(dataDir, 'harbormaster.json');
  const blank = () => ({ contacts: [], critical: null, repeatMin: 10, maxRepeats: 3, confirmSec: 20, alerts: {}, log: [], sent: [], beat: null, base: null });
  let S = blank();
  try { S = { ...S, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first run */ }
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); const t = `${file}.tmp`; fs.writeFileSync(t, JSON.stringify(S), { mode: 0o600 }); fs.renameSync(t, file); };
  const k = crypto.createHash('sha256').update(`harbormaster:${key || 'no-key'}`).digest();
  const seal = (v) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', k, iv); const e = Buffer.concat([c.update(String(v)), c.final()]); return [iv, c.getAuthTag(), e].map((b) => b.toString('base64')).join('.'); };
  const unseal = (v) => { try { const [iv, tag, e] = String(v).split('.').map((b) => Buffer.from(b, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', k, iv); d.setAuthTag(tag); return Buffer.concat([d.update(e), d.final()]).toString(); } catch { return null; } };
  const sign = (...parts) => crypto.createHmac('sha256', k).update(parts.join('|')).digest('base64url').slice(0, 16);
  const app = (id) => registry.apps.find((a) => a.id === id);
  const log = (kind, msg, extra = {}) => { S.log.push({ t: now(), kind, msg, ...extra }); if (S.log.length > LOG_CAP) S.log.splice(0, S.log.length - LOG_CAP); };
  const origin = () => (S.base || base() || '').replace(/\/$/, '');
  probe ||= async (url) => {
    try { const r = await fetchImpl(url, { redirect: 'follow', headers: { 'user-agent': 'DevX-Harbor/1.0 (Harbormaster)' }, signal: AbortSignal.timeout(15000) }); return { ok: r.status < 400, status: r.status }; } catch (e) { return { ok: false, status: 0, err: e.name }; }
  };

  const isCritical = (id) => (Array.isArray(S.critical) ? S.critical.includes(id) : /local\s*-?link/i.test(app(id)?.name || id));
  const live = () => registry.apps.filter((a) => a.hosted);
  const ackUrl = (incId, cid) => (origin() ? `${origin()}/ack/${encodeURIComponent(incId)}/${cid}/${sign(incId, cid)}` : null);

  /** One WhatsApp message through CallMeBot. Returns true when CallMeBot accepted it. */
  async function whatsapp(c, text) {
    const apikey = unseal(c.key); if (!apikey) return false;
    const u = `https://api.callmebot.com/whatsapp.php?${new URLSearchParams({ phone: c.phone, text, apikey })}`;
    let ok = false, status = 0;
    try { const r = await fetchImpl(u, { signal: AbortSignal.timeout(20000) }); status = r.status; const body = await r.text().catch(() => ''); ok = r.ok && !/error|invalid|not allowed/i.test(body.slice(0, 400)); } catch { /* network */ }
    S.sent.push({ t: now(), to: c.name, ok, status }); if (S.sent.length > 40) S.sent.splice(0, S.sent.length - 40);
    return ok;
  }
  /** Sends to every on-call contact, one after another (CallMeBot limits bursts). text may be a function of the contact. */
  async function broadcast(text, { except = null } = {}) {
    const to = S.contacts.filter((c) => c.on && c.id !== except); let ok = 0;
    for (const [i, c] of to.entries()) { if (i) await wait(1500); if (await whatsapp(c, typeof text === 'function' ? text(c) : text)) ok++; }
    return { to: to.length, ok };
  }

  const alertText = (inc, a, c, reminder) => [
    reminder ? `DevX Harbor: ${a.name} is STILL DOWN (reminder ${reminder} of ${S.maxRepeats}).` : `DevX Harbor ALERT: ${a.name} is DOWN.`,
    `Since ${ist(inc.start)} IST.`,
    inc.cause && `Likely cause: ${inc.cause}`,
    inc.fix && `What to do: ${inc.fix}`,
    ackUrl(inc.id, c.id) && `Tap to say you are on it: ${ackUrl(inc.id, c.id)}`,
  ].filter(Boolean).join('\n');

  /** Called by the monitor when it opens an incident. Re-checks once before waking anyone. */
  async function onOpen(inc) {
    const a = app(inc.app); if (!a || S.alerts[inc.id]) return;
    const url = a.urls?.find((u) => u.probe !== false)?.url || a.urls?.[0]?.url;
    S.alerts[inc.id] = { app: inc.app, first: now(), last: 0, count: 0, acked: null, blip: false, closed: false }; save();
    if (url && S.confirmSec > 0) {
      await wait(S.confirmSec * 1000);
      const again = await probe(url);
      if (again.ok) { S.alerts[inc.id].blip = true; log('blip', `${a.name} failed one check, then answered ${again.status}. Nobody was woken.`, { app: inc.app }); save(); return; }
    }
    const al = S.alerts[inc.id];
    if (!S.contacts.some((c) => c.on)) { log('alert', `${a.name} is down. No on-call contact is set, so no WhatsApp was sent.`, { app: inc.app, inc: inc.id }); save(); return; }
    const r = await broadcast((c) => alertText(inc, a, c, 0));
    al.last = now(); al.count = 1;
    log('alert', `${a.name} is down. WhatsApp sent to ${r.ok} of ${r.to}.${isCritical(inc.app) ? ' Critical: repeats until someone acknowledges.' : ''}`, { app: inc.app, inc: inc.id, level: r.ok ? 'bad' : 'warn' });
    save();
  }

  /** Called by the monitor when the project answers again. */
  async function onClose(inc) {
    const al = S.alerts[inc.id]; if (!al || al.closed) return;
    al.closed = true; save();
    if (al.blip || !al.count) return;
    const a = app(inc.app); const mins = Math.max(1, Math.round(((inc.end || now()) - inc.start) / 60000));
    const r = await broadcast(`DevX Harbor: ${a?.name || inc.app} is back up after ${mins} min.${al.acked ? ` ${al.acked.by} was on it.` : ''}`);
    log('recovered', `${a?.name || inc.app} recovered after ${mins} min. WhatsApp sent to ${r.ok} of ${r.to}.`, { app: inc.app, inc: inc.id, level: 'ok' }); save();
  }

  /** Repeats alerts for critical projects nobody has acknowledged yet. Safe to call on every check. */
  async function sweep() {
    const t = now(); let n = 0;
    for (const [id, al] of Object.entries(S.alerts)) {
      if (al.closed || al.blip || al.acked || !al.count || !isCritical(al.app) || al.count > S.maxRepeats) continue;
      const inc = monitor.incidents.find((i) => i.id === id); if (!inc || inc.end) continue;
      if (t - al.last < S.repeatMin * 60000) continue;
      const a = app(al.app); const reminder = al.count; al.last = t; al.count++; save();
      const r = await broadcast((c) => alertText(inc, a, c, reminder));
      log('repeat', `${a.name} still down, nobody has acknowledged. Reminder ${reminder} of ${S.maxRepeats} sent to ${r.ok} of ${r.to}.`, { app: al.app, inc: id, level: 'bad' }); n++;
    }
    // an outage removed as a false alarm closes its alert too
    let gone = 0; for (const [id, al] of Object.entries(S.alerts)) if (!al.closed && !monitor.incidents.some((i) => i.id === id)) { al.closed = true; gone++; }
    // forget old alerts
    for (const [id, al] of Object.entries(S.alerts)) if (al.closed && t - al.first > 14 * 86400e3) delete S.alerts[id];
    if (n || gone) save();
    return n;
  }

  /** Someone tapped the link in their WhatsApp message. */
  async function ack(incId, cid, sig, by = null) {
    const c = S.contacts.find((x) => x.id === cid); const al = S.alerts[incId];
    if (!al || (!by && (!c || sig !== sign(incId, cid)))) return { ok: false };
    const a = app(al.app); const inc = monitor.incidents.find((i) => i.id === incId);
    if (al.acked) return { ok: true, already: true, app: a?.name, by: al.acked.by, closed: !!inc?.end };
    al.acked = { by: by || c.name, at: now() }; save();
    log('ack', `${al.acked.by} acknowledged ${a?.name || al.app}. Reminders stopped.`, { app: al.app, inc: incId, level: 'ok' });
    if (!inc?.end) await broadcast(`DevX Harbor: ${al.acked.by} is on ${a?.name || al.app}. No more reminders for this outage.`, { except: c?.id });
    save();
    return { ok: true, app: a?.name, by: al.acked.by, closed: !!inc?.end };
  }

  /** The outside pinger (GitHub Actions) or Vercel cron called in. */
  function beat(source, req) {
    if (!S.base && req?.headers?.host && !/localhost|127\.0\.0\.1/.test(req.headers.host)) S.base = `https://${req.headers.host}`;
    const down = live().filter((a) => ['down', 'crashing'].includes(monitor.status[a.id])).map((a) => a.name);
    const gap = S.beat ? now() - S.beat.t : null;
    S.beat = { t: now(), source };
    log('watch', down.length ? `Checked ${live().length} projects: ${down.join(', ')} down.` : `Checked ${live().length} projects: all answering.`, { source, gap, level: down.length ? 'bad' : 'ok' });
    save();
  }

  function view() {
    const t = now(); const beatAge = S.beat ? t - S.beat.t : null;
    return {
      contacts: S.contacts.map(({ id, name, phone, on }) => ({ id, name, phone: maskPhone(phone), on })),
      rules: { critical: live().filter((a) => isCritical(a.id)).map((a) => a.id), auto: !Array.isArray(S.critical), repeatMin: S.repeatMin, maxRepeats: S.maxRepeats, confirmSec: S.confirmSec },
      projects: live().map((a) => ({ id: a.id, name: a.name, status: monitor.status[a.id] || 'unknown', critical: isCritical(a.id) })),
      beat: S.beat, watching: beatAge != null && beatAge < 15 * 60000, beatAge,
      open: Object.entries(S.alerts).filter(([, al]) => !al.closed && !al.blip).map(([id, al]) => ({ id, app: al.app, name: app(al.app)?.name || al.app, first: al.first, count: al.count, acked: al.acked, critical: isCritical(al.app) })),
      log: S.log.slice(-120).reverse(), sent: S.sent.slice(-12).reverse(), ackLinks: !!origin(),
    };
  }

  function addContact({ name, phone, apikey }) {
    name = String(name || '').trim().slice(0, 40); phone = String(phone || '').replace(/[\s()-]/g, ''); apikey = String(apikey || '').trim();
    if (!name) throw new Error('Add a name, so alerts can say who is on it.');
    if (!PHONE.test(phone)) throw new Error('Use the full WhatsApp number with the country code, like +919876543210.');
    if (!APIKEY.test(apikey)) throw new Error('Paste the CallMeBot API key from the WhatsApp reply (letters and digits only).');
    if (S.contacts.length >= 8) throw new Error('Up to 8 on-call contacts.');
    if (S.contacts.some((c) => c.phone === phone)) throw new Error('That number is already on the list.');
    const c = { id: crypto.randomBytes(3).toString('hex'), name, phone, key: seal(apikey), on: true };
    S.contacts.push(c); save(); return { id: c.id, name, phone: maskPhone(phone), on: true };
  }
  function updateContact(id, { on }) { const c = S.contacts.find((x) => x.id === id); if (!c) throw new Error('No such contact.'); if (on !== undefined) c.on = !!on; save(); }
  function removeContact(id) { S.contacts = S.contacts.filter((c) => c.id !== id); save(); }
  function setRules({ critical, repeatMin, maxRepeats, confirmSec }) {
    if (critical !== undefined) S.critical = critical === null ? null : [...new Set(critical)].filter((id) => live().some((a) => a.id === id));
    if (repeatMin !== undefined) S.repeatMin = Math.min(60, Math.max(3, Math.round(+repeatMin) || 10));
    if (maxRepeats !== undefined) S.maxRepeats = Math.min(10, Math.max(0, Math.round(+maxRepeats) || 0));
    if (confirmSec !== undefined) S.confirmSec = Math.min(60, Math.max(0, Math.round(+confirmSec) || 0));
    save();
  }
  function setBase(url) { if (/^https:\/\/[a-z0-9.-]+$/i.test(url || '') && !/localhost/.test(url)) { S.base = url; save(); } }
  async function test(who = null) {
    const r = await broadcast(`DevX Harbor test from Harbormaster. If a live project goes down you will get a message like this, with the likely cause and a link to say you are on it.`);
    log('test', `Test message sent to ${r.ok} of ${r.to}${who ? ` by ${who}` : ''}.`, { level: r.ok === r.to && r.to ? 'ok' : 'warn' }); save();
    return r;
  }

  const isOpen = (id) => !!S.alerts[id] && !S.alerts[id].blip && !S.alerts[id].closed;
  return { isOpen, onOpen, onClose, sweep, ack, beat, view, addContact, updateContact, removeContact, setRules, setBase, test, isCritical, ackUrl, sign };
}
