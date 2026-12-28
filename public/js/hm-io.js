// Harbormaster's ears and voice, shared by the full screen and the chat beside the headline.
//
// makeRecorder: record a message you can pause, resume, stop (the words land in the box for you to check and send)
// or discard. Chrome, Edge and Safari turn speech into words on the device. Brave and Firefox do not, so there the
// audio is recorded, turned into a small WAV file and sent to Harbor, which asks the connected Gemini or Groq key.
//
// makeSpeaker: reads a reply aloud one sentence at a time, with pause, resume and stop.
import { api } from './api.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const EARS = 'hb-ears'; // "server" once the browser's own recognition has failed here
const serverEars = () => { try { return !!navigator.brave || localStorage.getItem(EARS) === 'server'; } catch { return !!navigator.brave; } };
const join = (a, b) => `${a || ''} ${b || ''}`.replace(/\s+/g, ' ').trim();
const MAX_SECONDS = 60;

export const recordingSupported = () => !!SR || canRecord;

export function makeRecorder({ lang = 'en-IN', onText = () => {}, onState = () => {}, onLevel = () => {}, onError = () => {} } = {}) {
  let state = 'idle', mode = 'native', autoEnd = false, base = '', partial = '', rec = null, err = '', resolve = null;
  let secs = 0, tick = null, stream = null, mr = null, chunks = [], ac = null, meter = null;
  const set = (s) => { state = s; onState(s, secs); };
  let lastT = 0;
  // real elapsed time, so the clock stays right even when the page is busy drawing the harbour
  const startClock = () => { clearInterval(tick); lastT = performance.now(); tick = setInterval(() => { const now = performance.now(); if (state === 'recording') secs += (now - lastT) / 1000; lastT = now; if (state !== 'recording') return; onState(state, secs); if (secs >= MAX_SECONDS) api_.stop(); }, 250); };

  function finish(text) {
    clearInterval(tick); clearInterval(meter); meter = null;
    try { rec?.abort(); } catch { /* idle */ } rec = null;
    stream?.getTracks().forEach((t) => t.stop()); stream = null; mr = null;
    try { ac?.close(); } catch { /* closed */ } ac = null;
    set('idle'); const r = resolve; resolve = null; r?.(String(text || '').trim());
  }

  /* ---- on the device (Chrome, Edge, Safari) ---- */
  function nativeSession() {
    err = ''; partial = '';
    rec = new SR(); rec.lang = lang; rec.interimResults = true; rec.continuous = !autoEnd; rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let fin = '', mid = '';
      for (let i = 0; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) fin += r[0].transcript; else mid += r[0].transcript; }
      partial = fin; onText(join(base, fin + mid)); onLevel(0.9);
    };
    rec.onerror = (e) => { err = e.error; };
    rec.onend = () => {
      base = join(base, partial); partial = ''; rec = null;
      if (['network', 'service-not-allowed', 'language-not-supported'].includes(err)) {
        // this browser cannot turn speech into words itself (Brave does this): record audio instead, from now on
        try { localStorage.setItem(EARS, 'server'); } catch { /* private mode */ }
        mode = 'server'; if (state === 'recording') { serverStart(); return; }
      }
      if (err === 'not-allowed') { onError('Allow the microphone for this site to record a message.'); finish(''); return; }
      if (err === 'audio-capture') { onError('No microphone was found on this device.'); finish(''); return; }
      if (state === 'recording') { if (autoEnd) finish(base); else { try { nativeSession(); } catch { finish(base); } } return; }
      if (state === 'stopping') finish(base);
      if (state === 'cancel') finish('');
      // paused: keep the words so far and wait for Resume
    };
    rec.start();
  }

  /* ---- recorded and heard by Harbor (Brave, Firefox) ---- */
  async function serverStart() {
    if (!canRecord) { onError('This browser cannot record audio. Type your message instead.'); finish(''); return; }
    try { const e = await api('/voice/ears'); if (!e.server) { onError('Recording in this browser needs the free Gemini key in Connections. Typing works now, and Chrome or Edge can record without a key.'); finish(''); return; } } catch { /* try anyway */ }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { onError('Allow the microphone for this site to record a message.'); finish(''); return; }
    if (state === 'cancel') { finish(''); return; }
    chunks = []; mr = new MediaRecorder(stream);
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      if (state === 'cancel') { finish(''); return; }
      set('hearing'); onText(join(base, 'Turning your voice into words'));
      try {
        const audio = await toWav(new Blob(chunks, { type: mr?.mimeType || 'audio/webm' }));
        const r = await api('/voice/hear', { method: 'POST', body: { audio, mime: 'audio/wav' } });
        const t = join(base, r.text); onText(t); finish(t);
      } catch (e) { onText(base); onError(e.message || 'Harbor could not hear that. Try again or type it.'); finish(base); }
    };
    mr.start(250);
    // a level meter for the wave, and in hands-free mode the end of speech: 1.5 s of quiet after you have spoken
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)(); const an = ac.createAnalyser(); an.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(an); const buf = new Float32Array(an.fftSize); let spoke = false, quietSince = 0;
      meter = setInterval(() => {
        if (state !== 'recording') return;
        an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; const rms = Math.sqrt(s / buf.length);
        onLevel(Math.min(1, rms * 9));
        if (!autoEnd) return;
        const now = performance.now();
        if (rms > 0.03) { spoke = true; quietSince = now; } else if (spoke && now - quietSince > 1500) api_.stop(); else if (!spoke && secs > 8) api_.cancel();
      }, 100);
    } catch { /* the meter is a nicety */ }
  }

  const api_ = {
    get state() { return state; },
    get seconds() { return secs; },
    /** Resolves with the words when recording ends ('' if discarded). */
    start({ hands = false } = {}) {
      if (state !== 'idle') return Promise.resolve('');
      autoEnd = hands; base = ''; partial = ''; secs = 0; mode = SR && !serverEars() ? 'native' : 'server';
      const p = new Promise((r) => { resolve = r; });
      set('recording'); startClock(); onText('');
      if (mode === 'native') { try { nativeSession(); } catch { mode = 'server'; serverStart(); } } else serverStart();
      return p;
    },
    pause() {
      if (state !== 'recording') return; set('paused');
      if (mode === 'native') { try { rec?.stop(); } catch { /* ended */ } } else if (mr?.state === 'recording') mr.pause();
    },
    resume() {
      if (state !== 'paused') return; set('recording');
      if (mode === 'native') { if (!rec) { try { nativeSession(); } catch { finish(base); } } } else if (mr?.state === 'paused') mr.resume();
    },
    stop() {
      if (state === 'recording' || state === 'paused') {
        const was = state; set('stopping');
        if (mode === 'native') { if (rec && was === 'recording') { try { rec.stop(); } catch { finish(base); } } else finish(base); }
        else if (mr && mr.state !== 'inactive') mr.stop(); else finish(base);
      }
    },
    cancel() {
      if (state === 'idle') return; set('cancel');
      if (mode === 'native') { try { rec?.abort(); } catch { /* idle */ } finish(''); }
      else if (mr && mr.state !== 'inactive') mr.stop(); else finish('');
    },
  };
  return api_;
}

/** A recorded clip as base64 WAV: 16 kHz, mono, 16-bit, which every speech service accepts. */
async function toWav(blob) {
  const C = window.AudioContext || window.webkitAudioContext; const ctx = new C();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer()); ctx.close();
  const rate = 16000; const n = Math.max(1, Math.ceil(decoded.duration * rate));
  const off = new OfflineAudioContext(1, n, rate); const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const dv = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  const bytes = new Uint8Array(dv.buffer); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** A calm, clear English voice: Indian English first, then British, then any English; natural voices preferred. */
export function pickVoice() {
  const vs = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  const score = (v) => (/en-IN/i.test(v.lang) ? 40 : /en-GB/i.test(v.lang) ? 30 : /^en/i.test(v.lang) ? 20 : 0) + (/natural|online|neural|premium|enhanced/i.test(v.name) ? 15 : 0) + (/google/i.test(v.name) ? 8 : 0);
  return vs.filter((v) => /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] || null;
}

/** Speaks text sentence by sentence. Pausing stops mid-reply; Resume starts again from that sentence. */
export function makeSpeaker({ onState = () => {}, onSentence = () => {} } = {}) {
  const ok = 'speechSynthesis' in window;
  let parts = [], i = 0, state = 'idle', cur = null;
  const set = (s) => { state = s; onState(s); };
  function next() {
    if (state !== 'speaking') return;
    if (i >= parts.length) { set('idle'); return; }
    const u = new SpeechSynthesisUtterance(parts[i].replace(/\bms\b/g, 'milliseconds')); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
    u.rate = 1; u.pitch = 0.95; cur = u; onSentence(i, parts[i]);
    u.onend = u.onerror = () => { if (u !== cur || state !== 'speaking') return; i++; setTimeout(next, 140); };
    speechSynthesis.speak(u);
  }
  const hush = () => { cur = null; if (ok) speechSynthesis.cancel(); };
  return {
    get state() { return state; },
    say(text) { hush(); if (!ok) return; parts = (String(text).match(/[^.!?]+[.!?]*\s*/g) || [String(text)]).map((p) => p.trim()).filter(Boolean); i = 0; set('speaking'); next(); },
    pause() { if (state !== 'speaking') return; set('paused'); hush(); },
    resume() { if (state !== 'paused') return; set('speaking'); next(); },
    stop() { hush(); parts = []; if (state !== 'idle') set('idle'); },
  };
}
