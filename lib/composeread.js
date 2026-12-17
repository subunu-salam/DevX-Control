// Reads the few things onboarding needs from a docker-compose file when Docker itself is not here to do it.
const unq = (s) => String(s ?? '').replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
const num = (s) => +(/(\d+)(?:\/\w+)?$/.exec(unq(s).replace(/\$\{[^}]*?:?-?(\d+)?\}/g, '$1'))?.[1] || 0);
export function readCompose(text) {
  const out = []; let inServices = false; let base = null; let cur = null; let key = null; let keyIn = 0;
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const ind = raw.length - raw.trimStart().length; const line = raw.trim();
    if (ind === 0) { inServices = /^services\s*:/.test(line); cur = null; continue; }
    if (!inServices) continue;
    if (base === null) base = ind;
    if (ind === base) { const m = /^(['"]?)([\w.-]+)\1\s*:/.exec(line); cur = m ? { name: m[2], image: null, build: false, ports: [], published: [], expose: [], healthcheck: '' } : null; if (cur) out.push(cur); key = null; keyIn = 0; continue; }
    if (!cur) continue;
    const m = /^([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (m && !line.startsWith('-') && (!keyIn || ind <= keyIn)) { keyIn = ind; key = m[1]; const v = m[2]; if (key === 'image') cur.image = unq(v); if (key === 'build') cur.build = true; const inl = /^\[(.*)\]$/.exec(v); if (inl && (key === 'ports' || key === 'expose')) inl[1].split(',').forEach((x) => { const n = num(x); if (n) cur[key].push(n); }); continue; }
    if (key === 'ports') { const l = line.replace(/^-\s*/, ''); const t = /^target\s*:\s*(.*)$/.exec(l); const p = /^published\s*:\s*(.*)$/.exec(l); if (t) cur.ports.push(num(t[1])); else if (p) cur.published.push(num(p[1])); else if (line.startsWith('-')) { const n = num(l); if (n) cur.ports.push(n); const pub = /(\d+):\d+(?:\/\w+)?$/.exec(unq(l).replace(/\$\{[^}]*?:?-?(\d+)?\}/g, '$1')); if (pub) cur.published.push(+pub[1]); } }
    if (key === 'expose' && line.startsWith('-')) { const n = num(line.slice(1)); if (n) cur.expose.push(n); }
    if (key === 'healthcheck') cur.healthcheck += ` ${line}`;
  }
  return out;
}
