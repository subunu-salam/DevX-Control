// App shell: auth gate, router, polling, theme, command palette wiring.
import { openAppearance } from './scheme-ui.js';
import { h, clear, icon, toast, fmt, $, modal } from './ui.js';
import { api, setCsrf, setUnauthHandler } from './api.js';
import { loginView } from './pages/login.js';
import { fleetPage } from './pages/fleet.js';
import { appPage } from './pages/app.js';
import { backupsPage } from './pages/backups.js';
import { activityPage } from './pages/activity.js';
import { hostPage } from './pages/host.js';
import { updatesPage } from './pages/updates.js';
import { vaultPage } from './pages/vault.js';
import { accountPage } from './pages/account.js';
import { connectionsPage } from './pages/connections.js';
import { openPalette } from './palette.js';
import { fx } from './fx.js';
import { motion } from './motion.js';
import { pipelinePage } from './pages/pipeline.js';
import { reviewsPage } from './pages/reviews.js';
import { onboardPage } from './pages/onboard.js';
import { studioPage } from './pages/studio.js';
import { createPage } from './pages/create.js';
import { designPage } from './pages/design.js';
import { maybeSetup } from './pages/setup.js';
import { usersPage } from './pages/users.js';
import { orbitPage } from './pages/orbit.js';
import { automationPage } from './pages/automation.js';
import { ledgerPage } from './pages/ledger.js';
import { databasesPage } from './pages/mongo.js';
import { makeNav } from './nav.js';
import { getStage } from './stage.js';
import { inView, position } from './lib/fleetscale.js';
import { mountAssistant } from './assistant.js';

const root = document.getElementById('app');
const state = { view: (() => { try { return localStorage.getItem('fleet-view') || 'live'; } catch { return 'live'; } })(), fleet: null, page: null, session: null, timer: null, ticker: null, failures: 0 };

const NAV = [
  { path: '/', label: 'All projects', icon: 'fleet', pip: 'fleet', g: 'main', match: (p) => p === '/' || p.startsWith('/app/') },
  { path: '/pipeline', label: 'Autopilot', icon: 'flow', g: 'main', match: (p) => p === '/pipeline' },
  { path: '/reviews', label: 'Reviews', icon: 'diff', pip: 'reviews', g: 'main', match: (p) => p.startsWith('/reviews') },
  { path: '/studio', label: 'Studio', icon: 'cube', g: 'main', match: (p) => p === '/studio' },
  { path: '/create', label: 'Create', icon: 'sparkle', g: 'main', match: (p) => p === '/create' },
  { path: '/design', label: 'Design', icon: 'palette', g: 'main', match: (p) => p === '/design' },
  { path: '/orbit', label: 'Orbit', icon: 'radar', g: 'main', match: (p) => p === '/orbit' || p.startsWith('/orbit/') },
  { path: '/databases', label: 'Databases', icon: 'db', g: 'system', note: 'Browse and edit MongoDB', match: (p) => p === '/databases' },
  { path: '/users', label: 'Users', icon: 'user', g: 'system', note: 'Who can see which project', match: (p) => p === '/users' },
  { path: '/connections', label: 'Connections', icon: 'key', g: 'system', note: 'GitHub and AI model', match: (p) => p === '/connections' },
  { path: '/updates', label: 'Updates', icon: 'bolt', pip: 'updates', g: 'system', note: 'Pull new commits', match: (p) => p === '/updates' },
  { path: '/backups', label: 'Backups', icon: 'archive', g: 'system', note: 'Nightly copies', match: (p) => p === '/backups' },
  { path: '/vault', label: 'Vault', icon: 'lock', g: 'system', note: 'Encrypted logins', match: (p) => p === '/vault' },
  { path: '/activity', label: 'Activity', icon: 'activity', g: 'system', note: 'Audit log', match: (p) => p === '/activity' },
  { path: '/host', label: 'Server', icon: 'server', g: 'system', note: 'Caddy and TLS', match: (p) => p === '/host' },
  { path: '/account', label: 'Account', icon: 'user', g: 'system', note: 'Password and 2FA', match: (p) => p === '/account' },
  { path: '/ledger', label: 'Ledger', icon: 'activity', g: 'system', note: 'Reports and Nexus status', match: (p) => p === '/ledger' },
  { path: '/automation', label: 'Automation', icon: 'gauge', g: 'system', note: 'Orbit switches, all off', match: (p) => p === '/automation' },
];
const ADMIN_ONLY = new Set(['/connections', '/databases', '/vault', '/host', '/users', '/onboard', '/create']);
const me = { admin: true, operate: true };
function applyRole(s) {
  me.admin = s.role === 'admin'; me.operate = me.admin || s.access === 'operate';
}
applyRole({ role: 'admin' });
const route = () => { const p = location.hash.replace(/^#/, '') || '/'; return p.startsWith('/') ? p : '/' + p; };
const go = (p) => { if (route() === p) renderPage(); else location.hash = p; };

function theme(next) {
  const cur = document.documentElement.dataset.theme;
  const val = next || (cur === 'dark' ? 'light' : 'dark');
  document.documentElement.classList.add('theme-switching');
  document.documentElement.dataset.theme = val;
  try { localStorage.setItem('dc-theme', val); } catch { /* ignore */ }
  void document.documentElement.offsetHeight;
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('theme-switching')));
  return val;
}

async function refresh() {
  try {
    state.fleet = await api('/fleet');
    state.failures = 0;
    state.page?.update?.(state.fleet); syncStage();
    paintChrome();
  } catch (e) {
    if (e.status === 401) return;
    state.failures++;
    paintChrome();
  }
}

let shell = null;
function buildShell() {
  const nav = makeNav({ NAV, ADMIN_ONLY, route, go, getFleet: () => state.fleet, getMe: () => me, getUser: () => state.session?.user, palette, theme, openAppearance, signOut });
  const crumbs = h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb', hidden: true });
  const main = h('main', { id: 'main', tabindex: -1 }); const stage = getStage(); stage.fill(null); stage.pick((id) => go(`/app/${id}`));
  const el = h('div', { class: 'shell' }, nav.el, stage.el, h('div', { class: 'main-col' }, crumbs, main));
  return { el, crumbs, main, nav, stage, paintTheme: nav.paintTheme };
}

const syncStage = () => { if (shell && state.fleet) shell.stage.fleet(inView(state.fleet, state.view), position); };
/** Every area is a place in the harbour. A project's own pages follow its ship. */
function sail(p) {
  const id = /^\/app\/([a-z0-9-]+)/.exec(p)?.[1];
  if (id) { const a = state.fleet.apps.find((x) => x.id === id); if (a && !inView(state.fleet, state.view).some((x) => x.id === id)) { state.view = a.hosted ? 'live' : 'sample'; syncStage(); } return shell.stage.show('ship', id); }
  shell.stage.show(p === '/' ? 'home' : p === '/onboard' ? 'projects' : shell.nav.area(p) || 'projects');
}

function paintChrome() {
  if (!shell) return;
  const f = state.fleet; const age = f ? Date.now() - f.lastTick : Infinity; const live = shell.nav.live;
  shell.nav.paint();
  live.classList.toggle('stale', state.failures === 0 && age > 45000);
  live.classList.toggle('dead', state.failures >= 2);
  live.lastChild.textContent = state.failures >= 2 ? 'Connection lost, retrying' : f?.lastTick ? `Checked ${fmt.dur(age)} ago` : 'Starting';
}

function crumbs(parts) {
  clear(shell.crumbs);
  shell.crumbs.hidden = parts.length < 3 && !route().startsWith('/app/');
  if (shell.crumbs.hidden) return;
  parts.forEach((c, i) => {
    if (i) shell.crumbs.append(h('span', { class: 'sep', 'aria-hidden': 'true' }, '/'));
    shell.crumbs.append(c.href ? h('a', { href: c.href }, c.label) : h('span', { class: 'here' }, c.label));
  });
}

function renderPage() {
  if (!shell || !state.fleet) return;
  state.page?.destroy?.(); shell.stage.fill(null);
  const p = route();
  if (!me.admin && ADMIN_ONLY.has(p)) return go('/');
  const ctx = { stage: shell.stage, syncStage, fleet: state.fleet, go, refresh, crumbs, state, palette, me };
  let page;
  const m = /^\/app\/([a-z0-9-]+)(?:\/([a-z]+))?$/.exec(p);
  if (m) {
    const app = state.fleet.apps.find((a) => a.id === m[1]);
    if (!app) { toast('That app does not exist', 'bad'); return go('/'); }
    page = appPage({ ...ctx, id: m[1], tab: m[2] || 'overview' });
  } else if (p === '/pipeline') page = pipelinePage(ctx);
  else if (p === '/onboard') page = onboardPage(ctx);
  else if (p === '/studio') page = studioPage(ctx);
  else if (p === '/create') page = createPage(ctx);
  else if (p === '/design') page = designPage(ctx);
  else if (/^\/reviews(?:\/([A-Za-z0-9-]+))?$/.test(p)) page = reviewsPage({ ...ctx, id: /^\/reviews\/([A-Za-z0-9-]+)$/.exec(p)?.[1] });
  else if (p === '/updates') page = updatesPage(ctx);
  else if (p === '/vault') page = vaultPage(ctx);
  else if (p === '/account') page = accountPage(ctx);
  else if (p === '/connections') page = connectionsPage(ctx);
  else if (p === '/databases') page = databasesPage(ctx);
  else if (p === '/users') page = usersPage(ctx);
  else if (p === '/automation') page = automationPage(ctx);
  else if (p === '/ledger') page = ledgerPage(ctx);
  else if (p === '/orbit' || p.startsWith('/orbit/')) page = orbitPage({ ...ctx, section: p === '/orbit' ? 'sky' : p.slice('/orbit/'.length) });
  else if (p === '/backups') page = backupsPage(ctx);
  else if (p === '/activity') page = activityPage(ctx);
  else if (p === '/host') page = hostPage(ctx);
  else { crumbs([{ label: 'Projects' }]); page = fleetPage(ctx); }
  state.page = page;
  clear(shell.main).append(page.el);
  document.title = page.title && page.title !== 'Fleet' ? `${page.title} - DevX Fleet` : 'DevX Fleet';
  paintChrome(); sail(p);
  window.scrollTo(0, 0);
  motion.page(shell.main);
}

function palette() {
  openPalette({ admin: me.admin, fleet: state.fleet, go, refresh, toggleTheme: () => { theme(); shell.paintTheme(); }, signOut });
}

async function signOut() {
  try { await api('/session', { method: 'DELETE' }); } catch { /* already out */ }
  setCsrf(null); showLogin();
}

function start() {
  fx.init();
  state.assistant?.destroy?.(); state.assistant = null;
  clear(root);
  shell = buildShell();
  root.append(shell.el);
  state.assistant = mountAssistant();
  motion.shell(shell);
  refresh().then(() => { if (state.fleet) { renderPage(); if (me.admin) maybeSetup({ go }); } else shell.main.append(h('div', { class: 'banner' }, 'Could not load the fleet. Check the server logs.')); });
  clearInterval(state.timer); clearInterval(state.ticker);
  state.timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 8000);
  state.ticker = setInterval(paintChrome, 5000);
}

async function showLogin(info) {
  fx.init();
  state.assistant?.destroy?.(); state.assistant = null;
  clearInterval(state.timer); clearInterval(state.ticker);
  state.page?.destroy?.(); state.page = null; shell = null; state.fleet = null;
  const s = info || await api('/session');
  clear(root).append(loginView({ demo: s.demo, onDone: () => { boot(); } }));
}

async function boot() {
  const s = await api('/session').catch(() => null);
  if (!s) { clear(root).append(h('div', { class: 'login' }, h('div', { class: 'card' }, h('h1', {}, 'Cannot reach the server'), h('p', { class: 'lede' }, 'Check your connection and reload.')))); return; }
  if (!s.authenticated) return showLogin(s);
  setCsrf(s.csrf); applyRole(s); state.session = s;
  start();
}

setUnauthHandler(() => { if (shell) { toast('Your session expired. Sign in again.', 'bad'); showLogin(); } });
window.addEventListener('hashchange', renderPage);
window.addEventListener('dc:setup', () => me.admin && maybeSetup({ force: true, go }));
document.addEventListener('keydown', (e) => {
  if (!shell) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); }
  else if (e.key === '/' && !typing) { e.preventDefault(); palette(); }
  else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'g') {
    const once = (ev) => { const m = { f: '/', u: '/updates', v: '/vault', b: '/backups', a: '/activity', s: '/host', p: '/pipeline', r: '/reviews', d: '/studio', o: '/onboard', y: '/orbit' }[ev.key.toLowerCase()]; if (m) { ev.preventDefault(); go(m); } document.removeEventListener('keydown', once, true); };
    setTimeout(() => document.addEventListener('keydown', once, true), 0);
    setTimeout(() => document.removeEventListener('keydown', once, true), 1200);
  }
});
boot();
