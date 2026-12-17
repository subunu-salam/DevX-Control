// Answers from live data when no AI model can be used. Says so, and never guesses.
const STATE = { healthy: 'running', degraded: 'partly working', down: 'down', stopped: 'stopped', crashing: 'restarting repeatedly', unknown: 'being checked' };
export function basicAnswer({ question, apps, events, reason }) {
  const q = String(question || '').toLowerCase();
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const named = apps.filter((a) => { const n = a.name.toLowerCase().replace(/\(sample\)/, '').trim(); return q.includes(n) || n.split(/\s+/).some((w) => w.length > 3 && words.includes(w)); });
  const line = (a) => `${a.name}: ${STATE[a.status] || a.status}${a.ms ? `, ${a.ms} ms` : ''}${a.urls?.[0] ? ` (${a.urls[0]})` : ''}`;
  let body;
  if (named.length) body = named.slice(0, 6).map(line).join('\n');
  else if (/\b(event|happen|activity|recent|today|log)/.test(q) && events.length) body = `Latest activity:\n${events.slice(-6).reverse().map((e) => `${e.msg}`).join('\n')}`;
  else {
    const bad = apps.filter((a) => ['down', 'degraded', 'crashing'].includes(a.status)); const ok = apps.filter((a) => a.status === 'healthy').length;
    body = `${ok} of ${apps.length} apps are running.${bad.length ? `\nNeeds attention:\n${bad.map(line).join('\n')}` : ' Nothing needs attention.'}`;
  }
  return `${body}\n\nThis is a basic answer from live data. ${reason}`;
}
