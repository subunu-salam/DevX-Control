import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeState } from '../vercel/state.js';

const memory = () => {
  let cur = null; let n = 0;
  return {
    async read(etag) { return cur ? (cur.etag === etag ? 'same' : cur) : null; },
    async write(body, etag) { if ((etag || null) !== (cur?.etag || null)) throw Object.assign(new Error('precondition'), { conflict: true }); cur = { body, etag: `e${++n}` }; return cur.etag; },
    writes: () => n,
  };
};
const copy = (store) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-')); return { dir, s: makeState({ dir, store }), put: (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }, get: (f) => fs.readFileSync(path.join(dir, f), 'utf8') }; };

test('a new copy of the app gets what another copy saved', async () => {
  const store = memory(); const a = copy(store); const b = copy(store);
  a.put('users.json', 'one'); a.put('creator/x/app.json', 'draft'); await a.s.save();
  (await b.s.fetch())();
  assert.equal(b.get('users.json'), 'one'); assert.equal(b.get('creator/x/app.json'), 'draft');
  assert.equal(await b.s.fetch(), null);
});
test('nothing is written when only activity changed', async () => {
  const store = memory(); const a = copy(store);
  a.put('users.json', 'one'); await a.s.save(); a.put('state.json', 'charts'); await a.s.save();
  assert.equal(store.writes(), 1);
});
test('two copies changing different files keep both changes, and deletions stick', async () => {
  const store = memory(); const a = copy(store); const b = copy(store);
  a.put('users.json', 'one'); a.put('old.json', 'x'); await a.s.save(); (await b.s.fetch())();
  a.put('themes.json', 'mine'); await a.s.save();
  b.put('vault.json', 'yours'); fs.rmSync(path.join(b.dir, 'old.json'));
  assert.equal(await b.s.save(), true);
  (await a.s.fetch())();
  assert.equal(a.get('themes.json'), 'mine'); assert.equal(a.get('vault.json'), 'yours'); assert.equal(fs.existsSync(path.join(a.dir, 'old.json')), false);
});
test('tidying up at start does not overwrite what another copy finished', async () => {
  const store = memory(); const a = copy(store); const b = copy(store);
  a.put('autopilot.json', 'running'); await a.s.save(); (await b.s.fetch())();
  b.put('autopilot.json', 'interrupted'); b.s.settle();
  a.put('autopilot.json', 'finished'); await a.s.save();
  b.put('users.json', 'new'); await b.s.save(); (await a.s.fetch())();
  assert.equal(a.get('autopilot.json'), 'finished'); assert.equal(a.get('users.json'), 'new');
});
