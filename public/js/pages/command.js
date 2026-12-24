// Live Harbor Command: the port itself is the overview. Each ship is a live project, its distance from the berth is its
// answer time, and a project that is down lies at anchor with a red beacon. Around it: what needs attention now,
// whether Harbormaster is watching, and recent activity.
import { h, clear, icon, fmt } from '../ui.js';
import { api } from '../api.js';
import { getStage } from '../stage.js';
import { inView, position } from '../lib/fleetscale.js';

const BAD = ['down', 'crashing'];
const WORD = { healthy: 'Up', degraded: 'Slow or partly up', down: 'Down', crashing: 'Down', stopped: 'Stopped', unknown: 'Checking' };
const ms = (v) => (v == null ? '-' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);

export function commandPage(ctx) {
  ctx.crumbs([{ label: 'Command center' }, { label: 'Live harbor map' }]);
  const stage = getStage(); stage.show('home'); stage.pick((id) => ctx.go(`/app/${id}`));
  const pill = h('a', { class: 'hc-pill', href: '#/incidents' });
  const title = h('h1', { class: 'hc-title' }); const when = h('p', { class: 'hc-when' });
  const tele = h('aside', { class: 'hc-tele hc-float', 'aria-label': 'Harbor readings' });
  const fleetList = h('aside', { class: 'hc-fleet hc-float', 'aria-label': 'Fleet' });
  const legend = h('div', { class: 'hc-legend' }, h('span', {}, h('i', { class: 'sw ship' }), 'Each ship is a live project'), h('span', {}, h('i', { class: 'sw far' }), 'Further out: slower to answer'), h('span', {}, h('i', { class: 'sw down' }), 'Sinking in red: down'));
  const scene = h('section', { class: 'hc-scene', 'aria-label': 'Live harbor map' }, stage.el, h('div', { class: 'hc-shade', 'aria-hidden': 'true' }), h('div', { class: 'hc-hero' }, when, title, pill), fleetList, tele, legend);
  // the floating panels lean toward the pointer, a few degrees, like plates hanging in the air over the water
  const lean = (e) => { const r = scene.getBoundingClientRect(); scene.style.setProperty('--lx', ((e.clientX - r.left) / r.width - 0.5).toFixed(3)); scene.style.setProperty('--ly', ((e.clientY - r.top) / r.height - 0.5).toFixed(3)); };
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) scene.addEventListener('pointermove', lean);
  const attention = h('div', { class: 'hc-list' }); const watch = h('div'); const activity = h('ul', { class: 'hc-log' }); const table = h('tbody');
  const el = h('div', { class: 'hc' }, scene,
    h('div', { class: 'hc-grid' },
      h('section', { class: 'panel hc-att' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Needs attention'), h('span', { class: 'grow' }), h('a', { class: 'btn sm', href: '#/incidents' }, 'Incident room')), attention),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Harbormaster'), h('span', { class: 'grow' }), ctx.me.admin ? h('a', { class: 'btn sm', href: '#/harbormaster' }, 'Open') : ''), watch),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Recent activity'), h('span', { class: 'grow' }), h('a', { class: 'btn sm', href: '#/activity' }, 'All')), activity)),
    h('section', { class: 'panel hc-table' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Live projects'), h('span', { class: 'grow' }), h('a', { class: 'btn sm', href: '#/fleet' }, 'Service directory'), h('a', { class: 'btn sm', href: '#/analytics' }, 'Analytics')),
      h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Project'), h('th', {}, 'Status'), h('th', { class: 'r' }, 'Response'), h('th', { class: 'r' }, 'Uptime, 24 h'), h('th', { class: 'r' }, 'Health'), h('th', {}, ''))), table))));

  let health = {}; let incidents = []; let master = null;
  const tile = (k, v, sub, cls = '') => h('div', { class: `hc-t ${cls}` }, h('span', { class: 'k' }, k), h('b', {}, v), sub ? h('small', {}, sub) : '');

  function paint(f) {
    const live = inView(f, 'live'); stage.fleet(live, position);
    const down = live.filter((a) => BAD.includes(a.status)); const slow = live.filter((a) => a.status === 'degraded');
    const msList = live.map((a) => a.ms).filter((v) => v != null); const avg = msList.length ? Math.round(msList.reduce((s, v) => s + v, 0) / msList.length) : null;
    const open = incidents.filter((i) => !i.end);
    const N = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
    const word = (n) => N[n] || String(n); const up = live.length - down.length - slow.length;
    clear(title).append(h('span', {}, !live.length ? 'The harbour is empty.' : down.length || slow.length ? `${word(up + slow.length)} light${up + slow.length === 1 ? '' : 's'} on.` : `All ${word(live.length).toLowerCase()} lights on.`),
      h('span', {}, !live.length ? 'Add a live project.' : down.length ? `${word(down.length)} going under.` : slow.length ? `${word(slow.length)} running slow.` : 'Calm water.'));
    when.textContent = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date()).replace(' at ', ', ');
    const order = [...live].sort((x, y) => (BAD.includes(y.status) - BAD.includes(x.status)) || ((y.status === 'degraded') - (x.status === 'degraded')) || ((x.ms ?? 1e9) - (y.ms ?? 1e9)));
    const shown = order.slice(0, 7); const more = order.length - shown.length;
    clear(fleetList).append(h('div', { class: 'hc-float-h' }, h('b', {}, 'Fleet'), h('a', { href: '#/fleet' }, 'All')),
      h('ul', {}, shown.map((a) => h('li', { dataset: { s: a.status } }, h('a', { href: `#/app/${a.id}`, onpointerenter: () => stage.hover(a.id), onpointerleave: () => stage.hover(null), onfocus: () => stage.hover(a.id), onblur: () => stage.hover(null) }, h('span', {}, a.name), h('em', {}, BAD.includes(a.status) ? 'Down' : a.status === 'degraded' ? `Slow, ${ms(a.ms)}` : ms(a.ms)))))),
      more > 0 ? h('p', { class: 'hc-more' }, `${more} more${order.slice(7).every((a) => a.status === 'healthy') ? ', all up' : ''}`) : '');
    clear(pill).append(icon(down.length ? 'alert' : 'shieldcheck', 16), h('span', {}, down.length ? `${down.length} of ${live.length} need${down.length === 1 ? 's' : ''} attention: ${down.map((a) => a.name).join(', ')} ${down.length === 1 ? 'is' : 'are'} down` : `All ${live.length} live projects are answering`));
    pill.dataset.s = down.length ? 'bad' : slow.length ? 'warn' : 'ok'; pill.href = down.length ? '#/incidents' : '#/fleet';
    const scored = Object.values(health).filter((x) => x.score != null); const avgH = scored.length ? Math.round(scored.reduce((s, x) => s + x.score, 0) / scored.length) : null;
    clear(tele).append(h('div', { class: 'hc-float-h' }, h('b', {}, 'Readings')),
      h('div', { class: 'hc-tiles' }, tile('Avg response', ms(avg), `${live.length} live projects`), tile('Answering', `${live.length - down.length} / ${live.length}`, down.length ? `${down.length} down` : 'all up', down.length ? 'bad' : 'ok'),
        tile('Open incidents', String(open.length), open.length ? 'see incident room' : 'none', open.length ? 'bad' : ''), tile('Health', avgH == null ? '-' : `${avgH}`, 'average out of 100', avgH != null && avgH < 70 ? 'warn' : '')),
      master ? h('a', { class: `hc-watch ${master.watching ? 'on' : 'off'}`, href: '#/harbormaster' }, h('i'), master.watching ? `Watching, last check ${fmt.ago(master.beat.t)}` : 'Outside watch not running') : '');

    clear(attention);
    if (!down.length && !slow.length && !open.length) attention.append(h('p', { class: 'hc-calm' }, icon('shieldcheck', 18), 'Nothing needs you right now. Every live project answered its last check.'));
    for (const a of [...down, ...slow]) {
      const inc = open.find((i) => i.app === a.id);
      attention.append(h('a', { class: 'hc-item', href: `#/app/${a.id}`, dataset: { s: a.status } }, h('i', { class: 'hc-dot' }),
        h('div', {}, h('b', {}, a.name), h('span', {}, BAD.includes(a.status) ? `Down${inc ? ` for ${fmt.dur(Date.now() - inc.start)}` : ''}` : `Slow: ${ms(a.ms)}`), inc?.cause ? h('p', {}, inc.cause) : '')));
    }
    clear(watch).append(!ctx.me.admin ? h('p', { class: 'muted small hc-pad' }, 'Your admin manages the on-call list.')
      : !master ? h('p', { class: 'muted small hc-pad' }, 'Loading...')
      : h('div', { class: 'hc-pad hc-hm' },
        h('div', { class: `hc-hm-state ${master.watching ? 'on' : 'off'}` }, h('i'), h('b', {}, master.watching ? 'Watching every project' : 'Not watching from outside'), h('small', {}, master.beat ? `Last outside check ${fmt.ago(master.beat.t)} from ${master.beat.source}` : 'Set up the GitHub watch to check when nobody has Harbor open.')),
        h('div', { class: 'hc-hm-row' }, h('span', {}, 'On call'), h('b', {}, master.contacts.filter((c) => c.on).map((c) => c.name).join(', ') || 'Nobody yet')),
        h('div', { class: 'hc-hm-row' }, h('span', {}, 'Wakes people for'), h('b', {}, master.projects.filter((p) => p.critical).map((p) => p.name).join(', ') || 'Every outage, once')),
        master.open.length ? h('div', { class: 'hc-hm-row bad' }, h('span', {}, 'Open alerts'), h('b', {}, master.open.map((o) => `${o.name}${o.acked ? ` (${o.acked.by} on it)` : ''}`).join(', '))) : ''));

    clear(table).append(...live.map((a) => {
      const g = health[a.id]; const r = h('tr', { dataset: { s: a.status }, onpointerenter: () => stage.hover(a.id), onpointerleave: () => stage.hover(null) },
        h('td', {}, h('a', { href: `#/app/${a.id}` }, h('b', {}, a.name)), h('div', { class: 'muted small' }, (a.urls[0]?.url || '').replace(/^https:\/\//, ''))),
        h('td', {}, h('span', { class: 'hc-st', dataset: { s: a.status } }, WORD[a.status] || a.status)),
        h('td', { class: 'r mono' }, BAD.includes(a.status) ? 'no answer' : ms(a.ms)), h('td', { class: 'r mono' }, a.uptime24h == null ? '-' : `${a.uptime24h}%`),
        h('td', { class: 'r' }, g?.grade ? h('span', { class: 'hb-grade-chip', dataset: { g: g.grade } }, `${g.grade} ${g.score}`) : '-'),
        h('td', { class: 'r' }, h('a', { class: 'btn sm', href: a.urls[0]?.url || '#', target: '_blank', rel: 'noopener noreferrer' }, 'Live site', icon('external', 12)), ' ', h('a', { class: 'btn sm', href: `#/app/${a.id}` }, 'Inspect')));
      return r;
    }));
  }

  async function pull() {
    const jobs = [api('/harbor/summary').then((r) => { health = r.health; }), api('/harbor/incidents').then((r) => { incidents = r.incidents; })];
    if (ctx.me.admin) jobs.push(api('/harbor/master').then((r) => { master = r; }));
    await Promise.allSettled(jobs); paint(ctx.state.fleet || ctx.fleet);
  }
  api('/events?limit=9').then((r) => { let prev = ''; clear(activity).append(...r.data.filter((e) => (e.msg === prev ? false : (prev = e.msg, true))).slice(0, 8).map((e) => h('li', { dataset: { l: e.level } }, h('time', { datetime: new Date(e.t).toISOString() }, fmt.ago(e.t)), h('span', {}, e.msg)))); if (!r.data.length) activity.append(h('li', {}, h('span', {}, 'Nothing yet.'))); }).catch(() => {});
  paint(ctx.fleet); pull(); const timer = setInterval(pull, 30000);
  return { el, update: paint, title: 'Command center', destroy() { clearInterval(timer); stage.hover(null); stage.el.remove(); } };
}
