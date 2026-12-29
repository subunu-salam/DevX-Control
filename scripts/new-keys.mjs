#!/usr/bin/env node
// Makes a private .env from .env.example with new random keys. The example itself never holds a real key.
// Usage: node scripts/new-keys.mjs [--out file]     Refuses to overwrite, so existing keys are never lost.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--out');
const out = path.resolve(i > 0 ? process.argv[i + 1] : path.join(root, '.env'));
const rand = (n) => { let s = ''; while (s.length < n) s += crypto.randomBytes(n).toString('base64').replace(/[^A-Za-z0-9]/g, ''); return s.slice(0, n); };
const fresh = { SESSION_SECRET: () => rand(48), VAULT_KEY: () => rand(48), INIT_PASSWORD: () => `Harbor-${rand(12)}7`, CRON_SECRET: () => rand(32) };

const text = fs.readFileSync(path.join(root, '.env.example'), 'utf8')
  .replace(/^# DevX Harbor: demo[\s\S]*?\n\n/, '# DevX Harbor: private keys. Keep this file off GitHub.\n\n')
  .replace(/^([A-Z_]+)=.*$/gm, (line, key) => (fresh[key] ? `${key}=${fresh[key]()}` : line));
try { fs.writeFileSync(out, text, { mode: 0o600, flag: 'wx' }); } catch (e) {
  console.error(e.code === 'EEXIST' ? `${out} already exists. Nothing was changed.` : e.message); process.exit(1);
}
console.log(`New keys written to ${out}. The first password is in that file, on the INIT_PASSWORD line.`);
