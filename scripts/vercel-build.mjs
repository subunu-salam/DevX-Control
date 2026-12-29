// Packs the panel for Vercel (Build Output API): public/ becomes static files, everything else one Node function.
// Usage: node scripts/vercel-build.mjs [output folder]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packPage } from '../lib/assets.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(root, '.vercel/output'));
const fn = path.join(out, 'functions/server.func');
const json = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2));
const noJarvis = (src) => !/[\\/](public|lib)[\\/]jarvis$/.test(src); // disabled upstream, so not shipped

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(fn, { recursive: true });
fs.cpSync(path.join(root, 'public'), path.join(out, 'static'), { recursive: true, filter: noJarvis });
// one stylesheet and preloaded modules, so a visit needs far fewer round trips (lib/assets.js)
const packed = packPage(path.join(root, 'public'));
fs.writeFileSync(path.join(out, 'static/index.html'), packed.html);
fs.writeFileSync(path.join(out, 'static', packed.cssPath), packed.css);
console.log(`Packed ${packed.sheets} stylesheets into ${packed.cssPath}; ${packed.modules} modules preloaded`);
for (const f of ['server.js', 'package.json', 'openapi.yaml', 'apps.demo.json', 'vercel', 'lib', 'public/js/lib'])
  fs.cpSync(path.join(root, f), path.join(fn, f), { recursive: true, filter: noJarvis });
// Vercel functions have no git, but repo scans and Studio need it: take the build machine's copy and the libraries it uses.
function packGit() {
  const sh = (c, ...a) => execFileSync(c, a, { encoding: 'utf8' });
  const core = sh('git', '--exec-path').trim(); const to = path.join(fn, 'git'); const lib = path.join(to, 'lib');
  fs.mkdirSync(path.join(to, 'bin'), { recursive: true }); fs.mkdirSync(path.join(to, 'core')); fs.mkdirSync(lib);
  const bins = ['git', 'git-remote-https'].map((b) => [b, fs.realpathSync(path.join(core, b))]);
  for (const [b, from] of bins) {
    fs.copyFileSync(from, path.join(to, 'core', b)); fs.chmodSync(path.join(to, 'core', b), 0o755);
    for (const m of sh('ldd', from).matchAll(/=> (\/\S+)/g)) if (!/\/(ld-linux|libc|libm|libpthread|libdl|librt|libresolv)[-.]/.test(m[1])) fs.copyFileSync(fs.realpathSync(m[1]), path.join(lib, path.basename(m[1])));
  }
  const ca = ['/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/certs/ca-certificates.crt'].find((f) => fs.existsSync(f));
  if (ca) fs.copyFileSync(fs.realpathSync(ca), path.join(to, 'ca.pem'));
  fs.writeFileSync(path.join(to, 'bin/git'), '#!/bin/sh\nd=$(cd "$(dirname "$0")/.." && pwd)\nexport GIT_EXEC_PATH="$d/core" GIT_TEMPLATE_DIR="" GIT_CONFIG_NOSYSTEM=1 GIT_SSL_CAINFO="${GIT_SSL_CAINFO:-$d/ca.pem}"\nexport LD_LIBRARY_PATH="$d/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"\nexec "$d/core/git" "$@"\n', { mode: 0o755 });
  console.log(`Packed ${sh(path.join(to, 'bin/git'), '--version').trim()}`);
}
try { packGit(); } catch (e) { console.warn(`git not packed, so repo features will be off: ${e.message}`); }
json(path.join(fn, '.vc-config.json'), { runtime: 'nodejs22.x', handler: 'vercel/index.js', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 300 });

// Same headers server.js sends, for the pages Vercel serves directly.
const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin',
};
json(path.join(out, 'config.json'), { version: 3, crons: [{ path: '/cron/daily', schedule: '30 2 * * *' }], routes: [
  { src: '/(?!preview/|api/|themes/|whatsnew/).*', headers, continue: true },
  // files whose name changes with their content, and libraries that never change, are kept by the browser
  { src: '/css/pack-[0-9a-f]+\\.css', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
  { src: '/(?:vendor|fonts)/.*', headers: { 'Cache-Control': 'public, max-age=2592000' }, continue: true },
  { src: '/(?:index\\.html)?', headers: { 'Cache-Control': 'no-cache' }, continue: true },
  { handle: 'filesystem' },
  { src: '/.*', dest: '/server' },
] });
console.log(`Vercel output written to ${out}`);
