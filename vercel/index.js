// Vercel entry point. Vercel has no Docker daemon and no permanent disk, so the panel runs in demo mode here:
// sample apps, simulated containers, and state that lives in /tmp until the instance is recycled.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
env.DEMO = '1';
env.DATA_DIR ||= '/tmp/devx-control';
env.APPS_DIR ||= '/tmp/devx-apps';
env.APPS_JSON ||= path.join(root, 'apps.demo.json');
env.AUTO_BACKUP ||= '0';

let boot;
const start = () => (boot ||= (async () => {
  // No fallback password: a public panel must never start with the one printed in the README.
  for (const k of ['INIT_PASSWORD', 'SESSION_SECRET']) if (!env[k]) throw new Error(`Set ${k} in the Vercel project settings, then redeploy.`);
  // Skip the first-run checklist: pulling images and installing Ollama need a real server.
  fs.mkdirSync(env.DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(env.DATA_DIR, 'setup.json'), JSON.stringify({ done: true, by: 'vercel', at: Date.now() }));
  const { app, monitor } = await import('../server.js');
  await monitor.tick();
  return { app, monitor };
})());

export default async function handler(req, res) {
  try {
    const { app, monitor } = await start();
    // Timers pause while an instance is idle, so refresh before answering if the last sample is old.
    if (Date.now() - monitor.lastTick > 20000) await monitor.tick();
    app.handle(req, res);
  } catch (e) {
    console.error('startup failed:', e.message);
    res.statusCode = 503; res.setHeader('Content-Type', 'text/plain'); res.end('DevX Control is not configured yet. Check the deployment logs.');
  }
}
