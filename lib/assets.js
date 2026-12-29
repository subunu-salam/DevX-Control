// Makes the panel load in fewer round trips, with no bundler:
//  - the stylesheets listed in index.html become one file whose name carries its content hash (cached for a year);
//  - every script module reachable from the entry scripts is listed as <link rel="modulepreload">, so the browser
//    fetches them all at once instead of discovering them one import at a time;
//  - preconnects to font hosts the page no longer uses are dropped (fonts are self-hosted).
// Used by scripts/vercel-build.mjs (written as static files) and by server.js (served from memory).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const IMPORT = /(?:^|[;\s}])(?:import|export)\s+(?:[\w*{}\s,$]+?\s+from\s+)?['"](\.{1,2}\/[^'"]+\.js)['"]/g;

/** Every module statically imported from the entry scripts, as site paths ("/js/ui.js"), entries first. */
export function moduleGraph(publicDir, entries) {
  const seen = new Set(); const order = [];
  const visit = (site) => {
    if (seen.has(site)) return; seen.add(site);
    const file = path.join(publicDir, site); if (!fs.existsSync(file)) return;
    order.push(site);
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(IMPORT)) visit(path.posix.normalize(path.posix.join(path.posix.dirname(site), m[1])));
  };
  entries.forEach(visit);
  return order;
}

/** The optimised index.html and the combined stylesheet. */
export function packPage(publicDir) {
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  const links = [...html.matchAll(/<link rel="stylesheet" href="(\/css\/[^"]+\.css)">\s*\n?/g)];
  const css = links.map(([, href]) => `/* ${href} */\n${fs.readFileSync(path.join(publicDir, href), 'utf8')}`).join('\n');
  const hash = crypto.createHash('sha256').update(css).digest('hex').slice(0, 12);
  const cssPath = `/css/pack-${hash}.css`;
  const entries = [...html.matchAll(/<script type="module" src="(\/js\/[^"]+\.js)"><\/script>/g)].map((m) => m[1]);
  const mods = moduleGraph(publicDir, entries);
  let out = html;
  if (links.length) {
    out = out.replace(links[0][0], `<link rel="stylesheet" href="${cssPath}">\n  `);
    for (const l of links.slice(1)) out = out.replace(l[0], '');
  }
  out = out.replace(/\s*<link rel="preconnect" href="https:\/\/fonts\.(googleapis|gstatic)\.com"[^>]*>/g, '');
  out = out.replace('</head>', `${mods.map((m) => `  <link rel="modulepreload" href="${m}">`).join('\n')}\n</head>`);
  return { html: out, css, cssPath, modules: mods.length, sheets: links.length };
}
