import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.join(import.meta.dirname, '..');
const parse = (s) => Object.fromEntries([...s.matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2]]));
const make = (out) => spawnSync(process.execPath, [path.join(root, 'scripts/new-keys.mjs'), '--out', out], { encoding: 'utf8' });

test('new keys are random, differ from the demo file, and never overwrite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keys-')); const a = path.join(dir, 'a'); const b = path.join(dir, 'b');
  assert.equal(make(a).status, 0); assert.equal(make(b).status, 0);
  const demo = parse(fs.readFileSync(path.join(root, '.env.example'), 'utf8')); const x = parse(fs.readFileSync(a, 'utf8')); const y = parse(fs.readFileSync(b, 'utf8'));
  for (const k of ['SESSION_SECRET', 'VAULT_KEY', 'INIT_PASSWORD']) { assert.match(demo[k], /^replace-me/); assert.ok(x[k].length >= 18); assert.notEqual(x[k], demo[k]); assert.notEqual(x[k], y[k]); }
  assert.equal(x.INIT_USERS, demo.INIT_USERS);
  const before = fs.readFileSync(a, 'utf8'); assert.equal(make(a).status, 1); assert.equal(fs.readFileSync(a, 'utf8'), before);
  fs.rmSync(dir, { recursive: true, force: true });
});
