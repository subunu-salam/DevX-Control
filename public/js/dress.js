// Every page wears its own colours. Behind each page title runs a band of slowly moving colour, cut on a slant,
// with the page's own mark drawn large and faint on the right. The colours tell you where you are before you read:
// incidents run warm red, analytics violet and sky, memory teal and lime. Numbers on arrival count up to their value.
import { h, icon } from './ui.js';

// [four blob colours, mark icon]
const LOOK = {
  '/': [['#4f46e5', '#06b6d4', '#a855f7', '#38bdf8'], 'radar'],
  '/fleet': [['#2563eb', '#06b6d4', '#4f46e5', '#22d3ee'], 'list'],
  '/app': [['#0ea5e9', '#6366f1', '#14b8a6', '#818cf8'], 'server'],
  '/incidents': [['#e11d48', '#f97316', '#be123c', '#fb7185'], 'alert'],
  '/analytics': [['#7c3aed', '#0ea5e9', '#c026d3', '#60a5fa'], 'activity'],
  '/harbormaster': [['#f59e0b', '#ec4899', '#f97316', '#a855f7'], 'shieldcheck'],
  '/memory': [['#0d9488', '#84cc16', '#0891b2', '#34d399'], 'book'],
  '/briefing': [['#0284c7', '#6366f1', '#06b6d4', '#a78bfa'], 'bell'],
  '/health': [['#059669', '#06b6d4', '#10b981', '#2dd4bf'], 'gauge'],
  '/limits': [['#d97706', '#facc15', '#ea580c', '#fbbf24'], 'layers'],
  '/settings-check': [['#475569', '#6366f1', '#334155', '#818cf8'], 'scan'],
  '/clients': [['#db2777', '#8b5cf6', '#f472b6', '#a78bfa'], 'globe'],
  '/wall': [['#0891b2', '#2563eb', '#22d3ee', '#3b82f6'], 'grid'],
  '/pipeline': [['#4f46e5', '#d946ef', '#6366f1', '#f0abfc'], 'flow'],
  '/reviews': [['#2563eb', '#14b8a6', '#3b82f6', '#5eead4'], 'diff'],
  '/studio': [['#c026d3', '#f97316', '#a21caf', '#fb923c'], 'cube'],
  '/create': [['#9333ea', '#f43f5e', '#7c3aed', '#fb7185'], 'sparkle'],
  '/design': [['#ea580c', '#db2777', '#f59e0b', '#f472b6'], 'palette'],
  '/orbit': [['#1e40af', '#7c3aed', '#0ea5e9', '#6d28d9'], 'radar'],
  '/onboard': [['#16a34a', '#0ea5e9', '#22c55e', '#38bdf8'], 'github'],
  '/databases': [['#0f766e', '#2563eb', '#14b8a6', '#60a5fa'], 'db'],
  '/backups': [['#4338ca', '#0891b2', '#6366f1', '#22d3ee'], 'archive'],
  '/vault': [['#334155', '#7c3aed', '#1e293b', '#a78bfa'], 'lock'],
  '/updates': [['#0284c7', '#22c55e', '#0ea5e9', '#4ade80'], 'bolt'],
  '/activity': [['#6366f1', '#ec4899', '#8b5cf6', '#f472b6'], 'activity'],
  '/ledger': [['#0369a1', '#a16207', '#0ea5e9', '#eab308'], 'table'],
  '/automation': [['#7c3aed', '#14b8a6', '#8b5cf6', '#2dd4bf'], 'gauge'],
  '/host': [['#1f2937', '#2563eb', '#374151', '#60a5fa'], 'server'],
  '/connections': [['#2563eb', '#9333ea', '#3b82f6', '#c084fc'], 'key'],
  '/users': [['#0891b2', '#7c3aed', '#06b6d4', '#a78bfa'], 'user'],
  '/account': [['#4f46e5', '#0d9488', '#6366f1', '#2dd4bf'], 'user'],
};
const keyOf = (p) => (p.startsWith('/app/') ? '/app' : p.startsWith('/orbit') ? '/orbit' : p.startsWith('/reviews') ? '/reviews' : p);
export const lookFor = (p) => LOOK[keyOf(p)] || LOOK['/'];

let band = null;
/** Paint the band for path p behind the page in col (the main column). */
export function dress(col, main, p) {
  const [c, mark] = lookFor(p);
  if (!band) {
    band = h('div', { class: 'pg-band', 'aria-hidden': 'true' }, h('div', { class: 'pg-mesh' }, h('i'), h('i'), h('i'), h('i')), h('div', { class: 'pg-art' }));
    col.insertBefore(band, main);
  }
  c.forEach((v, i) => band.style.setProperty(`--w${i + 1}`, v));
  document.documentElement.style.setProperty('--pg', c[0]);
  document.documentElement.style.setProperty('--pg-2', c[1]);
  band.querySelector('.pg-art').replaceChildren(icon(mark, 240));
  band.classList.remove('in'); void band.offsetWidth; band.classList.add('in');
  document.documentElement.dataset.page = keyOf(p).slice(1) || 'home';
  countUp(main);
}

/** Numbers in readings count up from zero when a page arrives. */
function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  setTimeout(() => {
    root.querySelectorAll('.stat .v, .hc-cell b, .hb-big, .hb-score b, .kpi b').forEach((el) => {
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.textContent));
      if (!node || el.dataset.counted) return;
      const m = /^(\D*)(\d[\d,]*(?:\.\d+)?)(.*)$/s.exec(node.textContent);
      if (!m) return;
      const end = parseFloat(m[2].replace(/,/g, '')); const dec = (m[2].split('.')[1] || '').length; const t0 = performance.now(); const dur = 900;
      el.dataset.counted = '1';
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / dur); const e = 1 - (1 - k) ** 3;
        if (node.isConnected && node.textContent.startsWith(m[1])) node.textContent = `${m[1]}${(end * e).toFixed(dec)}${m[3]}`;
        if (k < 1 && node.isConnected) requestAnimationFrame(tick); else if (node.isConnected) node.textContent = `${m[1]}${m[2]}${m[3]}`;
      };
      requestAnimationFrame(tick);
    });
  }, 60);
}

// once the page scrolls past the band, the top bar turns solid
addEventListener('scroll', () => document.documentElement.classList.toggle('scrolled', scrollY > 24), { passive: true });
