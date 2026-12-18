// Home: one board for every project. The middle column is a chart of the water between your visitors and each project:
// the further out a project sits, the longer it takes to answer.
import { h, clear, icon, fmt, STATUS_LABEL, actionBtn, confirmDialog, toast } from '../ui.js';
import { api } from '../api.js';

export function lifecycleButtons(app, refresh, { sm = true, labels = false } = {}) {
  const run = (action) => async () => {
    try { await api(`/apps/${app.id}/${action}`, { method: 'POST' }); toast(`${app.name}: ${action} sent`, 'ok'); }
    catch (e) { toast(`${app.name}: ${e.message}`, 'bad'); }
    await refresh();
  };
  const stopped = app.status === 'stopped' || app.status === 'down';
  const restart = actionBtn({ ic: 'restart', label: 'Restart', title: `Restart ${app.name}`, icon: !labels, sm, onClick: run('restart') });
  const toggle = stopped
    ? actionBtn({ ic: 'play', label: 'Start', title: `Start ${app.name}`, icon: !labels, sm, onClick: run('start') })
    : actionBtn({ ic: 'stop', label: 'Stop', title: `Stop ${app.name}`, icon: !labels, sm, cls: 'danger', onClick: async () => {
        if (await confirmDialog({ title: `Stop ${app.name}?`, body: `All ${app.containers.length} container(s) will stop and ${app.urls[0]?.url.replace('https://', '')} will go offline until you start it again.`, confirm: 'Stop app', danger: true })) await run('stop')();
      } });
  return [restart, toggle];
}

/* ---------- the chart scale ---------- */
const NEAR = 60, FAR = 4000; // milliseconds at the two ends
const LINES = [200, 500, 1000, 2000];
const BAD = ['down', 'crashing', 'degraded'];
/** Answer time to a position from 0 (at the shore) to 100. */
export const position = (ms) => Math.max(0, Math.min(100, (Math.log(Math.max(NEAR, ms) / NEAR) / Math.log(FAR / NEAR)) * 100));
/** How far a depth line bends at a given height. Every line and mark uses it, so a mark is always on the right side of a line. */
const bend = (y) => Math.sin(y / 61) * 5 + Math.sin(y / 23 + 1.700) * 2.200;

function drawWater(svg, w, hgt) {
  clear(svg);
  if (!w || !hgt) return;
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  const edge = (pct, k = 1) => { const pts = []; for (let y = 0; y <= hgt + 8; y += 8) pts.push(`${((pct / 100) * w + bend(y) * k).toFixed(1)} ${Math.min(y, hgt)}`); return pts; };
  const bands = LINES.map(position);
  [...bands].reverse().forEach((b, i) => svg.append(h('path', { class: `depth d${bands.length - i}`, d: `M0 0 L${edge(b).join(' L')} L0 ${hgt} Z` })));
  bands.forEach((b) => svg.append(h('path', { class: 'contour', d: `M${edge(b).join(' L')}` })));
}

const host = (a) => (a.urls[0]?.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const certDays = (a) => { const d = a.checks.map((c) => c.cert?.validTo).filter(Boolean).map((t) => Math.floor((t - Date.now()) / 86400e3)); return d.length ? Math.min(...d) : null; };
const order = (a, b) => (BAD.includes(b.status) - BAD.includes(a.status)) || ((a.ms ?? 1e9) - (b.ms ?? 1e9)) || a.name.localeCompare(b.name);
const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };

function row(app, ctx) {
  const r = {};
  const el = h('li', { class: 'row-p', dataset: { id: app.id } },
    h('div', { class: 'who' }, (r.mark = h('i', { class: 'mark' })), h('div', {}, h('a', { class: 'name', href: `#/app/${app.id}` }, app.name.replace(/ \(sample\)$/, '')), (r.sub = h('span', { class: 'sub' })))),
    h('div', { class: 'lane' }, (r.pin = h('span', { class: 'pin' }, h('i'), (r.ms = h('b'))))),
    (r.up = h('span', { class: 'c-up' })), (r.cert = h('span', { class: 'c-cert' })), (r.git = h('span', { class: 'c-git' })), (r.acts = h('span', { class: 'c-acts' })));
  let was = '';
  function update(a) {
    const bad = BAD.includes(a.status); const none = a.ms == null || a.status === 'down' || a.status === 'stopped' || a.status === 'unknown';
    el.dataset.s = a.status; r.mark.dataset.s = a.status; r.mark.title = STATUS_LABEL[a.status] || a.status;
    r.sub.textContent = bad || a.status !== 'healthy' ? `${STATUS_LABEL[a.status] || a.status}, ${host(a)}` : a.hosted ? host(a) : `${a.containers.length} container${a.containers.length === 1 ? '' : 's'}, ${fmt.pct(a.cpu, 1)} CPU, ${fmt.bytes(a.mem)}`;
    const x = none ? 0 : position(a.ms);
    r.pin.classList.toggle('none', none); r.pin.classList.toggle('flip', x > 72);
    r.pin.style.setProperty('--x', String(x));
    r.ms.textContent = none ? (a.status === 'stopped' ? 'Stopped' : a.status === 'unknown' ? 'Checking' : 'No answer') : fmt.ms(a.ms);
    const days = certDays(a);
    r.up.textContent = a.uptime24h != null ? `${a.uptime24h}%` : '-';
    r.cert.textContent = days != null ? `${days} days` : '-'; r.cert.classList.toggle('late', days != null && days < 14);
    clear(r.git).append(a.hosted ? (a.repo ? h('a', { href: `#/app/${a.id}/source`, 'aria-label': `View the code of ${a.name}` }, 'View code') : 'No repo') : a.behind > 0 ? h('a', { href: `#/app/${a.id}/deploy` }, `${a.behind} new commit${a.behind > 1 ? 's' : ''}`) : 'Up to date');
    const sig = `${a.status}${a.stopped}`;
    if (sig !== was) { was = sig; clear(r.acts).append(...(a.hosted ? [h('a', { class: 'btn sm', href: a.urls[0].url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${a.name} site` }, 'Open site', icon('external', 14))] : lifecycleButtons(a, ctx.refresh))); }
  }
  const place = () => { const y = el.offsetTop + el.offsetHeight / 2; r.pin.style.setProperty('--bend', `${bend(y).toFixed(1)}px`); };
  return { el, update, place };
}

export function fleetPage(ctx) {
  const notes = h('div'); const title = h('h1'); const lede = h('p', { class: 'lede' });
  const facts = h('dl', { class: 'facts' });
  const svg = h('svg', { class: 'water', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const list = h('ol', { class: 'rows' }); const body = h('div', { class: 'board-body' }, svg, list);
  const scale = h('div', { class: 'scale' }, LINES.map((ms) => h('span', { style: { left: `${position(ms)}%` } }, fmt.ms(ms).replace('.0', ''))));
  const pick = h('div', { class: 'seg', role: 'group', 'aria-label': 'Which projects to show' });
  const simulated = h('p', { class: 'board-note', hidden: true }, 'Sample projects show made-up numbers. They are here to try features that need a server.');
  const events = h('ol', { class: 'log' });
  const el = h('div', { class: 'home' }, notes,
    h('header', { class: 'home-head' }, h('div', {}, title, lede), facts),
    h('section', { class: 'board', 'aria-label': 'Projects' },
      h('div', { class: 'board-bar' }, pick),
      h('div', { class: 'board-head', 'aria-hidden': 'true' }, h('span', {}, 'Project'), h('div', { class: 'lane-head' }, h('span', { class: 'cap' }, 'Time to answer a visitor'), scale), h('span', { class: 'c-up' }, 'Up, 24 h'), h('span', { class: 'c-cert' }, 'Certificate'), h('span', { class: 'c-git' }, 'Code'), h('span')),
      body, simulated),
    h('section', { class: 'recent' }, h('div', { class: 'recent-head' }, h('h2', {}, 'Recent activity'), h('a', { href: '#/activity' }, 'See all')), events));

  api('/events?limit=12').then((r) => {
    let prev = ''; const items = r.data.filter((e) => (e.msg === prev ? false : (prev = e.msg, true))).slice(0, 6);
    events.append(...(items.length ? items.map((e) => h('li', { dataset: { l: e.level } }, h('time', { datetime: new Date(e.t).toISOString() }, fmt.ago(e.t)), h('span', {}, e.msg))) : [h('li', {}, h('span', {}, 'Nothing has happened yet. Status changes and deploys will be listed here.'))]));
  }).catch(() => events.append(h('li', {}, h('span', {}, 'Activity could not be loaded. Reload the page to try again.'))));

  let view = read('fleet-view', 'live'), shown = '', rows = new Map(), fleet = ctx.fleet;
  const layout = () => { const lane = list.querySelector('.lane'); if (!lane) return; const w = lane.offsetWidth; svg.style.left = `${lane.offsetLeft}px`; svg.style.width = `${w}px`; drawWater(svg, w, list.offsetHeight); for (const r of rows.values()) r.place(); };
  const ro = new ResizeObserver(layout); ro.observe(body);

  function update(f) {
    fleet = f;
    const live = f.apps.filter((a) => a.hosted); const samples = f.apps.filter((a) => !a.hosted);
    if (!live.length) view = 'sample'; else if (view === 'sample' && !samples.length) view = 'live';
    const main = live.length ? live : f.apps;
    const bad = main.filter((a) => ['down', 'crashing'].includes(a.status)); const part = main.filter((a) => a.status === 'degraded'); const wait = main.filter((a) => a.status === 'unknown');
    const names = (l) => l.map((a, i) => [i ? (i === l.length - 1 ? ' and ' : ', ') : '', h('a', { href: `#/app/${a.id}` }, a.name)]);
    clear(notes); if (f.dockerError) notes.append(h('div', { class: 'banner' }, icon('alert'), h('span', {}, `Docker can't be reached: ${f.dockerError}. Check that its socket is mounted.`)));
    title.textContent = !main.length ? 'No projects yet' : bad.length ? `${bad.length} of ${main.length} projects ${bad.length === 1 ? "isn't" : "aren't"} answering` : part.length ? `${part.length} of ${main.length} projects ${part.length === 1 ? 'is' : 'are'} only partly up` : wait.length ? `Checking ${wait.length} of ${main.length} projects` : `All ${main.length} projects are answering`;
    clear(lede).append(...(!main.length ? ['Add one from a GitHub repo to start watching it.'] : bad.length || part.length ? [names([...bad, ...part]), bad.length + part.length === 1 ? ' needs a look. Open it to see what changed.' : ' need a look. Open one to see what changed.'].flat(3) : ['The further out a project sits on the chart, the longer visitors wait for it.']));
    const times = main.map((a) => a.ms).filter((v) => v != null).sort((a, b) => a - b); const cert = main.map(certDays).filter((d) => d != null);
    clear(facts).append(...[['Typical answer', times.length ? fmt.ms(times[Math.floor(times.length / 2)]) : '-'], ['Next certificate renewal', cert.length ? `${Math.min(...cert)} days` : '-'], ['Changes waiting for review', String(f.summary.reviews || 0)]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
    const apps = (view === 'live' ? live : view === 'sample' ? samples : f.apps).slice().sort(order);
    const tabs = [['live', `Live (${live.length})`, live.length], ['sample', `Samples (${samples.length})`, samples.length], ['all', 'All', live.length && samples.length]].filter((t) => t[2]);
    clear(pick).append(...tabs.map(([k, label]) => h('button', { type: 'button', 'aria-pressed': String(view === k), onclick: () => { view = k; try { localStorage.setItem('fleet-view', k); } catch { /* private mode */ } update(fleet); } }, label)));
    simulated.hidden = !apps.some((a) => !a.hosted) || !f.demo;
    const key = apps.map((a) => a.id).join();
    if (key !== shown) { shown = key; const old = rows; rows = new Map(apps.map((a) => [a.id, old.get(a.id) || row(a, ctx)])); clear(list).append(...[...rows.values()].map((r) => r.el)); }
    for (const a of apps) rows.get(a.id).update(a);
    requestAnimationFrame(layout);
  }
  update(ctx.fleet);
  return { el, update, title: 'Fleet', destroy() { ro.disconnect(); } };
}
