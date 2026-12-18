// Top navigation. The first row picks an area, the second row lists its pages. On phones everything opens from one menu.
import { h, clear, icon, modal, STATUS_LABEL } from './ui.js';

const AREAS = [
  { id: 'projects', label: 'Projects', pages: ['/', '/onboard'], owns: (p) => p === '/' || p === '/onboard' || p.startsWith('/app/') },
  { id: 'build', label: 'Build', pages: ['/pipeline', '/reviews', '/studio', '/create', '/design'] },
  { id: 'data', label: 'Data', pages: ['/databases', '/backups', '/vault'] },
  { id: 'operate', label: 'Operate', pages: ['/updates', '/activity', '/ledger', '/host', '/automation', '/orbit'] },
  { id: 'settings', label: 'Settings', pages: ['/connections', '/users', '/account'] },
];
export const flagMark = () => h('svg', { class: 'flag-mark', viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true' }, h('path', { d: 'M4 2v20', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round' }), h('path', { class: 'cloth', d: 'M4 3h17l-5.500 5.500L21 14H4z' }));

export function makeNav(deps) {
  const pages = [...deps.NAV, { path: '/onboard', label: 'Add a project', icon: 'plus', note: 'From a GitHub repo', match: (p) => p === '/onboard' }];
  const page = (path) => pages.find((n) => n.path === path);
  const allowed = (path) => deps.getMe().admin || !deps.ADMIN_ONLY.has(path);
  const areas = () => AREAS.map((a) => ({ ...a, items: a.pages.filter(allowed).map(page).filter(Boolean) })).filter((a) => a.items.length);
  const areaOf = (p) => areas().find((a) => (a.owns ? a.owns(p) : a.items.some((n) => n.match(p))));
  const waiting = (path) => {
    const f = deps.getFleet(); if (!f) return 0;
    if (path === '/reviews') return f.summary.reviews || 0;
    if (path === '/updates') { const live = f.apps.some((a) => a.hosted); return f.apps.filter((a) => a.behind > 0 && (!live || a.hosted)).length; }
    return 0;
  };
  const badge = (n, what) => (n ? h('span', { class: 'n-badge', title: `${n} ${what}` }, String(n)) : null);

  const live = h('div', { class: 'live', role: 'status' }, h('i'), h('span'));
  const tabs = h('nav', { class: 'n-areas', 'aria-label': 'Areas' });
  const sub = h('nav', { class: 'n-pages', 'aria-label': 'Pages in this area' });
  const themeBtn = h('button', { class: 'n-icon', type: 'button', onclick: () => { deps.theme(); paintTheme(); } });
  const paintTheme = () => { const dark = document.documentElement.dataset.theme === 'dark'; const t = dark ? 'Use the light theme' : 'Use the dark theme'; clear(themeBtn).append(icon(dark ? 'sun' : 'moon', 19)); themeBtn.title = t; themeBtn.setAttribute('aria-label', t); };

  function openMenu() {
    const p = deps.route(); let m;
    const jump = (path) => () => { m.close(); deps.go(path); };
    const tool = (ic, label, run) => h('button', { class: 'btn', type: 'button', onclick: () => { m.close(); run(); } }, icon(ic, 17), label);
    const box = h('div', { class: 'dialog n-menu', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Menu' },
      h('div', { class: 'n-menu-head' }, h('h2', {}, 'Menu'), h('button', { class: 'n-icon', type: 'button', 'aria-label': 'Close menu', onclick: () => m.close() }, icon('x', 20))),
      areas().map((a) => h('section', {}, h('h3', {}, a.label), h('div', { class: 'n-menu-list' }, a.items.map((n) => h('button', { type: 'button', 'aria-current': n.match(p) ? 'page' : null, onclick: jump(n.path) }, icon(n.icon, 19), h('span', {}, n.label), badge(waiting(n.path), 'waiting')))))),
      h('div', { class: 'n-menu-tools' }, tool('palette', 'Appearance', deps.openAppearance), tool('sun', 'Light or dark', () => { deps.theme(); paintTheme(); }), tool('logout', 'Sign out', deps.signOut)));
    m = modal(box);
  }

  const top = h('div', { class: 'n-top' },
    h('a', { class: 'n-brand', href: '#/', 'aria-label': 'DevX Fleet, all projects' }, flagMark(), h('span', {}, 'DevX Fleet')),
    tabs,
    h('div', { class: 'n-tools' },
      live,
      h('button', { class: 'n-search', type: 'button', 'aria-label': 'Search projects and pages', onclick: () => deps.palette() }, icon('search', 18), h('span', {}, 'Search'), h('kbd', {}, '/')),
      h('button', { class: 'n-icon wide-only', type: 'button', title: 'Appearance', 'aria-label': 'Appearance', onclick: () => deps.openAppearance() }, icon('palette', 19)),
      h('span', { class: 'wide-only' }, themeBtn),
      h('button', { class: 'n-icon wide-only', type: 'button', title: 'Sign out', 'aria-label': 'Sign out', onclick: () => deps.signOut() }, icon('logout', 19)),
      h('button', { class: 'n-icon narrow-only', type: 'button', 'aria-label': 'Menu', 'aria-haspopup': 'dialog', onclick: openMenu }, icon('menu', 22))));
  const el = h('header', { class: 'n-bar' }, top, sub);

  /** One marker per row that slides to the current item instead of jumping. */
  const slider = (row) => { const m = h('i', { class: 'n-slide', 'aria-hidden': 'true' }); return () => { const on = row.querySelector('[aria-current]'); row.append(m); m.hidden = !on; if (on) { m.style.setProperty('--l', `${on.offsetLeft}px`); m.style.setProperty('--w', `${on.offsetWidth}px`); } }; };
  const slideTabs = slider(tabs), slideSub = slider(sub); addEventListener('resize', () => { slideTabs(); slideSub(); }); document.fonts?.ready.then(() => { slideTabs(); slideSub(); });
  const refill = (row, kids) => { [...row.children].forEach((c) => { if (!c.classList.contains('n-slide')) c.remove(); }); row.prepend(...kids.filter(Boolean)); };
  let last = '';
  function paint() {
    const p = deps.route(); const f = deps.getFleet(); const now = areaOf(p);
    const projects = (f?.apps || []).filter((a) => a.hosted);
    const sig = JSON.stringify([p, deps.getMe().admin, waiting('/reviews'), waiting('/updates'), now?.id === 'projects' ? projects.map((a) => [a.id, a.status]) : 0]);
    if (sig === last) return; last = sig;
    refill(tabs, areas().map((a) => h('button', { type: 'button', 'aria-current': a === now || a.id === now?.id ? 'true' : null, onclick: () => deps.go(a.items[0].path) }, a.label, badge(a.items.reduce((s, n) => s + waiting(n.path), 0), 'waiting'))));
    const keep = sub.scrollLeft;
    const row2 = ((now?.items || []).map((n) => h('button', { type: 'button', 'aria-current': n.match(p) && !p.startsWith('/app/') ? 'page' : null, onclick: () => deps.go(n.path) }, n.path === '/onboard' && icon('plus', 15), n.label, badge(waiting(n.path), 'waiting'))));
    if (now?.id === 'projects' && projects.length) row2.push(h('span', { class: 'n-gap', 'aria-hidden': 'true' }), ...projects.map((a) => h('button', { type: 'button', class: 'n-project', title: `${a.name}: ${STATUS_LABEL[a.status] || a.status}`, 'aria-current': p === `/app/${a.id}` || p.startsWith(`/app/${a.id}/`) ? 'page' : null, onclick: () => deps.go(`/app/${a.id}`) }, h('i', { class: 'mark', dataset: { s: a.status } }), a.name)));
    refill(sub, row2); slideTabs(); sub.hidden = !row2.length; slideSub(); sub.scrollLeft = keep;
    const on = sub.querySelector('[aria-current]'); if (on && (on.offsetLeft < sub.scrollLeft || on.offsetLeft + on.offsetWidth > sub.scrollLeft + sub.clientWidth)) sub.scrollLeft = on.offsetLeft - 24;
  }
  paintTheme(); paint();
  return { el, paint, live, paintTheme, area: (p) => areaOf(p)?.id };
}
