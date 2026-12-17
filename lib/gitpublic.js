// Reads public GitHub repos with plain git: no GitHub App, no API quota. Used when no App is connected (GITHUB_PUBLIC=owner).
import fs from 'node:fs';
import path from 'node:path';
import { run } from './docker.js';

export function makePublicGit({ dir, exec = run, base = 'https://github.com', token = process.env.GITHUB_TOKEN || '', ttl = 60000 }) {
  const seen = new Map(); const locks = new Map();
  const env = { GH_TOKEN_DC: token, GIT_TERMINAL_PROMPT: '0' };
  const cred = token ? ['-c', 'credential.helper=!f(){ echo username=x-access-token; echo password=$GH_TOKEN_DC; };f'] : [];
  const bad = (m, status = 502) => Object.assign(new Error(m), { status });
  const check = (repo) => { if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '') || repo.split('/').some((x) => /^\.+$/.test(x))) throw bad('Use the form owner/name.', 400); return repo; };
  const why = (r, repo) => (r.code === 'ENOENT' ? 'git is not available here.' : /not found|could not read Username|Authentication/i.test(r.err) ? `${repo} is private or does not exist. Connect the GitHub App in Connections to read private repos.` : `Could not read ${repo}: ${(r.err || '').trim().split('\n').pop()}`);
  async function ensure(repo) {
    check(repo); const d = path.join(dir, `${repo.replace('/', '__')}.git`);
    if (locks.has(repo)) return locks.get(repo);
    if (fs.existsSync(path.join(d, 'HEAD')) && Date.now() - (seen.get(repo) || 0) < ttl) return d;
    const p = (async () => {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(path.join(d, 'HEAD'))) {
        const f = await exec('git', [...cred, '-C', d, 'fetch', '-q', '--depth', '20', 'origin', '+HEAD:refs/devx/head'], { env, timeout: 120000 });
        if (f.ok) { seen.set(repo, Date.now()); return d; }
      }
      fs.rmSync(d, { recursive: true, force: true });
      const r = await exec('git', [...cred, 'clone', '-q', '--bare', '--depth', '20', '--single-branch', `${base}/${repo}.git`, d], { env, timeout: 180000 });
      if (!r.ok) { fs.rmSync(d, { recursive: true, force: true }); throw bad(why(r, repo), r.code === 'ENOENT' ? 503 : 404); }
      await exec('git', ['-C', d, 'update-ref', 'refs/devx/head', 'HEAD']);
      seen.set(repo, Date.now()); return d;
    })().finally(() => locks.delete(repo));
    locks.set(repo, p); return p;
  }
  const g = async (repo, args) => { const d = await ensure(repo); const r = await exec('git', ['-C', d, ...args], { timeout: 60000 }); if (!r.ok) throw bad((r.err || 'git failed').trim().split('\n')[0], /does not exist|exists on disk|invalid object/i.test(r.err) ? 404 : 502); return r.out; };
  return {
    async branches(repo) {
      const r = await exec('git', [...cred, 'ls-remote', '--heads', `${base}/${check(repo)}.git`], { env, timeout: 30000 });
      if (!r.ok) throw bad(why(r, repo), 404);
      return r.out.split('\n').map((l) => /refs\/heads\/(.+)$/.exec(l)?.[1]).filter(Boolean);
    },
    async tree(repo) {
      const out = await g(repo, ['ls-tree', '-r', '-l', '-z', 'refs/devx/head']);
      const files = out.split('\0').map((l) => /^\d+ blob \S+\s+(\d+)\t(.+)$/s.exec(l)).filter(Boolean).map((m) => ({ path: m[2], size: +m[1] }));
      return { truncated: false, files };
    },
    file: (repo, p) => g(repo, ['show', `refs/devx/head:${p}`]),
    async log(repo, n = 10) {
      const out = await g(repo, ['log', '-n', String(n), '--format=%h%x1f%s%x1f%an%x1f%cI', 'refs/devx/head']);
      return out.split('\n').filter(Boolean).map((l) => { const [hash, subject, author, when] = l.split('\x1f'); return { hash, subject, author, when }; });
    },
    async branch(repo) { const d = await ensure(repo); const r = await exec('git', ['-C', d, 'symbolic-ref', '--short', 'HEAD']); return r.out.trim() || 'main'; },
  };
}
