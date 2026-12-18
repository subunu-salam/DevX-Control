// The window onto the 3D harbour: the 3D box on the home page and the sign-in background share this one element.
// It owns when to draw: never while off screen, in a hidden tab, or paused.
import { h, clear, icon } from './ui.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const choice = () => { try { return localStorage.getItem('fleet-motion'); } catch { return null; } }; // 'on', 'off' or not chosen
const supported = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };
let one = null;

export function getStage() {
  if (one) return one;
  const canvas = h('canvas', { 'aria-hidden': 'true' }); const tags = h('div', { class: 'st-tags' }); const slot = h('div', { class: 'st-slot' });
  const toggle = h('button', { class: 'st-pause', type: 'button', onclick: () => { on = !(on && !tired); tired = false; asked = on; try { localStorage.setItem('fleet-motion', on ? 'on' : 'off'); } catch { /* private mode */ } paintToggle(); run(); } });
  const el = h('section', { class: 'stage', 'aria-label': 'Harbour view of your projects', dataset: { place: 'login' } }, canvas, tags, slot, toggle);
  let settled; const ready = new Promise((ok) => { settled = ok; }); let world = null, on = choice() ? choice() === 'on' : !reduce.matches, asked = choice() === 'on', tired = false, visible = true, raf = 0, last = 0, place = ['login', null], apps = [], position = () => 0, hovered = null, onPick = null; const heard = new Set();
  const paintToggle = () => { const go = on && !tired; const t = go ? 'Pause motion' : 'Play motion'; clear(toggle).append(icon(go ? 'pause' : 'play', 16)); toggle.title = t; toggle.setAttribute('aria-label', t); document.documentElement.classList.toggle('still', !on); };
  const hover = (id) => { if (id === hovered) return; hovered = id; world?.setHover(id); for (const [k, t] of world?.labels || []) t.classList.toggle('on', k === id); heard.forEach((f) => f(id)); };
  const night = () => document.documentElement.dataset.theme === 'dark';

  function frame(t) {
    raf = 0; if (!world || !on || tired || !visible || document.hidden) return;
    const gap = last ? t - last : 16; last = t; world.step(Math.min(0.05, gap / 1000)); world.draw();
    if (!asked && gap < 400 && !world.pace(gap)) { tired = true; paintToggle(); run(); return; } // too slow even at low resolution: keep a still picture, but leave the page transitions on
    raf = requestAnimationFrame(frame);
  }
  /** Starts the loop, or draws one settled picture when motion is off. */
  function run() {
    if (!world) return; last = 0;
    if (on && !tired) { if (!raf) raf = requestAnimationFrame(frame); return; }
    world.settle(); world.setNight(night(), true); world.go(place[0], place[1], true); requestAnimationFrame(() => { world.step(0.0001); world.draw(true); });
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) run(); }).observe(el);
  new ResizeObserver(() => { if (!on || tired) run(); }).observe(el);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
  new MutationObserver(() => { world?.setNight(night(), !on || tired); if (!on || tired) run(); }).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') world?.point((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });

  function label(a) {
    const t = h('a', { class: 'st-tag', href: `#/app/${a.id}`, onpointerenter: () => hover(a.id), onpointerleave: () => hover(null), onfocus: () => hover(a.id), onblur: () => hover(null) }); tags.append(t); return t;
  }
  function paintFleet() {
    if (!world) return; world.setFleet(apps, position); const keep = new Set(apps.map((a) => a.id));
    for (const [id, t] of world.labels) if (!keep.has(id)) { t.remove(); world.labels.delete(id); }
    for (const a of apps) {
      if (a.quiet) continue;
      const t = world.labels.get(a.id) || label(a); world.labels.set(a.id, t); const ms = ['down', 'crashing'].includes(a.status) ? 'No answer' : a.ms == null ? 'Checking' : a.ms >= 1000 ? `${(a.ms / 1000).toFixed(1)} s` : `${Math.round(a.ms)} ms`;
      t.dataset.s = a.status; const text = `${a.name.replace(/ \(sample\)$/, '')}|${ms}`; if (t.dataset.t !== text) { t.dataset.t = text; clear(t).append(h('b', {}, text.split('|')[0]), h('span', {}, ms)); }
    }
    if (!on || tired) run();
  }
  paintToggle();
  if (supported()) {
    import('./world.js').then(({ createWorld }) => {
      world = createWorld(canvas, { onPick: (id) => onPick?.(id), onHover: hover }); world.setNight(night(), true); world.go(place[0], place[1], true); paintFleet(); el.classList.add('ready'); run(); settled(true);
    }).catch((e) => { console.warn('3D view not available:', e.message); el.classList.add('flat'); settled(false); });
  } else { el.classList.add('flat'); settled(false); }

  one = {
    el, ready, hover, onHover: (f) => { heard.add(f); return () => heard.delete(f); }, pick: (f) => { onPick = f; },
    show(name, id = null) { place = [name, id]; el.dataset.place = name; if (world) { world.go(name, id); if (!on || tired) run(); } },
    fleet(list, pos) { apps = list; position = pos; paintFleet(); },
    fill(node) { clear(slot); if (node) slot.append(node); },
    /** For tests: what is drawn and where the camera is going. */
    get moving() { return on && !tired; }, get place() { return place; }, get world() { return world; },
  };
  return one;
}
