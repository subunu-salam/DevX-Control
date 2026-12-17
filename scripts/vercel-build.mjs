// Packs the panel for Vercel (Build Output API): public/ becomes static files, everything else one Node function.
// Usage: node scripts/vercel-build.mjs [output folder]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(root, '.vercel/output'));
const fn = path.join(out, 'functions/server.func');
const json = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2));
const noJarvis = (src) => !/[\\/](public|lib)[\\/]jarvis$/.test(src); // disabled upstream, so not shipped

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(fn, { recursive: true });
fs.cpSync(path.join(root, 'public'), path.join(out, 'static'), { recursive: true, filter: noJarvis });
for (const f of ['server.js', 'package.json', 'openapi.yaml', 'apps.demo.json', 'vercel', 'lib', 'public/js/lib'])
  fs.cpSync(path.join(root, f), path.join(fn, f), { recursive: true, filter: noJarvis });
json(path.join(fn, '.vc-config.json'), { runtime: 'nodejs22.x', handler: 'vercel/index.js', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 300 });

// Same headers server.js sends, for the pages Vercel serves directly.
const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin',
};
json(path.join(out, 'config.json'), { version: 3, routes: [
  { src: '/(?!preview/|api/|themes/|whatsnew/).*', headers, continue: true },
  { handle: 'filesystem' },
  { src: '/.*', dest: '/server' },
] });
console.log(`Vercel output written to ${out}`);
