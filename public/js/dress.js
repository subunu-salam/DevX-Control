// The DevX finish, laid over every page:
// - a slow field of silver silk light behind the whole console, the way the DevX site glows behind its content;
// - each card title gets a small green icon tile, chosen from what the card is about;
// - cards lean a few degrees toward the pointer, with a green glow that follows it;
// - numbers in readings count up from zero when a page arrives.
import { h, icon } from './ui.js';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let silk = null;

function silkLayer() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1600 1000'); svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.innerHTML = `
  <defs>
    <linearGradient id="dxs1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#e8f1ee" stop-opacity=".16"/><stop offset=".6" stop-color="#fff" stop-opacity=".07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="dxs1d" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b1512" stop-opacity="0"/><stop offset=".45" stop-color="#0b1512" stop-opacity=".07"/><stop offset=".6" stop-color="#0b1512" stop-opacity=".03"/><stop offset="1" stop-color="#0b1512" stop-opacity="0"/></linearGradient>
    <linearGradient id="dxs2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#10b981" stop-opacity="0"/><stop offset=".5" stop-color="#10b981" stop-opacity=".16"/><stop offset="1" stop-color="#10b981" stop-opacity="0"/></linearGradient>
    <filter id="dxsb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="18"/></filter>
  </defs>
  <g filter="url(#dxsb)">
    <path class="dx-r1" d="M-200 720 C 200 520, 520 900, 900 640 S 1500 260, 1900 420" fill="none" stroke="url(#dxs1)" stroke-width="120"/>
    <path class="dx-r2" d="M-200 300 C 260 180, 640 420, 1000 260 S 1500 40, 1900 140" fill="none" stroke="url(#dxs1)" stroke-width="70"/>
    <path class="dx-r3" d="M300 1100 C 560 820, 900 860, 1150 700 S 1500 520, 1800 560" fill="none" stroke="url(#dxs2)" stroke-width="160"/>
  </g>`;
  return h('div', { class: 'dx-silk', 'aria-hidden': 'true' }, svg, h('i', { class: 'dx-glow a' }), h('i', { class: 'dx-glow b' }));
}

// a card's icon tile, picked from the words in its title
const TILE = [
  [/incident|alert|attention|down|issue/i, 'alert'], [/harbormaster|watch|on.?call|guard/i, 'shieldcheck'],
  [/project|service|fleet|app|site/i, 'server'], [/response|speed|latency|trend|analytic|uptime|chart/i, 'activity'],
  [/memory|note|remember|follow/i, 'book'], [/team|people|person|user|who/i, 'user'], [/log|activity|history|timeline|recent/i, 'list'],
  [/health|score|grade/i, 'gauge'], [/limit|plan|usage|budget|cost/i, 'layers'], [/setting|env|key|secret|connection/i, 'key'],
  [/client|status page|report/i, 'globe'], [/backup|archive/i, 'archive'], [/database|data|table/i, 'db'], [/update|deploy|release/i, 'bolt'],
  [/brief|today|summary|daily/i, 'bell'], [/repo|github|code|review|diff/i, 'github'],
];
function tiles(root) {
  root.querySelectorAll('.panel-head > h2, .panel-head > div > h2, .hb-card h2, .group > h2').forEach((t) => {
    if (t.querySelector('.dx-tile') || t.closest('.page-head')) return;
    const words = t.textContent || '';
    const name = (TILE.find(([re]) => re.test(words)) || [0, 'grid'])[1];
    t.prepend(h('span', { class: 'dx-tile', 'aria-hidden': 'true' }, icon(name, 14)));
  });
}

// cards lean toward the pointer; the glow follows it
const TILT = '.panel, .hc-cell, .stat, .vessels, .mem-person, .hb-card, .upd';
function onMove(e) {
  const c = e.target.closest?.(TILT);
  if (!c || still()) return;
  const r = c.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; const y = (e.clientY - r.top) / r.height;
  c.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`); c.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
  // big panels barely move; small cards lean more
  const k = Math.max(0.6, Math.min(3, 160000 / (r.width * r.height)));
  c.style.setProperty('--rx', `${((0.5 - y) * k).toFixed(2)}deg`); c.style.setProperty('--ry', `${((x - 0.5) * k).toFixed(2)}deg`);
  c.classList.add('dx-lean');
}
function onLeave(e) { const c = e.target.closest?.(TILT); if (c && !c.contains(e.relatedTarget)) { c.classList.remove('dx-lean'); c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); } }
addEventListener('pointermove', onMove, { passive: true });
addEventListener('pointerout', onLeave, { passive: true });
addEventListener('scroll', () => document.documentElement.classList.toggle('scrolled', scrollY > 24), { passive: true });

/** Dress the page that was just rendered at path p. */
export function dress(col, main, p) {
  if (!silk) { silk = silkLayer(); document.body.prepend(silk); }
  document.documentElement.dataset.page = (p.split('/')[1] || 'home');
  tiles(main);
  // cards painted later (after data arrives) get their tiles too
  if (!dress.mo) { dress.mo = new MutationObserver(() => { clearTimeout(dress.m); dress.m = setTimeout(() => tiles(main), 120); }); dress.mo.observe(main, { childList: true, subtree: true }); }
  countUp(main);
}
export const lookFor = () => [['#10b981', '#34d399', '#059669', '#6ee7b7'], 'grid'];

/** Numbers in readings count up from zero when a page arrives. */
function countUp(root) {
  if (still()) return;
  setTimeout(() => {
    root.querySelectorAll('.stat .v, .hc-cell b, .hb-big, .hb-score b, .kpi b').forEach((el) => {
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.textContent));
      if (!node || el.dataset.counted) return;
      const m = /^(\D*)(\d[\d,]*(?:\.\d+)?)(.*)$/s.exec(node.textContent);
      if (!m) return;
      const end = parseFloat(m[2].replace(/,/g, '')); const dec = (m[2].split('.')[1] || '').length; const t0 = performance.now(); const dur = 1000;
      el.dataset.counted = '1';
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / dur); const e = 1 - (1 - k) ** 3;
        if (node.isConnected && node.textContent.startsWith(m[1])) node.textContent = `${m[1]}${(end * e).toFixed(dec)}${m[3]}`;
        if (k < 1 && node.isConnected) requestAnimationFrame(tick); else if (node.isConnected) node.textContent = `${m[1]}${m[2]}${m[3]}`;
      };
      requestAnimationFrame(tick);
    });
  }, 80);
}
