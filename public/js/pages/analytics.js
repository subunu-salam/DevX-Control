// Performance analytics: how fast and how reliably every live project answered over the last 12 hours.
import { h, clear, fmt } from '../ui.js';
import { api } from '../api.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); e.append(...kids.filter(Boolean)); return e; };
const ms = (v) => (v == null ? '-' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const ist = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** One project's response time over time: the line, a shaded floor, red ticks where it was down. */
function trend(series, top) {
  const W = 320, H = 92, P = 4; const pts = series.pts; if (!pts.length) return h('p', { class: 'muted small an-empty' }, 'No checks yet.');
  const t0 = pts[0][0], t1 = pts.at(-1)[0] || t0 + 1; const x = (t) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P); const y = (v) => H - 14 - (Math.min(v, top) / top) * (H - 26);
  let d = ''; let started = false; for (const [t, v] of pts) { if (v == null) { started = false; continue; } d += `${started ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`; started = true; }
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'an-trend', role: 'img', 'aria-label': `${series.name}: response time over the last ${Math.round((t1 - t0) / 3600000) || 1} hours` },
    s('line', { x1: P, x2: W - P, y1: y(top), y2: y(top), class: 'grid' }), s('line', { x1: P, x2: W - P, y1: y(1000), y2: y(1000), class: 'grid sec' }),
    s('text', { x: W - P, y: y(1000) - 3, 'text-anchor': 'end', class: 'lab' }, '1 s'),
    d ? s('path', { d: `${d}L${x(t1).toFixed(1)} ${H - 14}L${x(pts.find((p) => p[1] != null)?.[0] ?? t0).toFixed(1)} ${H - 14}Z`, class: 'area' }) : null,
    d ? s('path', { d, class: 'ln' }) : null,
    ...pts.filter((p) => p[2] === 0).map(([t]) => s('rect', { x: x(t) - 1.5, y: H - 12, width: 3, height: 10, class: 'down' })),
    s('text', { x: P, y: H - 1, class: 'lab' }, ist(t0)), s('text', { x: W - P, y: H - 1, 'text-anchor': 'end', class: 'lab' }, ist(t1)));
  return svg;
}

/** Latency spread: how many checks landed in each speed band. */
function histogram(bins) {
  const W = 520, H = 170, L = 8, B = 30; const max = Math.max(1, ...bins.map((b) => b.n)); const bw = (W - L * 2) / bins.length;
  return s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'an-hist', role: 'img', 'aria-label': 'Number of checks in each response-time band' },
    ...bins.flatMap((b, i) => { const hgt = (b.n / max) * (H - B - 18); const slow = b.upTo == null || b.upTo > 1500; return [
      s('rect', { x: L + i * bw + 3, y: H - B - hgt, width: bw - 6, height: Math.max(1, hgt), rx: 2, class: slow ? 'bar slow' : 'bar' }, s('title', {}, `${b.n} checks ${b.upTo ? `under ${ms(b.upTo)}` : 'over 5 s'}`)),
      b.n ? s('text', { x: L + i * bw + bw / 2, y: H - B - hgt - 5, 'text-anchor': 'middle', class: 'val' }, String(b.n)) : null,
      s('text', { x: L + i * bw + bw / 2, y: H - 12, 'text-anchor': 'middle', class: 'lab' }, b.upTo ? `<${b.upTo >= 1000 ? `${b.upTo / 1000}s` : b.upTo}` : '5s+')]; }));
}

export function analyticsPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Performance analytics' }]);
  const index = h('section', { class: 'panel an-index' }); const grid = h('div', { class: 'an-grid' }); const hist = h('section', { class: 'panel' }); const mix = h('section', { class: 'panel' });
  const matrix = h('section', { class: 'panel an-matrix' }); const log = h('section', { class: 'panel an-log' });
  const el = h('div', { class: 'stack' },
    h('header', { class: 'page-head' }, h('div', {}, h('div', { class: 'hud-eyebrow' }, 'Last 12 hours of checks'), h('h1', {}, 'Performance analytics'), h('p', { class: 'lede' }, 'How fast and how reliably each live project answered. Red ticks under a chart mark checks where it did not answer.'))),
    index, h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Response time by project'), h('span', { class: 'grow' }), h('span', { class: 'muted small' }, 'Same scale on every chart')), grid),
    h('div', { class: 'an-two' }, hist, mix), matrix, log);
  async function load() {
    let d; try { d = await api('/harbor/analytics'); } catch (e) { clear(index).append(h('div', { class: 'banner bad' }, e.message)); return; }
    const scored = d.health.filter((x) => x.score != null); const avg = scored.length ? Math.round(scored.reduce((a, x) => a + x.score, 0) / scored.length) : null;
    const up = d.series.filter((x) => !['down', 'crashing'].includes(x.status)).length;
    clear(index).append(h('div', { class: 'an-index-row' },
      h('div', { class: 'an-big' }, h('span', { class: 'k' }, 'Fleet health index'), h('b', {}, avg == null ? '-' : `${avg}`), h('small', {}, 'average health score out of 100')),
      h('div', { class: 'an-bar', role: 'img', 'aria-label': `Fleet health ${avg ?? 'unknown'} out of 100` }, h('i', { style: { width: `${avg ?? 0}%` }, dataset: { g: avg == null ? '' : avg >= 85 ? 'A' : avg >= 70 ? 'B' : avg >= 50 ? 'C' : 'D' } })),
      h('div', { class: 'an-kpis' }, h('div', {}, h('span', {}, 'Answering now'), h('b', {}, `${up} / ${d.series.length}`)), h('div', {}, h('span', {}, 'Checks counted'), h('b', {}, fmt.num ? fmt.num(d.samples) : String(d.samples))), h('div', {}, h('span', {}, 'Median response'), h('b', {}, ms(median(d.series.flatMap((x) => x.pts.map((p) => p[1]).filter((v) => v != null)))))))));
    const top = Math.max(1200, Math.min(6000, Math.max(...d.series.flatMap((x) => x.pts.map((p) => p[1] || 0)))) * 1.1);
    clear(grid).append(...d.series.map((x) => h('a', { class: 'an-card', href: `#/app/${x.id}`, dataset: { s: x.status } },
      h('div', { class: 'an-card-h' }, h('b', {}, x.name), h('span', { class: 'mono' }, ms(x.pts.at(-1)?.[1]))), trend(x, top),
      h('div', { class: 'an-card-f muted small' }, `${x.uptime24h ?? '-'}% today`, h('span', {}, `${x.uptime7d ?? '-'}% this week`)))));
    clear(hist).append(h('div', { class: 'panel-head' }, h('h2', {}, 'Latency spread'), h('span', { class: 'grow' }), h('span', { class: 'muted small' }, 'checks per speed band')), h('div', { class: 'an-pad' }, histogram(d.bins)));
    const count = (st) => d.series.filter((x) => st.includes(x.status)).length; const mixes = [['Up', count(['healthy']), 'ok'], ['Slow', count(['degraded']), 'warn'], ['Down', count(['down', 'crashing']), 'bad'], ['Checking', count(['unknown', 'stopped']), 'idle']];
    clear(mix).append(h('div', { class: 'panel-head' }, h('h2', {}, 'Status right now')), h('div', { class: 'an-pad' },
      h('div', { class: 'an-stack', role: 'img', 'aria-label': mixes.map(([k, n]) => `${n} ${k}`).join(', ') }, ...mixes.filter(([, n]) => n).map(([k, n, c]) => h('i', { class: c, style: { flex: n }, title: `${n} ${k}` }))),
      h('ul', { class: 'an-legend' }, ...mixes.map(([k, n, c]) => h('li', {}, h('i', { class: c }), h('span', {}, k), h('b', {}, String(n)))))));
    const cell = (p) => !p ? h('td', { class: 'na' }, '-') : h('td', { dataset: { q: p.got >= p.max * 0.9 ? 'good' : p.got >= p.max * 0.5 ? 'fair' : 'poor' }, title: p.note }, p.note);
    const part = (x, id) => x.parts?.find((p) => p.id === id);
    clear(matrix).append(h('div', { class: 'panel-head' }, h('h2', {}, 'Service health matrix'), h('span', { class: 'grow' }), h('a', { class: 'btn sm', href: '#/health' }, 'Health scores')),
      h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, ...['Project', 'Uptime, 7 days', 'Speed', 'Certificate', 'Incidents', 'Code', 'Grade'].map((t) => h('th', {}, t)))),
        h('tbody', {}, ...d.health.map((x) => h('tr', {}, h('td', {}, h('a', { href: `#/app/${x.id}` }, h('b', {}, x.name))), cell(part(x, 'uptime')), cell(part(x, 'speed')), cell(part(x, 'cert')), cell(part(x, 'incidents')), cell(part(x, 'code')),
          h('td', {}, x.grade ? h('span', { class: 'hb-grade-chip', dataset: { g: x.grade } }, `${x.grade} ${x.score}`) : '-')))))));
    clear(log).append(h('div', { class: 'panel-head' }, h('h2', {}, 'Server log'), h('span', { class: 'grow' }), h('a', { class: 'btn sm', href: '#/activity' }, 'Full log')),
      h('pre', { class: 'hterm' }, ...d.log.map((e) => h('div', { dataset: { l: e.level } }, h('span', { class: 't' }, new Date(e.t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata' })), ' ', h('span', { class: 'l' }, (e.level || 'info').toUpperCase().padEnd(4)), ' ', e.app ? h('span', { class: 'a' }, `[${e.app}] `) : '', e.msg))));
  }
  const median = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  load(); const timer = setInterval(load, 60000);
  return { el, title: 'Analytics', destroy() { clearInterval(timer); } };
}
