// DevX Harbor pages rendered on the server: the public client status page and the printable monthly report.
// Plain HTML with no scripts on the status page, so it loads anywhere and shows nothing beyond what is listed.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const day = (k) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shade = (v) => (v == null ? 'none' : v >= 99.5 ? 'up' : v >= 95 ? 'part' : 'down');
const FLAG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 2v20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M4 3h17l-5.5 5.5L21 14H4z" fill="#ffc53d"/></svg>';

const BASE = `
@font-face{font-family:Archivo;src:url(/fonts/archivo.woff2) format("woff2");font-weight:100 900;font-stretch:62% 125%}
*{box-sizing:border-box}body{margin:0;font:400 15px/1.5 Archivo,system-ui,sans-serif;color:#06262e;background:#eef8f8}
.wrap{max-width:920px;margin:0 auto;padding:28px 20px 60px}.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.02em;color:#04303a}
h1{font-size:34px;line-height:1.1;margin:22px 0 6px;font-stretch:112%}.lede{color:#27505a;margin:0 0 22px}
.card{background:#fff;border:1px solid #cfe8e6;border-radius:14px;padding:18px 20px;margin:0 0 14px;box-shadow:0 10px 26px -18px rgba(2,62,74,.35)}
.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.grow{flex:1}.name{font-weight:650;font-size:17px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:2px 10px;border-radius:99px;font-weight:600;font-size:13px}
.pill.up{background:#dcf6e9;color:#075f3d}.pill.partial{background:#fff1d1;color:#7a4700}.pill.down{background:#ffe1e5;color:#9b1029}.pill.checking{background:#e6eef0;color:#3f626b}
.bars{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:3px;margin:14px 0 6px}.bars i{height:30px;border-radius:3px;background:#d8e6e8}
.bars i.up{background:#2bb673}.bars i.part{background:#f2a93b}.bars i.down{background:#e0455f}.axis{display:flex;justify-content:space-between;color:#4f6f77;font-size:12.5px}
.inc{margin:10px 0 0;padding:0;list-style:none;font-size:14px;color:#27505a}.inc li{padding:6px 0;border-top:1px solid #e3eff0}
.foot{color:#4f6f77;font-size:13px;margin-top:22px}.big{font-size:20px;font-weight:650}
.banner{display:flex;gap:10px;align-items:center;padding:14px 18px;border-radius:14px;font-weight:600;margin-bottom:18px}.banner.ok{background:#04303a;color:#fff}.banner.bad{background:#9b1029;color:#fff}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #e3eff0}th{color:#4f6f77;font-weight:600}td.r,th.r{text-align:right}
.print{position:fixed;right:20px;top:18px;padding:10px 16px;border:0;border-radius:10px;background:#ffc53d;color:#2b1a00;font:600 14px Archivo,sans-serif;cursor:pointer}
@media print{.print{display:none}body{background:#fff}.card{box-shadow:none;break-inside:avoid}}`;

export function statusHtml(d) {
  if (!d) return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Status page not found</title><style>${BASE}</style></head><body><div class="wrap"><div class="brand">${FLAG} Status</div><h1>This status page does not exist</h1><p class="lede">Check the link you were given, or ask the team that shared it.</p></div></body></html>`;
  const label = { up: 'Operational', partial: 'Partly working', down: 'Not responding', checking: 'Checking' };
  const n = d.days.length;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60"><meta name="robots" content="noindex">
<title>${esc(d.title)} status</title><style>${BASE}</style></head><body><div class="wrap">
<div class="brand">${FLAG} ${esc(d.title)} status</div>
<h1>${d.all ? 'All systems are working' : 'Some systems need attention'}</h1>
<p class="lede">Updated ${esc(when(d.updated))} IST. This page refreshes every minute.</p>
${d.projects.map((p) => `<section class="card"><div class="row"><span class="name">${esc(p.name)}</span><span class="grow"></span><span class="pill ${p.status}">${label[p.status]}</span></div>
<div class="bars" style="--n:${n}" role="img" aria-label="Uptime for each of the last ${n} days">${p.days.map((v, i) => `<i class="${shade(v)}" title="${esc(day(d.days[i]))}: ${v == null ? 'no data' : `${v}% up`}"></i>`).join('')}</div>
<div class="axis"><span>${esc(day(d.days[0]))}</span><span>${p.uptime30d == null ? 'Not enough data yet' : `${p.uptime30d}% uptime`}</span><span>Today</span></div>
${p.incidents.length ? `<ul class="inc">${p.incidents.map((i) => `<li>${esc(when(i.start))}: ${esc(i.cause)}${i.end ? `, resolved after ${Math.max(1, Math.round((i.end - i.start) / 60000))} min` : ', ongoing'}</li>`).join('')}</ul>` : ''}</section>`).join('')}
<p class="foot">Grey days are before monitoring started (${esc(new Date(d.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}). Powered by DevX Harbor.</p>
</div></body></html>`;
}

export function reportHtml(d) {
  const all = d.projects.filter((p) => p.uptime != null); const avg = all.length ? (all.reduce((s, p) => s + p.uptime, 0) / all.length).toFixed(1) : null;
  const incidents = d.projects.flatMap((p) => p.incidents.map((i) => ({ ...i, name: p.name }))).sort((a, b) => a.start - b.start);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)} - ${esc(d.label)} report</title><style>${BASE}</style></head><body>
<button class="print" type="button" id="print">Save as PDF</button><div class="wrap">
<div class="brand">${FLAG} DevX Harbor</div>
<h1>${esc(d.title)}: ${esc(d.label)} report</h1>
<p class="lede">Uptime, speed and incidents for every project we run for you this month.</p>
<div class="card row"><div class="grow"><div class="big">${avg == null ? 'No data yet' : `${avg}% average uptime`}</div><div class="lede" style="margin:0">${d.projects.length} project${d.projects.length === 1 ? '' : 's'}, ${incidents.length} incident${incidents.length === 1 ? '' : 's'}</div></div></div>
<section class="card"><table><thead><tr><th>Project</th><th class="r">Uptime</th><th class="r">Average response</th><th class="r">Incidents</th></tr></thead><tbody>
${d.projects.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td class="r">${p.uptime == null ? 'No data' : `${p.uptime}%`}</td><td class="r">${p.avgMs == null ? '-' : p.avgMs >= 1000 ? `${(p.avgMs / 1000).toFixed(1)} s` : `${p.avgMs} ms`}</td><td class="r">${p.incidents.length}</td></tr>`).join('')}
</tbody></table></section>
${d.projects.map((p) => `<section class="card"><div class="name">${esc(p.name)}</div><div class="bars" style="--n:${d.days.length}">${p.daily.map((v, i) => `<i class="${shade(v)}" title="${esc(day(d.days[i]))}: ${v == null ? 'no data' : `${v}%`}"></i>`).join('')}</div><div class="axis"><span>${esc(day(d.days[0]))}</span><span>${esc(day(d.days.at(-1)))}</span></div></section>`).join('')}
<section class="card"><div class="name">Incidents</div>${incidents.length ? `<table><thead><tr><th>When (IST)</th><th>Project</th><th class="r">Duration</th><th>Cause</th></tr></thead><tbody>${incidents.map((i) => `<tr><td>${esc(when(i.start))}</td><td>${esc(i.name)}</td><td class="r">${i.minutes} min${i.end ? '' : ' (ongoing)'}</td><td>${esc(i.cause)}</td></tr>`).join('')}</tbody></table>` : '<p class="lede" style="margin:8px 0 0">No incidents this month.</p>'}</section>
<p class="foot">Grey days have no data, usually because monitoring had not started yet. Generated ${esc(when(Date.now()))} IST by DevX Harbor.</p>
</div><script src="/js/harbor-print.js"></script></body></html>`;
}
