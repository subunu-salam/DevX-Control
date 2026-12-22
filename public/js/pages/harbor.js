// DevX Harbor pages: Briefing, Incidents, Health, Plan limits, Settings check, Client pages and the TV wall.
// They use the same panels, chips and buttons as the rest of the console, so the layout stays familiar.
import { h, clear, icon, fmt, toast, copy, confirmDialog, actionBtn, modal, STATUS_LABEL, flagMark } from '../ui.js';
import { api } from '../api.js';
import { getStage } from '../stage.js';
import { inView, position } from '../lib/fleetscale.js';

const head = (eyebrow, title, lede, ...right) => h('header', { class: 'page-head' }, h('div', {}, h('div', { class: 'hud-eyebrow' }, eyebrow), h('h1', {}, title), h('p', { class: 'lede' }, lede)), right.length ? h('div', { class: 'row wrap hb-actions' }, ...right) : '');
const panel = (title, ...kids) => h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, title), h('span', { class: 'grow' })), h('div', { class: 'hb-body' }, ...kids));
const empty = (title, body) => h('div', { class: 'empty' }, h('b', {}, title), h('p', { class: 'muted' }, body));
const loading = () => h('div', { class: 'skeleton', style: { height: '140px' } });
const failed = (e) => h('div', { class: 'banner bad' }, icon('alert'), h('span', {}, e.message));
const LEVEL_ICON = { bad: 'alert', warn: 'clock', ok: 'check', info: 'activity' };
const STATE_WORD = { healthy: 'Up', degraded: 'Partly up', down: 'Down', crashing: 'Down', unknown: 'Checking', stopped: 'Stopped' };
const dot = (s) => h('i', { class: 'hb-dot', dataset: { s } });
const ago = (t) => (t ? fmt.ago(t) : '-');
const lasted = (i) => fmt.dur((i.end || Date.now()) - i.start);

/** The same score ring Autopilot uses, with the grade inside. */
function ring(score, gradeLetter, size = 72) {
  const R = 30, C = 2 * Math.PI * R;
  return h('svg', { viewBox: '0 0 80 80', width: size, height: size, class: 'ring hb-ring', dataset: { g: gradeLetter || '' }, role: 'img', 'aria-label': score == null ? 'Not enough data yet' : `Health ${score} out of 100, grade ${gradeLetter}` },
    h('circle', { cx: 40, cy: 40, r: R, class: 'trk', fill: 'none', 'stroke-width': 7 }),
    score != null && h('circle', { cx: 40, cy: 40, r: R, class: 'val', fill: 'none', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-dasharray': `${(C * score) / 100} ${C}`, transform: 'rotate(-90 40 40)' }),
    h('text', { x: 40, y: 40, 'text-anchor': 'middle', class: 'hb-score' }, score == null ? '-' : String(score)),
    h('text', { x: 40, y: 56, 'text-anchor': 'middle', class: 'hb-grade' }, gradeLetter ? `Grade ${gradeLetter}` : ''));
}

/* ------------------------------------------------------------------ Briefing */
export function briefingPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Briefing' }]);
  const body = h('div', { class: 'stack' }, loading()); let data = null;
  const speak = actionBtn({ ic: 'mic', label: 'Read aloud', onClick: () => {
    if (!('speechSynthesis' in window)) return toast('This browser cannot read aloud', 'bad');
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
    const u = new SpeechSynthesisUtterance(data.items.map((i) => i.text.replace(/\bms\b/g, 'milliseconds')).join(' ')); u.rate = 1.02; u.lang = 'en-IN'; speechSynthesis.speak(u);
  } });
  const send = ctx.me.admin && actionBtn({ ic: 'bell', label: 'Send now', cls: 'primary', onClick: async () => {
    try { const r = await api('/harbor/briefing/send', { method: 'POST' }); toast(r.sent ? 'Briefing sent' : r.reason, r.sent ? 'ok' : 'bad'); } catch (e) { toast(e.message, 'bad'); }
  } });
  async function load() {
    try { data = await api('/harbor/briefing'); } catch (e) { clear(body).append(failed(e)); return; }
    const list = h('ul', { class: 'hb-items' }, data.items.map((i) => h('li', { dataset: { l: i.level } }, icon(LEVEL_ICON[i.level] || 'activity', 18), h('span', {}, i.app ? h('a', { href: `#/app/${i.app}` }, i.text) : i.text))));
    const table = h('div', { class: 'tbl' }, h('table', { class: 'hb-brief-tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Project'), h('th', {}, 'Status'), h('th', { class: 'r' }, 'Response'), h('th', { class: 'r' }, 'Uptime, 24 h'), h('th', { class: 'r' }, 'Health'))),
      h('tbody', {}, data.rows.map((r) => h('tr', {}, h('td', {}, h('a', { href: `#/app/${r.id}` }, h('b', {}, r.name))), h('td', {}, dot(r.status), ' ', STATE_WORD[r.status] || r.status), h('td', { class: 'r mono' }, fmt.ms(r.ms)), h('td', { class: 'r mono' }, fmt.pct(r.uptime24h, 1)), h('td', { class: 'r' }, r.score == null ? '-' : h('a', { href: '#/health', class: 'hb-grade-chip', dataset: { g: r.grade } }, `${r.grade} ${r.score}`)))))));
    clear(body).append(h('section', { class: 'panel hb-today' }, h('div', { class: 'panel-head' }, h('h2', {}, data.when), h('span', { class: 'grow' })), list), panel('Projects', table));
    if (data.channels) body.append(channelsPanel(data.channels));
  }
  load();
  return { el: h('div', { class: 'stack' }, head('Every morning at 8:00 IST', 'Daily briefing', 'What needs your attention today, across every live project. It is also sent to Telegram or your team chat each morning, and alerts go out the moment a project goes down.', speak, send), body), title: 'Briefing', destroy() { if ('speechSynthesis' in window) speechSynthesis.cancel(); } };
}

/** Where alerts and the briefing go. Tokens are stored encrypted and never shown again. */
function channelsPanel(c) {
  const tok = h('input', { class: 'field', type: 'password', autocomplete: 'off', placeholder: c.telegram ? 'Saved. Paste a new one to replace it' : '123456:ABC... from @BotFather' });
  const chat = h('input', { class: 'field', value: c.telegramChat && c.telegramChat !== 'set on the host' ? c.telegramChat : '', placeholder: c.telegramChat === 'set on the host' ? 'Set on the host' : 'Chat ID, for example -1001234567890' });
  const hook = h('input', { class: 'field', type: 'url', placeholder: c.webhook ? `Saved: ${c.webhook}` : 'https://hooks.slack.com/... or a Discord or Google Chat webhook' });
  const state = h('span', { class: `chip ${c.ready ? 'ok' : 'warn'}` }, c.ready ? 'Ready' : 'Not set up');
  const save = actionBtn({ ic: 'check', label: 'Save', cls: 'primary', onClick: async () => {
    const b = { telegramChat: chat.value }; if (tok.value) b.telegramToken = tok.value; if (hook.value) b.webhook = hook.value;
    try { const v = await api('/harbor/channels', { method: 'PUT', body: b }); tok.value = ''; hook.value = ''; state.className = `chip ${v.ready ? 'ok' : 'warn'}`; state.textContent = v.ready ? 'Ready' : 'Not set up'; toast('Saved', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  } });
  const test = actionBtn({ ic: 'bolt', label: 'Send a test', onClick: async () => { try { const r = await api('/harbor/channels/test', { method: 'POST' }); toast(r.sent ? 'Test sent. Check your chat.' : 'Nothing was sent. Save a channel first.', r.sent ? 'ok' : 'bad'); } catch (e) { toast(e.message, 'bad'); } } });
  return h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Where alerts and the briefing go'), h('span', { class: 'grow' }), state),
    h('div', { class: 'hb-body stack' },
      h('div', { class: 'hb-form' },
        h('label', { class: 'lbl' }, 'Telegram bot token', tok), h('label', { class: 'lbl' }, 'Telegram chat ID', chat),
        h('label', { class: 'lbl hb-wide' }, 'Or a webhook (Slack, Discord, Google Chat, n8n)', hook)),
      h('div', { class: 'row wrap' }, save, test),
      h('p', { class: 'muted small' }, c.cron ? 'The briefing is sent every morning at about 8:00 IST. Alerts go out when a check sees a change. For checks every few minutes, point a free uptime pinger at /cron/check with the header Authorization: Bearer and the CRON_SECRET value from Vercel.' : 'Set CRON_SECRET in the host settings to send the briefing every morning.')));
}

/* ------------------------------------------------------------------ Incidents */
export function incidentsPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Incident operations room' }]);
  const sit = h('section', { class: 'ir-sit' }); const tiles = h('div', { class: 'ir-tiles' }); const view = h('section', { class: 'ir-view' }); const term = h('pre', { class: 'hterm ir-term' }); const line = h('ol', { class: 'ir-line' }); const body = h('div', { class: 'stack' });
  const stage = getStage(); view.append(stage.el, h('span', { class: 'ir-live' }, h('i'), 'Live view'));
  const el = h('div', { class: 'stack' },
    h('div', { class: 'ir-top' }, h('div', { class: 'ir-left' }, sit, tiles), view),
    h('div', { class: 'ir-bottom' },
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Live log'), h('span', { class: 'grow' }), h('span', { class: 'muted small' }, 'checks, alerts and changes')), term),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Incident timeline'), h('span', { class: 'grow' }), h('span', { class: 'muted small' }, 'last 7 days')), line)),
    h('h2', { class: 'hb-sub' }, 'Every incident, explained'), body);
  function card(i) {
    const recheck = actionBtn({ ic: 'refresh', label: 'Check the cause again', sm: true, onClick: async () => { try { await api(`/harbor/incidents/${i.id}/explain`, { method: 'POST' }); load(); } catch (e) { toast(e.message, 'bad'); } } });
    return h('article', { class: `panel hb-inc ${i.end ? 'closed' : 'open'}` },
      h('div', { class: 'row wrap' }, h('span', { class: `chip ${i.end ? 'ok' : 'bad'}` }, i.end ? `Resolved after ${lasted(i)}` : `Ongoing for ${lasted(i)}`), h('a', { class: 'hb-inc-name', href: `#/app/${i.app}` }, i.name), h('span', { class: 'grow' }), h('time', { class: 'muted small', datetime: new Date(i.start).toISOString(), title: new Date(i.start).toLocaleString() }, `Started ${ago(i.start)}`)),
      i.cause ? h('div', { class: 'hb-cause' }, h('div', { class: 'k' }, 'Likely cause'), h('p', {}, i.cause), h('div', { class: 'k' }, 'What to do'), h('p', {}, i.fix)) : h('p', { class: 'muted' }, 'Working out the cause...'),
      i.evidence?.length ? h('details', { class: 'hb-ev' }, h('summary', {}, 'What the check saw'), h('ul', {}, i.evidence.map((e) => h('li', {}, e)))) : '',
      !i.end && ctx.me.admin ? h('div', { class: 'row' }, recheck) : '');
  }
  async function load() {
    const [ri, rm, re] = await Promise.allSettled([api('/harbor/incidents'), ctx.me.admin ? api('/harbor/master') : Promise.resolve(null), api('/events?limit=30')]);
    if (ri.status !== 'fulfilled') { clear(body).append(failed(ri.reason)); return; }
    const all = ri.value.incidents; const open = all.filter((i) => !i.end); const done = all.filter((i) => i.end); const f = ctx.state?.fleet || ctx.fleet;
    const live = f.apps.filter((a) => a.hosted); const msL = live.map((a) => a.ms).filter((v) => v != null); const avg = msL.length ? Math.round(msL.reduce((x, y) => x + y, 0) / msL.length) : null;
    const week = all.filter((i) => Date.now() - i.start < 7 * 86400e3); const fixed = week.filter((i) => i.end); const mttr = fixed.length ? fixed.reduce((x, i) => x + (i.end - i.start), 0) / fixed.length : null;
    const m = rm.status === 'fulfilled' ? rm.value : null;
    // the situation
    const first = open[0];
    clear(sit).append(open.length
      ? h('div', { class: 'ir-alarm' }, h('span', { class: 'ir-tag' }, icon('alert', 14), 'Live incident'), h('h1', {}, `${open.length} ${open.length === 1 ? 'project needs' : 'projects need'} attention`),
        h('p', {}, open.map((i) => i.name).join(', '), ` ${open.length === 1 ? 'is' : 'are'} down`, first.cause ? `. ${first.cause}` : '.'),
        h('div', { class: 'row wrap' }, h('a', { class: 'btn primary', href: `#/app/${first.app}` }, 'Open ', first.name), m?.open?.length ? h('span', { class: 'ir-note' }, m.open[0].acked ? `${m.open[0].acked.by} is on it` : m.open[0].count ? `WhatsApp sent ${fmt.ago(m.open[0].first)}, nobody has acknowledged yet` : 'Nobody is on call, so no WhatsApp was sent') : ''))
      : h('div', { class: 'ir-calm' }, h('span', { class: 'ir-tag ok' }, icon('shieldcheck', 14), 'All clear'), h('h1', {}, 'No open incidents'), h('p', {}, `Every live project answered its last check.${done.length ? ` Last outage: ${done[0].name}, ${ago(done[0].end)}.` : ''}`)));
    const tile = (k, v, sub, cls = '') => h('div', { class: `stat ${cls}` }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v), sub ? h('small', {}, sub) : '');
    clear(tiles).append(
      tile('Avg response', avg == null ? '-' : `${avg} ms`, `${live.length} live projects`),
      tile('Answering', `${live.length - open.length} / ${live.length}`, '', open.length ? 'bad' : ''),
      tile('Incidents, 7 days', String(week.length)),
      tile('Time to recover', mttr == null ? '-' : fmt.dur(mttr), 'average, 7 days'),
      tile('People on call', m ? String(m.contacts.filter((c) => c.on).length) : '-', m ? (m.watching ? 'watch running' : 'watch not running') : '', m && !m.watching ? 'warn' : ''),
      tile('Alerts sent', m ? String(m.sent.length) : '-', 'recent WhatsApp messages'));
    stage.show(first ? 'ship' : 'box', first?.app || null); stage.fleet(inView(f, 'live'), position);
    // live log: Harbormaster's own log merged with app events, newest first
    const rows = [...(m?.log || []).map((x) => ({ t: x.t, l: x.level || (x.kind === 'watch' ? 'ok' : 'info'), who: 'harbormaster', msg: x.msg })), ...(re.status === 'fulfilled' ? re.value.data : []).map((e) => ({ t: e.t, l: e.level, who: e.type || 'monitor', msg: e.msg }))].sort((a, b) => b.t - a.t).slice(0, 40);
    clear(term).append(...rows.map((r) => h('div', { dataset: { l: r.l } }, h('span', { class: 't' }, new Date(r.t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' })), ' ', h('span', { class: 'a' }, `${r.who.padEnd(12).slice(0, 12)}`), ' ', r.msg)));
    clear(line).append(...(week.length ? week.slice(0, 14).map((i) => h('li', { class: i.end ? 'done' : 'open' }, h('time', {}, new Date(i.start).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })),
      h('div', {}, h('b', {}, i.end ? `${i.name} recovered` : `${i.name} down`), h('span', {}, i.end ? `Down for ${lasted(i)}` : `Ongoing for ${lasted(i)}`), i.cause ? h('p', {}, i.cause) : ''))) : [h('li', { class: 'none' }, h('div', {}, h('span', {}, 'No incidents in the last 7 days.')))]));
    clear(body).append(...(all.length ? [...open, ...done.slice(0, 20)].map(card) : [empty('No incidents yet', 'When a project stops answering, it appears here with the likely cause and what to do.')]));
  }
  load(); const timer = setInterval(load, 20000);
  return { el, title: 'Incidents', update() {}, destroy() { clearInterval(timer); stage.el.remove(); } };
}

/* ------------------------------------------------------------------ Health */
export function healthPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Health' }]);
  const body = h('div', { class: 'hb-grid' }, loading());
  (async () => {
    let r; try { r = await api('/harbor/health'); } catch (e) { clear(body).append(failed(e)); return; }
    if (!r.projects.length) { clear(body).append(empty('No live projects', 'Add a live project to see its health score.')); return; }
    const rows = r.projects.slice().sort((a, b) => (a.health.score ?? 101) - (b.health.score ?? 101));
    clear(body).append(...rows.map((p) => h('article', { class: 'panel hb-health' },
      h('div', { class: 'row' }, ring(p.health.score, p.health.grade), h('div', { class: 'grow', style: { minWidth: 0 } }, h('a', { class: 'hb-inc-name', href: `#/app/${p.id}` }, p.name), h('div', { class: 'muted small' }, dot(p.status), ' ', STATE_WORD[p.status] || p.status, p.ms != null ? `, ${fmt.ms(p.ms)}` : ''))),
      h('ul', { class: 'hb-parts' }, p.health.parts.map((x) => h('li', { class: x.id === p.health.weakest && x.got < x.max ? 'weak' : '' }, h('span', {}, x.label), h('div', { class: 'meter' }, h('i', { style: { width: `${(x.got / x.max) * 100}%` } })), h('small', {}, x.note)))))));
  })();
  return { el: h('div', { class: 'stack' }, head('One number per project', 'Health score', 'Out of 100, from uptime over 7 days, typical speed, certificate, recent incidents and open code findings. Parts with no data yet are left out rather than guessed.'), body), title: 'Health' };
}

/* ------------------------------------------------------------------ Plan limits */
export function limitsPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Plan limits' }]);
  const body = h('div', { class: 'stack' }, loading(), h('p', { class: 'muted small' }, 'Reading each project\'s code to see which services it uses. The first time takes a little while.'));
  const WORD = { hit: ['bad', 'Limit hit'], watch: ['warn', 'Keep an eye on it'], ok: ['ok', 'No limit seen'] };
  (async () => {
    let r; try { r = await api('/harbor/limits'); } catch (e) { clear(body).append(failed(e)); return; }
    const order = { hit: 0, watch: 1, ok: 2 }; const rows = r.projects.slice().sort((a, b) => order[a.state] - order[b.state]);
    const hits = rows.filter((x) => x.state === 'hit').length;
    clear(body).append(h('div', { class: `banner ${hits ? 'bad' : 'ok'}` }, icon(hits ? 'alert' : 'shieldcheck'), h('span', {}, hits ? `${hits} project${hits > 1 ? 's are' : ' is'} failing because a service ran out of its plan.` : 'No project is failing because of a plan limit right now.')),
      ...rows.map((p) => h('article', { class: 'panel hb-limit' },
        h('div', { class: 'row wrap' }, h('a', { class: 'hb-inc-name', href: `#/app/${p.id}` }, p.name), h('span', { class: `chip ${WORD[p.state][0]}` }, WORD[p.state][1]), h('span', { class: 'grow' }), p.url && h('a', { class: 'muted small', href: p.url, target: '_blank', rel: 'noopener noreferrer' }, p.url.replace(/^https:\/\//, ''))),
        p.note && h('p', { class: 'hb-note' }, p.note), p.readError && h('p', { class: 'muted small' }, `Could not read the repo: ${p.readError}`),
        h('div', { class: 'hb-providers' }, p.providers.length ? p.providers.map((s) => h('div', { class: `hb-prov ${s.hit ? 'hit' : ''}` }, h('div', { class: 'row' }, h('b', {}, s.name), h('span', { class: 'chip' }, s.kind), h('span', { class: 'grow' }), h('a', { class: 'btn sm', href: s.usage, target: '_blank', rel: 'noopener noreferrer' }, 'Usage', icon('external', 13))), h('p', { class: 'muted small' }, s.free))) : h('p', { class: 'muted small' }, 'No outside services found in the code.')))));
  })();
  return { el: h('div', { class: 'stack' }, head('Before a free plan breaks a site', 'Plan limits', 'Which outside services each project depends on, what happens on their free plans, and whether any of them is the reason a site is failing right now.'), body), title: 'Plan limits' };
}

/* ------------------------------------------------------------------ Settings check */
export function settingsCheckPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Settings check' }]);
  const live = ctx.fleet.apps.filter((a) => a.hosted && a.repo); const out = h('div', { class: 'stack' }); const results = new Map();
  const tokens = h('div');
  async function paintTokens() {
    let c; try { c = await api('/harbor/channels'); } catch { return; }
    const vt = h('input', { class: 'field', type: 'password', autocomplete: 'off', placeholder: c.vercel ? 'Saved. Paste a new one to replace it' : 'Vercel token (Account settings, Tokens)' });
    const team = h('input', { class: 'field', value: c.vercelTeam || '', placeholder: 'Vercel team ID, starts with team_ (if the projects are in a team)' });
    const rk = h('input', { class: 'field', type: 'password', autocomplete: 'off', placeholder: c.render ? 'Saved. Paste a new one to replace it' : 'Render API key (Account settings, API keys)' });
    clear(tokens).append(panel('Compare with the host', h('p', { class: 'muted small' }, 'With a read token, the check also lists settings the code needs but the host does not have. Values are never read or shown, only the names.'),
      h('div', { class: 'hb-form' }, h('label', { class: 'lbl' }, 'Vercel token', vt), h('label', { class: 'lbl' }, 'Vercel team ID', team), h('label', { class: 'lbl' }, 'Render API key', rk)),
      h('div', { class: 'row' }, actionBtn({ ic: 'check', label: 'Save', onClick: async () => { const b = { vercelTeam: team.value }; if (vt.value) b.vercelToken = vt.value; if (rk.value) b.renderKey = rk.value; try { await api('/harbor/channels', { method: 'PUT', body: b }); vt.value = ''; rk.value = ''; toast('Saved', 'ok'); paintTokens(); } catch (e) { toast(e.message, 'bad'); } } }))));
  }
  const group = (title, names, level, empty_) => h('div', { class: 'hb-group', dataset: { l: level } }, h('div', { class: 'k' }, title, ' ', h('span', { class: 'chip' }, names == null ? '?' : String(names.length))), names == null ? h('p', { class: 'muted small' }, empty_) : names.length ? h('div', { class: 'hb-names' }, names.map((n) => h('code', {}, n))) : h('p', { class: 'muted small' }, 'None.'));
  function paint() {
    clear(out).append(...live.map((a) => {
      const r = results.get(a.id);
      const btn = actionBtn({ ic: 'scan', label: r ? 'Check again' : 'Check', sm: true, onClick: () => check(a.id) });
      return h('article', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, a.name), h('span', { class: 'muted small mono' }, a.repo), h('span', { class: 'grow' }), r?.busy ? h('span', { class: 'chip' }, 'Reading the repo...') : btn),
        !r || r.busy ? '' : r.error ? h('div', { class: 'hb-body' }, h('p', { class: 'muted' }, r.error)) : h('div', { class: 'hb-body hb-groups' },
          group('Missing on the host', r.missingOnHost, 'bad', r.host.error || 'Not compared.'),
          group('Used in the code, not in .env.example', r.notInExample, 'warn'),
          group('In .env.example, never used', r.unused, 'info'),
          h('p', { class: 'muted small hb-wide' }, `${r.used.length} settings read by the code. ${r.host.count != null ? `${r.host.count} set on ${r.host.source}.` : ''}`)));
    }));
  }
  async function check(id) { results.set(id, { busy: true }); paint(); try { results.set(id, await api(`/harbor/settings-check/${id}`)); } catch (e) { results.set(id, { error: e.message }); } paint(); }
  const all = actionBtn({ ic: 'scan', label: 'Check all', cls: 'primary', onClick: async () => { for (const a of live) await check(a.id); } });
  paint(); paintTokens();
  return { el: h('div', { class: 'stack' }, head('Before a deploy breaks', 'Settings check', 'Finds settings (environment variables) that a project\'s code reads but its host is missing, plus ones the example file forgot or no longer needs.', all), live.length ? out : empty('No live projects with a repo', 'Link a GitHub repo to a live project first.'), tokens), title: 'Settings check' };
}

/* ------------------------------------------------------------------ Client pages */
export function clientsPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Client pages' }]);
  const live = ctx.fleet.apps.filter((a) => a.hosted); const list = h('div', { class: 'stack' }, loading());
  const name = h('input', { class: 'field', placeholder: 'Client name, for example Al Yasmeen Trading' });
  const picks = live.map((a) => ({ a, box: h('input', { type: 'checkbox' }), label: h('input', { class: 'field sm', value: a.name, 'aria-label': `Name shown to the client for ${a.name}` }) }));
  const create = actionBtn({ ic: 'plus', label: 'Create status page', cls: 'primary', onClick: async () => {
    const chosen = picks.filter((p) => p.box.checked);
    try { await api('/harbor/pages', { method: 'POST', body: { title: name.value, apps: chosen.map((p) => p.a.id), names: Object.fromEntries(chosen.map((p) => [p.a.id, p.label.value])) } }); name.value = ''; picks.forEach((p) => { p.box.checked = false; }); toast('Status page created', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
  } });
  const month = new Date().toISOString().slice(0, 7);
  async function demo(p) {
    if (!await confirmDialog({ title: `Create a demo login for ${p.title}?`, body: 'It can only view the projects on this page. It cannot restart, deploy, see settings or reach other clients. You can remove it later under Users.', confirm: 'Create login' })) return;
    try {
      const u = await api(`/harbor/pages/${p.slug}/demo-login`, { method: 'POST' }); let m;
      const box = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' }, h('h2', {}, 'Demo login created'), h('p', { class: 'muted' }, 'Share it with the client. The password is shown only now.'),
        h('div', { class: 'hb-cred' }, h('span', {}, 'Address'), h('code', {}, location.origin), h('span', {}, 'Username'), h('code', {}, u.name), h('span', {}, 'Password'), h('code', {}, u.password)),
        h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn', onclick: () => copy(`${location.origin}\nUsername: ${u.name}\nPassword: ${u.password}`, 'Login copied') }, icon('copy', 16), 'Copy'), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Done')));
      m = modal(box);
    } catch (e) { toast(e.message, 'bad'); }
  }
  async function load() {
    let r; try { r = await api('/harbor/pages'); } catch (e) { clear(list).append(failed(e)); return; }
    clear(list);
    if (!r.pages.length) { list.append(empty('No client pages yet', 'Create one above. Each client gets a public link with their projects\' status and uptime, and a monthly report you can save as a PDF.')); return; }
    for (const p of r.pages) {
      const url = `${location.origin}/status/${p.slug}`; const m = h('input', { class: 'field sm', type: 'month', value: month, 'aria-label': 'Report month' });
      list.append(h('article', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, p.title), h('span', { class: 'grow' }), h('button', { class: 'btn sm icon ghost danger', title: 'Delete page', 'aria-label': `Delete the page for ${p.title}`, onclick: async () => { if (await confirmDialog({ title: `Delete the page for ${p.title}?`, body: 'The public link stops working. Demo logins stay until you remove them under Users.', confirm: 'Delete', danger: true })) { await api(`/harbor/pages/${p.slug}`, { method: 'DELETE' }); load(); } } }, icon('trash', 16))),
        h('div', { class: 'hb-body stack' },
          h('div', { class: 'hb-names' }, p.apps.map((id) => h('span', { class: 'chip' }, p.names[id]))),
          h('div', { class: 'row wrap' }, h('code', { class: 'hb-link' }, url), h('button', { class: 'btn sm', onclick: () => copy(url, 'Link copied') }, icon('copy', 14), 'Copy link'), h('a', { class: 'btn sm', href: url, target: '_blank', rel: 'noopener' }, 'Open', icon('external', 13))),
          h('div', { class: 'row wrap' }, m, h('button', { class: 'btn sm primary', onclick: () => window.open(`/api/v1/harbor/report/${p.slug}?month=${m.value}`, '_blank', 'noopener') }, icon('download', 14), 'Monthly report'), h('button', { class: 'btn sm', onclick: () => demo(p) }, icon('user', 14), 'Create demo login')))));
    }
  }
  load();
  return { el: h('div', { class: 'stack' }, head('Share status with clients', 'Client pages', 'A public status page per client with only their projects, uptime and incidents, a monthly report to send as a PDF, and a view-only login for demos.'),
    panel('New client page', h('label', { class: 'lbl' }, 'Client', name), h('div', { class: 'k' }, 'Projects to show, and the name the client sees'), h('div', { class: 'hb-picks' }, picks.map((p) => h('label', { class: 'hb-pick' }, p.box, h('span', {}, p.a.name), p.label))), h('div', { class: 'row' }, create)),
    list), title: 'Client pages' };
}

/* ------------------------------------------------------------------ TV wall */
export function wallPage(ctx) {
  ctx.crumbs([]);
  document.documentElement.classList.add('walled');
  const clock = h('time', { class: 'hb-clock' }); const date = h('div', { class: 'muted' }); const headline = h('h1');
  const tiles = h('div', { class: 'hb-tiles' }); const ticker = h('div', { class: 'hb-wall-ticker' }); const box = h('div', { class: 'hb-wall-scene' });
  const stage = getStage(); stage.show('box'); stage.pick((id) => ctx.go(`/app/${id}`)); box.append(stage.el);
  let health = {};
  const tickClock = () => { const d = new Date(); clock.textContent = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }); date.textContent = `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}, IST`; };
  const timer = setInterval(tickClock, 15000); tickClock();
  async function pull() {
    try { health = (await api('/harbor/summary')).health; } catch { /* keep the last one */ }
    try { const r = await api('/harbor/incidents'); const open = r.incidents.filter((i) => !i.end); clear(ticker).append(open.length ? h('div', { class: 'hb-wall-alert' }, icon('alert', 22), h('span', {}, open.map((i) => `${i.name}: ${i.cause || 'not answering'}`).join('   |   '))) : h('div', { class: 'hb-wall-ok' }, icon('shieldcheck', 22), h('span', {}, 'No open incidents'))); } catch { /* next time */ }
    update(ctx.state.fleet);
  }
  const poll = setInterval(pull, 60000); pull();
  function update(f) {
    const apps = inView(f, 'live'); stage.fleet(apps, position);
    const bad = apps.filter((a) => ['down', 'crashing', 'degraded'].includes(a.status));
    headline.textContent = bad.length ? `${bad.length} of ${apps.length} need${bad.length === 1 ? 's' : ''} attention` : `All ${apps.length} projects are up`; headline.dataset.bad = bad.length ? '1' : '';
    clear(tiles).append(...apps.slice().sort((a, b) => ['down', 'crashing', 'degraded'].includes(b.status) - ['down', 'crashing', 'degraded'].includes(a.status)).map((a) => {
      const g = health[a.id]; return h('a', { class: 'hb-tile', href: `#/app/${a.id}`, dataset: { s: a.status } }, h('div', { class: 'row' }, dot(a.status), h('b', {}, a.name), h('span', { class: 'grow' }), g?.grade ? h('span', { class: 'hb-grade-chip', dataset: { g: g.grade } }, g.grade) : ''), h('div', { class: 'hb-tile-n' }, ['down', 'crashing'].includes(a.status) ? 'Down' : fmt.ms(a.ms)), h('div', { class: 'muted small' }, `${fmt.pct(a.uptime24h, 1)} up today`));
    }));
  }
  const exit = () => { if (document.fullscreenElement) document.exitFullscreen(); ctx.go('/'); };
  const el = h('div', { class: 'hb-wall' },
    h('header', { class: 'hb-wall-head' }, h('div', { class: 'row' }, h('span', { class: 'hb-wall-logo' }, flagMark()), h('div', {}, h('b', {}, 'DevX Harbor'), date)), headline, h('div', { class: 'row' }, clock,
      h('button', { class: 'btn', type: 'button', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()) }, icon('grid', 16), 'Full screen'),
      h('button', { class: 'btn', type: 'button', onclick: exit }, icon('x', 16), 'Exit'))),
    h('div', { class: 'hb-wall-main' }, box, tiles), ticker);
  update(ctx.state.fleet);
  return { el, update, title: 'TV wall', destroy() { clearInterval(timer); clearInterval(poll); document.documentElement.classList.remove('walled'); stage.el.remove(); } };
}

