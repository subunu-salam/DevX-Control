// DevX Harbor pages rendered on the server: the public client status page and the printable monthly report.
// Plain HTML with no scripts on the status page, so it loads anywhere and shows nothing beyond what is listed.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const day = (k) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shade = (v) => (v == null ? 'none' : v >= 99.5 ? 'up' : v >= 95 ? 'part' : 'down');
const FLAG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M14.60 12.00L22.60 12.00M13.84 13.84L19.50 19.50M12.00 14.60L12.00 22.60M10.16 13.84L4.50 19.50M9.40 12.00L1.40 12.00M10.16 10.16L4.50 4.50M12.00 9.40L12.00 1.40M13.84 10.16L19.50 4.50" stroke="#8b6a2e" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="12" r="6.6" fill="none" stroke="#8b6a2e" stroke-width="2.1"/><circle cx="12" cy="12" r="2.3" fill="#8b6a2e"/></svg>';

const BASE = `
@font-face{font-family:Barlow;src:url(/fonts/barlow-400.woff2) format("woff2");font-weight:400}@font-face{font-family:Barlow;src:url(/fonts/barlow-600.woff2) format("woff2");font-weight:600 700}@font-face{font-family:"Barlow Condensed";src:url(/fonts/barlow-cond-600.woff2) format("woff2");font-weight:600}
*{box-sizing:border-box}body{margin:0;font:400 15px/1.5 Barlow,system-ui,sans-serif;color:#0b1a26;background:#e8eef1}
.wrap{max-width:920px;margin:0 auto;padding:28px 20px 60px}.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.02em;color:#1a1d21}
h1{font:600 40px/1.05 "Barlow Condensed",Barlow,sans-serif;margin:22px 0 6px}.lede{color:#4a5059;margin:0 0 22px}
.card{background:#fff;border:1px solid #d9d5cd;border-radius:10px;padding:18px 20px;margin:0 0 14px;box-shadow:none}
.row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.grow{flex:1}.name{font-weight:650;font-size:17px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:2px 10px;border-radius:99px;font-weight:600;font-size:13px}
.pill.up{background:#dcf6e9;color:#075f3d}.pill.partial{background:#fff1d1;color:#7a4700}.pill.down{background:#ffe1e5;color:#9b1029}.pill.checking{background:#ece9e3;color:#4a5059}
.bars{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:3px;margin:14px 0 6px}.bars i{height:30px;border-radius:3px;background:#e2ded6}
.bars i.up{background:#1f9d63}.bars i.part{background:#f2a93b}.bars i.down{background:#e0455f}.axis{display:flex;justify-content:space-between;color:#6c727a;font-size:12.5px}
.inc{margin:10px 0 0;padding:0;list-style:none;font-size:14px;color:#27505a}.inc li{padding:6px 0;border-top:1px solid #ebe7e0}
.foot{color:#6c727a;font-size:13px;margin-top:22px}.big{font-size:20px;font-weight:650}
.banner{display:flex;gap:10px;align-items:center;padding:14px 18px;border-radius:14px;font-weight:600;margin-bottom:18px}.banner.ok{background:#1a1d21;color:#fff}.banner.bad{background:#9b1029;color:#fff}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #ebe7e0}th{color:#6c727a;font-weight:600}td.r,th.r{text-align:right}
.print{position:fixed;right:20px;top:18px;padding:10px 16px;border:0;border-radius:10px;background:#0b1a26;color:#f2f6f8;font:600 14px Barlow,sans-serif;cursor:pointer}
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

/** What someone sees after tapping the acknowledge link in a Harbormaster WhatsApp alert. */
export function ackHtml(r) {
  const title = !r.ok ? 'This link is not valid' : r.already ? `${esc(r.by)} is already on it` : 'Got it. You are on it.';
  const body = !r.ok ? 'It may be from an old alert, or the contact was removed. Open DevX Harbor to see what is happening.'
    : r.already ? `${esc(r.app)} was acknowledged earlier. No more reminders will be sent for this outage.`
    : `${esc(r.app)} is marked as yours. The rest of the on-call list was told, and reminders have stopped.${r.closed ? ' It has already recovered.' : ''}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${BASE}</style></head><body><div class="wrap"><div class="brand">${FLAG} DevX Harbor</div><h1>${title}</h1><p class="lede">${body}</p><p><a href="/#/harbormaster">Open Harbormaster</a></p></div></body></html>`;
}
