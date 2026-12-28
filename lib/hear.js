// Turns a recorded voice message into text, for browsers without built-in speech recognition (Brave, Firefox).
// Uses whichever AI is connected: a Gemini key (audio understanding) or a Groq key (Whisper).
const GEMINI = /generativelanguage\.googleapis\.com/i;
const GROQ = /api\.groq\.com/i;
const PROMPT = 'Transcribe this voice message word for word. The speaker uses Indian English and may mention names of people, companies and software projects. Reply with only the words that were said, with normal punctuation. If nothing is said, reply with an empty line.';

export function canHear(cfgs) { return cfgs.some((c) => c && (GEMINI.test(c.baseUrl) || GROQ.test(c.baseUrl)) && c.apiKey); }

export async function transcribe(cfgs, { audio, mime = 'audio/wav' }) {
  const usable = cfgs.filter((c) => c && c.apiKey && (GEMINI.test(c.baseUrl) || GROQ.test(c.baseUrl)));
  if (!usable.length) throw Object.assign(new Error('Recording in this browser needs a free Gemini or Groq key in Connections. Chrome and Edge can record without one.'), { status: 409, code: 'no-hearing' });
  let last;
  for (const c of usable) {
    try { return GEMINI.test(c.baseUrl) ? await gemini(c, audio, mime) : await groq(c, audio, mime); } catch (e) { last = e; }
  }
  throw last;
}

async function gemini(c, audio, mime) {
  const model = String(c.model || 'gemini-2.5-flash').replace(/^models\//, '');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(45000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': c.apiKey },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data: audio } }] }], generationConfig: { temperature: 0, maxOutputTokens: 600 } }),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Gemini could not hear the message (${res.status}). ${(() => { try { return JSON.parse(txt).error.message; } catch { return ''; } })().slice(0, 140)}`);
  const d = JSON.parse(txt);
  return (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(' ').trim();
}

async function groq(c, audio, mime) {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(audio, 'base64')], { type: mime }), 'message.wav');
  form.append('model', 'whisper-large-v3-turbo');
  form.append('language', 'en');
  const res = await fetch(`${c.baseUrl.replace(/\/+$/, '')}/audio/transcriptions`, { method: 'POST', signal: AbortSignal.timeout(45000), headers: { authorization: `Bearer ${c.apiKey}` }, body: form });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Groq could not hear the message (${res.status}).`);
  return String(JSON.parse(txt).text || '').trim();
}
