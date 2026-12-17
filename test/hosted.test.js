import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cleanHosted, hostedAllows } from '../lib/hosted.js';
import { readCompose } from '../lib/composeread.js';
import { makePublicGit } from '../lib/gitpublic.js';
import { makeLedger, KINDS, KIND_GROUPS } from '../lib/ledger.js';
import { registryAudit } from '../lib/scanners.js';
import { basicAnswer } from '../lib/assistant-basic.js';

test('watched apps accept public https addresses only', () => {
  const a = cleanHosted({ name: 'My Shop', url: 'https://my-shop.vercel.app/health', repo: 'https://github.com/me/shop.git' });
  assert.deepEqual([a.id, a.repo, a.urls[0].url, a.urls[0].path, a.hosted], ['my-shop', 'me/shop', 'https://my-shop.vercel.app', '/health', true]);
  assert.equal(cleanHosted({ name: 'My Shop', url: 'https://x.com' }, (id) => id === 'my-shop').id, 'my-shop-2');
  for (const url of ['http://x.com', 'https://localhost', 'https://10.0.0.5', 'https://169.254.169.254/latest', 'https://[::1]/', 'https://db.internal', 'https://x.com:8443', 'nope']) assert.throws(() => cleanHosted({ name: 'x', url }), url);
});
test('simulated features are refused for watched apps', () => {
  assert.ok(hostedAllows('/apps/shop')); assert.ok(hostedAllows('/apps/shop/history'));
  for (const p of ['/apps/shop/view-token', '/apps/shop/look', '/apps/shop/design/apply', '/apps/shop/upgrades/scan', '/apps/shop/releases/generate']) assert.ok(hostedAllows(p), p);
  for (const p of ['/apps/shop/restart', '/apps/shop/backup', '/apps/shop/redeploy', '/apps/shop/secrets/reveal', '/apps/shop/db/tables', '/apps/shop/mongo']) assert.equal(hostedAllows(p), false, p);
});
test('compose files are read without Docker', () => {
  const s = readCompose('version: "3"\nservices:\n  web:\n    build: .\n    ports:\n      - "8080:3000"\n      - target: 9000\n        published: 9001\n    healthcheck:\n      test: ["CMD", "curl", "http://localhost:3000/healthz"]\n  db:\n    image: postgres:16 # db\n    expose: ["5432"]\nvolumes:\n  data:\n');
  assert.deepEqual(s.map((x) => [x.name, x.image, x.build, x.ports, x.published, x.expose]), [['web', null, true, [3000, 9000], [8080, 9001], []], ['db', 'postgres:16', false, [], [], [5432]]]);
  assert.match(s[0].healthcheck, /localhost:3000\/healthz/);
});
test('public repos are read with git', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-')); const src = path.join(tmp, 'me', 'shop.git'); fs.mkdirSync(src, { recursive: true });
  const g = (...a) => execFileSync('git', ['-C', src, '-c', 'user.name=T', '-c', 'user.email=t@t', ...a]);
  g('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(src, 'a b.txt'), 'hello'); g('add', '-A'); g('commit', '-q', '-m', 'First | commit');
  const p = makePublicGit({ dir: path.join(tmp, 'cache'), base: `file://${tmp}`, token: '', ttl: 0 });
  assert.deepEqual((await p.tree('me/shop')).files, [{ path: 'a b.txt', size: 5 }]);
  assert.equal(await p.file('me/shop', 'a b.txt'), 'hello'); assert.deepEqual(await p.branches('me/shop'), ['main']);
  assert.equal((await p.log('me/shop'))[0].subject, 'First | commit');
  fs.writeFileSync(path.join(src, 'a b.txt'), 'changed'); g('commit', '-qam', 'Second');
  assert.equal(await p.file('me/shop', 'a b.txt'), 'changed');
  await assert.rejects(p.tree('../etc'), /owner\/name/); await assert.rejects(p.tree('me/none'));
});
test('the sample report engine answers every report and breakdown, the same way each time', async () => {
  const l = makeLedger({ sample: true }); assert.equal((await l.engine()).sample, true);
  for (const kind of KINDS) for (const group of KIND_GROUPS[kind].length ? KIND_GROUPS[kind] : ['']) {
    const body = { kind, group, from: '2026-01-01', to: '2026-01-07' }; const o = { today: '2026-02-01' };
    const r = await l.run(body, o); assert.ok(r.rows.length, `${kind}/${group}`); assert.deepEqual(await l.run(body, o), r);
    for (const c of r.columns) assert.ok(r.rows[0][c.key] !== undefined, `${kind}/${group}/${c.key}`);
  }
});
test('dependency audit works without Docker', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'au-')); fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ packages: { '': { name: 'x', version: '1.0.0' }, 'node_modules/lodash': { version: '4.17.0' }, 'node_modules/a/node_modules/@s/b': { version: '1.2.3' } } }));
  let sent; const r = await registryAudit(dir, Date.now(), async (_u, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ lodash: [{ severity: 'low', title: 'minor' }, { severity: 'critical', title: 'bad' }] }) }; });
  assert.deepEqual(sent, { lodash: ['4.17.0'], '@s/b': ['1.2.3'] }); assert.equal(r.items[0].sev, 'high'); assert.match(r.summary, /1 vulnerable package/);
});
test('basic assistant answers only from live data', () => {
  const apps = [{ name: 'Shop', status: 'down', urls: ['https://s.x'] }, { name: 'Blog', status: 'healthy', ms: 90, urls: [] }];
  assert.match(basicAnswer({ question: 'is everything ok?', apps, events: [], reason: 'R.' }), /1 of 2 apps are running[\s\S]*Shop: down[\s\S]*R\.$/);
  assert.match(basicAnswer({ question: 'how is blog', apps, events: [], reason: '' }), /^Blog: running, 90 ms/);
});

test('the preview sends responsive images through the preview address too', async () => {
  const { rewriteHtml, shimJs } = await import('../lib/preview.js');
  const out = rewriteHtml('<html><head></head><body><img srcset="/_next/image?url=%2Fa.jpg&w=64 1x, /_next/image?url=%2Fa.jpg&w=128 2x"></body></html>', '/preview/x/t');
  assert.equal(out.match(/\/preview\/x\/t\/_next\/image/g).length, 2);
  assert.doesNotThrow(() => new Function(shimJs('/preview/x/t', '/')));
});
