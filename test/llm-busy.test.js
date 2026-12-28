// When the AI is overloaded or silent, Harbormaster answers quickly anyway: a lighter model on the same key, or its own rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLlm } from '../lib/llm.js';

const GEM = 'https://generativelanguage.googleapis.com/v1beta/openai';
const integrations = (model = 'gemini-2.5-flash') => ({ llm: () => ({ baseUrl: GEM, model, apiKey: 'k' }), llmFallback: () => null });
const ok = (text) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });

test('a busy Gemini model (503 high demand) hands over to a lighter model on the same key, within the time limit', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    if (String(url).endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'models/gemini-2.5-flash' }, { id: 'models/gemini-2.5-flash-lite' }, { id: 'models/gemini-2.5-flash-image' }, { id: 'models/text-embedding-004' }] }));
    const model = JSON.parse(o.body).model; seen.push(model);
    if (model === 'gemini-2.5-flash') return new Response(JSON.stringify([{ error: { code: 503, message: 'This model is currently experiencing high demand.' } }]), { status: 503 });
    return ok('{"say":"Done."}');
  });
  const llm = makeLlm({ integrations: integrations() });
  const t0 = Date.now();
  const out = await llm.json([{ role: 'user', content: 'hi' }], { timeout: 9000, deadline: Date.now() + 14000 });
  assert.equal(out.say, 'Done.');
  assert.deepEqual(seen, ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
  assert.ok(Date.now() - t0 < 2000, 'no waiting between tries');
});

test('an AI that never answers gives up at the deadline instead of hanging', async (t) => {
  t.mock.method(globalThis, 'fetch', (url, o) => new Promise((res, rej) => {
    if (String(url).endsWith('/models')) return res(new Response(JSON.stringify({ data: [] })));
    o.signal.addEventListener('abort', () => rej(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })));
  }));
  const llm = makeLlm({ integrations: integrations() });
  const t0 = Date.now(); const keep = setInterval(() => {}, 100); // abort timers alone do not hold a test open
  t.after(() => clearInterval(keep));
  await assert.rejects(llm.json([{ role: 'user', content: 'hi' }], { timeout: 1500, deadline: Date.now() + 2500 }));
  assert.ok(Date.now() - t0 < 4000, `gave up after ${Date.now() - t0} ms`);
});
