// Keeps the panel's data folder in one private Vercel Blob file.
// Vercel can run several copies of the app and wipes their disks whenever it likes, so saved changes have to live outside them.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const SKIP = /(^|\/)(themecache\/|.*\.tmp$)/;
const QUIET = new Set(['state.json']); // activity and charts: saved along with a change, but not a reason to save
const MAX_FILE = 1024 * 1024;
const sha = (b) => crypto.createHash('sha1').update(b).digest('hex');

/** `store` has read(etag) -> null | 'same' | { body, etag } and write(body, etag) -> etag, which throws { conflict: true } if someone else saved first. */
export function makeState({ dir, store }) {
  let base = {}; let etag = null; let version = 0;

  const collect = () => {
    const out = {};
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name); const rel = path.relative(dir, full).split(path.sep).join('/');
        if (e.isDirectory()) { if (!SKIP.test(`${rel}/`)) walk(full); continue; }
        if (!e.isFile() || SKIP.test(rel) || fs.statSync(full).size > MAX_FILE) continue;
        out[rel] = fs.readFileSync(full);
      }
    };
    walk(dir);
    return out;
  };
  const unpack = (body) => {
    const j = JSON.parse(zlib.gunzipSync(body));
    return { v: j.v, files: Object.fromEntries(Object.entries(j.files).map(([k, b]) => [k, Buffer.from(b, 'base64')])) };
  };
  const pack = (v, files) => zlib.gzipSync(JSON.stringify({ v, files: Object.fromEntries(Object.entries(files).map(([k, b]) => [k, b.toString('base64')])) }));
  const hashes = (files) => Object.fromEntries(Object.entries(files).map(([k, b]) => [k, sha(b)]));
  const inside = (rel) => { const f = path.resolve(dir, rel); if (!f.startsWith(path.resolve(dir) + path.sep)) throw new Error('bad path in saved state'); return f; };
  const toDisk = (files) => {
    for (const k of Object.keys(collect())) if (!files[k]) fs.rmSync(inside(k), { force: true });
    for (const [k, b] of Object.entries(files)) { const f = inside(k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b, { mode: 0o600 }); }
  };
  const changed = (now) => [...new Set([...Object.keys(now), ...Object.keys(base)])].filter((k) => !QUIET.has(k) && now[k] !== base[k]);

  return {
    get version() { return version; },
    /** Fetch what was saved. Returns a function that puts it on disk, or null when there is nothing newer. */
    async fetch() {
      const r = await store.read(etag);
      if (!r || r === 'same') return null;
      const remote = unpack(r.body);
      return () => { toDisk(remote.files); base = hashes(remote.files); etag = r.etag; version = remote.v; };
    },
    /** Starting the app rewrites some files (it tidies up old runs). That is not a change a person made, so it must not win over another copy's data. */
    settle() { const now = hashes(collect()); for (const k of Object.keys(base)) if (now[k]) base[k] = now[k]; },
    /** Save if something changed. Returns true when changes made by another copy were merged in, so the app must be reloaded. */
    async save() {
      let merged = false;
      for (let i = 0; i < 4; i++) {
        const files = collect(); const now = hashes(files); const mine = changed(now);
        if (!mine.length) return merged;
        try {
          const v = Math.max(version + 1, Date.now());
          etag = await store.write(pack(v, files), etag); version = v; base = now;
          return merged;
        } catch (e) {
          if (!e.conflict) throw e;
          const r = await store.read(null); if (!r || r === 'same') { etag = null; continue; }
          const remote = unpack(r.body); const next = { ...remote.files };
          for (const k of mine) { if (files[k]) next[k] = files[k]; else delete next[k]; } // my changes win only for the files I touched
          toDisk(next); base = hashes(remote.files); etag = r.etag; version = remote.v; merged = true;
        }
      }
      throw new Error('Could not save: too many changes at the same time.');
    },
  };
}

export async function blobStore(key) {
  const { get, put } = await import('@vercel/blob');
  return {
    async read(etag) {
      const r = await get(key, { access: 'private', useCache: false, ...(etag ? { ifNoneMatch: etag } : {}) });
      if (!r) return null;
      if (r.statusCode === 304) return 'same';
      return { body: Buffer.from(await new Response(r.stream).arrayBuffer()), etag: r.blob.etag };
    },
    async write(body, etag) {
      try {
        const r = await put(key, body, { access: 'private', addRandomSuffix: false, contentType: 'application/gzip', cacheControlMaxAge: 60, ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }) });
        return r.etag;
      } catch (e) {
        if (/precondition|already exists/i.test(`${e.name} ${e.message}`)) e.conflict = true;
        throw e;
      }
    },
  };
}
