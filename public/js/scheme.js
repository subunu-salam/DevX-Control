// Applies the console look as early as possible: accent color, component kit, fine tuning.
// Persists in localStorage. Does not touch the apps DevX Fleet manages.
import { SCHEMES, KITS, AXES, CONSOLE_THEMES, normalizeSkin, schemeSpec, buildConsoleCss, activeTheme } from './lib/consolelook.js';

const KEY = 'dc-look';


function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeSkin(JSON.parse(raw));
    const legacy = localStorage.getItem('dc-scheme');
    if (SCHEMES[legacy]) return normalizeSkin({ scheme: legacy });
  } catch { /* private mode or bad JSON */ }
  return normalizeSkin({});
}
function write(skin) {
  const s = normalizeSkin(skin);
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    localStorage.setItem('dc-scheme', s.scheme === 'custom' ? 'violet' : s.scheme);
  } catch { /* private mode */ }
  return s;
}
function emit(skin) {
  window.dispatchEvent(new CustomEvent('dc:scheme', { detail: skin.scheme }));
  window.dispatchEvent(new CustomEvent('dc:look', { detail: skin }));
}
function paintKit(skin) {
  const css = buildConsoleCss(skin);
  let el = document.getElementById('dc-kit');
  if (!css) { el?.remove(); return; }
  if (!el) { el = document.createElement('style'); el.id = 'dc-kit'; document.head.append(el); }
  el.textContent = css;
  document.head.append(el);
}
function paintScheme(skin) {
  const spec = schemeSpec(skin);
  document.documentElement.dataset.scheme = spec.id;
  document.documentElement.dataset.kit = skin.kit;
  let el = document.getElementById('dc-scheme');
  if (spec.hue == null) { el?.remove(); return; }
  if (!el) { el = document.createElement('style'); el.id = 'dc-scheme'; document.head.append(el); }
  const t = Math.round(spec.hue);
  el.textContent = `:root[data-theme="light"]{--accent:hsl(${t} 72% 31%);--accent-soft:hsl(${t} 60% 40% / .12)}:root[data-theme="dark"]{--accent:hsl(${t} 82% 74%);--accent-soft:hsl(${t} 80% 70% / .16)}`;
  const kit = document.getElementById('dc-kit');
  if (kit) document.head.append(kit);
}
function apply(skin) {
  const s = normalizeSkin(skin);
  paintKit(s);
  return paintScheme(s);
}

const getSkin = () => read();
const get = () => read().scheme;
const set = (name) => {
  if (!SCHEMES[name]) return;
  const skin = write({ ...read(), scheme: name, custom: '' });
  emit(skin);
  return apply(skin);
};
const setSkin = (partial) => {
  const prev = read();
  const next = { ...prev, ...partial };
  if (partial && partial.scheme && partial.scheme !== 'custom') next.custom = '';
  for (const key of ['radius', 'density', 'font', 'glass', 'custom']) {
    if (partial && partial[key] === '') delete next[key];
  }
  const skin = write(next);
  emit(skin);
  return apply(skin);
};
const applyTheme = (id) => {
  const t = CONSOLE_THEMES.find((x) => x.id === id);
  if (!t) return;
  return setSkin({ scheme: t.scheme, kit: t.kit, radius: '', density: '', font: '', glass: '', custom: '' });
};
const reset = () => {
  try { localStorage.removeItem(KEY); localStorage.setItem('dc-scheme', 'violet'); } catch { /* ignore */ }
  const skin = normalizeSkin({});
  emit(skin);
  return apply(skin);
};

window.dcScheme = { SCHEMES, KITS, AXES, CONSOLE_THEMES, get, set, getSkin, setSkin, applyTheme, reset, activeTheme: () => activeTheme(read()) };
apply(read());
