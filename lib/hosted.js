// Apps that run somewhere else (Vercel, Render ...) and are only watched from here: real uptime, certificate, commits and source.
// Anything that needs the app's own server is refused, so nothing simulated is ever shown for a real app.
const OK = [/^\/apps\/[^/]+$/, /^\/apps\/[^/]+\/(history|deployments|credentials(\/[^/]+)?|git\/check|settings|pages|view-token|look(\/(sample|apply))?|theme(\/(preview|apply))?|design\/(code|apply)|upgrades(\/.+)?|releases(\/.+)?)$/];

export const hostName = (a) => { const h = a.urls?.[0]?.host || ''; return /vercel\.app$/.test(h) ? 'Vercel' : /onrender\.com$/.test(h) ? 'Render' : 'its own host'; };
export const hostedAllows = (p) => OK.some((r) => r.test(p));
export const hostedReason = (a) => `${a.name} runs on ${hostName(a)}. DevX Control watches it, but this feature needs the app to run on a server with DevX Control.`;

/** Validates one app to watch. Throws a plain message. */
export function cleanHosted(b, taken = () => false) {
  const name = String(b?.name || '').trim().slice(0, 60); if (!name) throw new Error('Give the app a name.');
  let u; try { u = new URL(String(b?.url || '').trim()); } catch { throw new Error('Paste the full address, starting with https://'); }
  if (u.protocol !== 'https:') throw new Error('The address must start with https://');
  if (u.port || u.username || /^(localhost|.*\.(local|internal|localhost))$/i.test(u.hostname) || /^[\d.]+$|:/.test(u.hostname) || !u.hostname.includes('.')) throw new Error('Use the public web address of the app.');
  const repo = String(b?.repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '');
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('The repo must look like owner/name.');
  const base = (String(b?.id || '') || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'app';
  let id = /^[a-z0-9]/.test(base) && base.length > 1 ? base : `app-${base}`; const stem = id; for (let n = 2; taken(id); n++) id = `${stem.slice(0, 25)}-${n}`;
  const a = { id, name, tagline: String(b?.tagline || `Live on ${u.hostname}`).slice(0, 120), stack: String(b?.stack || 'Hosted').slice(0, 60), group: 'Live projects', hosted: true, dir: id, containers: [], urls: [{ label: 'Live site', url: u.origin, path: u.pathname === '/' ? '' : u.pathname }] };
  if (repo) a.repo = repo;
  return a;
}
