// Page movement. Panels swing up into place when you open a page, cards lean towards the pointer, buttons press down.
// All of it stops when motion is paused in the harbour view or the system asks for less motion.
const still = () => document.documentElement.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const RISE = '.page-head, .app-head, .tabs, .board, .recent, .panel, .upd, .banner, .score, .kt-card, .subtabs, .ob-steps, .orbit-sub, .empty';
const LEAN = '.upd, .kt-card, .theme-pick, .kit-pick, .agent, .score, .sheet-item, .repo, .review-card, .tpl';
const CURVE = 'cubic-bezier(.16, .9, .28, 1)';
let seen = new WeakSet(), until = 0, queue = 0, watch = null, below = null;

function rise(root) {
  if (still() || performance.now() > until) return;
  const fresh = [...root.querySelectorAll(RISE)].filter((n) => !seen.has(n) && !n.parentElement.closest(RISE) && !n.closest('.dialog, .palette'));
  for (const n of fresh) {
    seen.add(n); const top = n.getBoundingClientRect().top;
    if (top > innerHeight) { n.style.opacity = '0'; below.observe(n); continue; }
    lift(n, Math.min(queue++, 9) * 55);
  }
}
const lift = (n, delay) => n.animate([{ opacity: 0, transform: 'perspective(1100px) translateY(54px) rotateX(-16deg)', transformOrigin: '50% 0' }, { opacity: 1, transform: 'perspective(1100px) translateY(0) rotateX(0)', transformOrigin: '50% 0' }], { duration: 700, delay, easing: CURVE, fill: 'backwards' });

export const motion = {
  shell() {
    document.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || still()) return; const c = e.target.closest?.(LEAN); if (!c || c.closest('.ve-side')) return;
      const b = c.getBoundingClientRect(); const x = (e.clientX - b.left) / b.width - 0.5, y = (e.clientY - b.top) / b.height - 0.5; const k = Math.min(9, 2600 / b.width);
      c.classList.add('lean'); c.style.transform = `perspective(800px) rotateY(${(x * k).toFixed(2)}deg) rotateX(${(-y * k).toFixed(2)}deg) translateZ(10px)`;
      if (!c.dataset.lean) { c.dataset.lean = '1'; c.addEventListener('pointerleave', () => { c.style.transform = ''; }); }
    }, { passive: true });
    motion.shell = () => {};
  },
  /** Call on every page change. Content that loads a moment later joins in. */
  page(root) {
    watch?.disconnect(); below?.disconnect(); if (still()) return; seen = new WeakSet(); queue = 0; until = performance.now() + 2600;
    below = new IntersectionObserver((es) => es.filter((e) => e.isIntersecting).forEach((e, i) => { below.unobserve(e.target); e.target.style.opacity = ''; lift(e.target, i * 60); }), { rootMargin: '0px 0px -4% 0px' });
    rise(root); watch = new MutationObserver(() => rise(root)); watch.observe(root, { childList: true, subtree: true }); setTimeout(() => watch?.disconnect(), 2700);
  },
  decode() {}, refresh() {},
};
