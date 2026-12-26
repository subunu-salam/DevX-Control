// Harbormaster, the voice of DevX Harbor, presented like a film over the harbour: its words appear as subtitles while
// it speaks, a voice line runs across the water (sodium orange when it talks, harbour blue while it listens), and the
// briefing rises as plates hanging in the air. It greets whoever signs in by name, listens, answers aloud, and remembers.
// Speech runs in the browser (Chrome, Edge, Safari). Only the words heard are sent to Harbor; no audio leaves the device.
import { hmMark } from './hm-mark.js';
import { h, clear, toast } from './ui.js';
import { api } from './api.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const canSpeak = 'speechSynthesis' in window;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pref = (k, d) => { try { const v = localStorage.getItem(`vx-${k}`); return v == null ? d : v === '1'; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`vx-${k}`, v ? '1' : '0'); } catch { /* private mode */ } };

/** A calm, clear English voice: Indian English first, then British, then any English; natural voices preferred. */
function pickVoice() {
  const vs = canSpeak ? speechSynthesis.getVoices() : [];
  const score = (v) => (/en-IN/i.test(v.lang) ? 40 : /en-GB/i.test(v.lang) ? 30 : /^en/i.test(v.lang) ? 20 : 0) + (/natural|online|neural|premium|enhanced/i.test(v.name) ? 15 : 0) + (/google/i.test(v.name) ? 8 : 0);
  return vs.filter((v) => /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] || null;
}

/** "today", "tomorrow", "Fri 26 Dec": how a due date reads on a plate. */
function when(d) {
  const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(t);
  const today = day(Date.now()); const tomorrow = day(Date.now() + 864e5);
  if (d === today) return 'Today'; if (d === tomorrow) return 'Tomorrow';
  const dt = new Date(`${d}T12:00:00Z`); return Number.isNaN(+dt) ? d : new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(dt);
}
const svg = (html, cls) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); s.innerHTML = html; return s; };
const MIC = () => svg('<rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>');
/** The mark: a lighthouse lamp with its beam, which sweeps while Harbormaster speaks. */

/* ---- the voice line across the water ---- */
function makeWave(canvas) {
  const ctx = canvas.getContext('2d'); let w = 0, hgt = 0, dpr = 1, raf = 0, t = 0, energy = 0.15, target = 0.15, mode = 'idle', last = performance.now();
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); w = canvas.clientWidth; hgt = canvas.clientHeight; canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); };
  const COLORS = { idle: ['156,201,232', 0.35], listen: ['156,201,232', 0.9], speak: ['255,155,84', 0.95], think: ['255,155,84', 0.5] };
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    energy += (target - energy) * Math.min(1, dt * 6); target += ((mode === 'idle' ? 0.12 : mode === 'think' ? 0.25 : 0.3) - target) * Math.min(1, dt * 1.6);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hgt);
    const [rgb, alpha] = COLORS[mode]; const mid = hgt * 0.55;
    for (let layer = 0; layer < 4; layer++) {
      const k = layer / 3; ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const u = x / w; const env = Math.sin(Math.PI * u) ** 1.6; // quiet at the edges, strongest in the middle
        const y = mid + env * energy * hgt * 0.42 * (Math.sin(u * (9 + layer * 3) + t * (2.2 + layer * 0.7)) * 0.6 + Math.sin(u * (23 + layer * 5) - t * (3.1 + layer)) * 0.4) * (1 - k * 0.45);
        if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = `rgba(${rgb},${alpha * (layer ? 0.32 - k * 0.12 : 1)})`; ctx.lineWidth = layer ? 1.2 : 2.2; ctx.stroke();
    }
    raf = requestAnimationFrame(frame);
  }
  const start = () => { if (raf) return; size(); last = performance.now(); raf = requestAnimationFrame(frame); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const flat = () => { size(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hgt); ctx.beginPath(); ctx.moveTo(0, hgt * 0.55); ctx.lineTo(w, hgt * 0.55); ctx.strokeStyle = `rgba(${COLORS[mode][0]},.6)`; ctx.lineWidth = 2; ctx.stroke(); };
  addEventListener('resize', () => { if (raf) size(); else if (canvas.isConnected && canvas.clientWidth) flat(); });
  return { start: () => (still() ? flat() : start()), stop, mode: (m) => { mode = m; if (still() && canvas.clientWidth) flat(); }, kick: (v = 0.9) => { target = Math.max(target, v); } };
}

export function mountVoice({ greet = false } = {}) {
  let spoke = false, open = false, listening = false, busy = false, talkMode = false, voiceOn = pref('voice', true), hello = null, rec = null, logOpen = false;
  const queue = []; let reveal = null;

  /* ---- launcher ---- */
  const fab = h('button', { class: 'vx-fab', type: 'button', 'aria-label': 'Open Harbormaster', 'aria-expanded': 'false' }, h('span', { class: 'vx-fab-ring' }, hmMark()), h('span', { class: 'vx-fab-tag' }, 'Harbormaster'));

  /* ---- the cinematic layer ---- */
  const status = h('span', { class: 'vx-status' }, 'Ready');
  const meeting = h('button', { class: 'vx-meeting', type: 'button', hidden: '', title: 'End meeting mode', onclick: async () => { try { await api('/memory/meeting/end', { method: 'POST' }); paintMeeting(null); show('Meeting mode is off.', { speak: true }); } catch (e) { toast(e.message, 'bad'); } } });
  const voiceBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': String(voiceOn), onclick: () => { voiceOn = !voiceOn; setPref('voice', voiceOn); voiceBtn.setAttribute('aria-pressed', String(voiceOn)); voiceBtn.textContent = voiceOn ? 'Voice on' : 'Voice off'; if (!voiceOn) stopSpeaking(); } }, voiceOn ? 'Voice on' : 'Voice off');
  const logBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': 'false', onclick: () => setLog(!logOpen) }, 'Log');
  const closeBtn = h('button', { class: 'vx-tool', type: 'button', onclick: () => toggle(false) }, 'Close');
  // the greeting when you open Harbor can be skipped once, or switched off for good
  let greetOn = pref('greet', true);
  const greetBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': String(greetOn), title: 'Greet me when I open Harbor', onclick: () => { greetOn = !greetOn; setPref('greet', greetOn); greetBtn.setAttribute('aria-pressed', String(greetOn)); greetBtn.textContent = greetOn ? 'Greeting on' : 'Greeting off'; } }, greetOn ? 'Greeting on' : 'Greeting off');
  const skipBtn = h('button', { class: 'vx-skip', type: 'button', hidden: '', onclick: () => { skipBtn.hidden = true; toggle(false); } }, 'Skip', h('kbd', {}, 'Esc'));
  const tapHint = h('button', { class: 'vx-tap', type: 'button', hidden: '' }, 'Tap to hear Harbormaster');
  const canvas = h('canvas', { class: 'vx-wave', 'aria-hidden': 'true' }); const wave = makeWave(canvas);
  const heard = h('p', { class: 'vx-heard' });
  const speaker = h('p', { class: 'vx-speaker' }, 'Harbormaster');
  const caption = h('p', { class: 'vx-caption', 'aria-live': 'polite' });
  const plates = h('div', { class: 'vx-plates' });
  const saved = h('div', { class: 'vx-savedrow', 'aria-live': 'polite' });
  const input = h('input', { class: 'vx-input', type: 'text', placeholder: SR ? 'Or type here' : 'Type to Harbormaster', 'aria-label': 'Message to Harbormaster', maxlength: '1000', autocomplete: 'off' });
  const mic = h('button', { class: 'vx-mic', type: 'button', 'aria-label': 'Speak to Harbormaster', hidden: SR ? null : '' }, MIC());
  const form = h('form', { class: 'vx-compose' }, mic, input, h('button', { class: 'vx-send', type: 'submit' }, 'Send'));
  const hint = h('p', { class: 'vx-hint' }, SR ? 'Press the microphone and talk, or press Ctrl+J from anywhere.' : 'Voice input needs Chrome, Edge or Safari. Typing works everywhere.');
  const aiNote = h('p', { class: 'vx-note', hidden: '' }, 'Basic mode: Harbormaster understands set phrases. Add a free Gemini key in Connections for open conversation.');
  const log = h('ol', { class: 'vx-log' });
  const drawer = h('aside', { class: 'vx-drawer', 'aria-label': 'Conversation log', hidden: '' }, h('div', { class: 'vx-drawer-h' }, h('b', {}, 'Log'), h('a', { href: '#/memory', onclick: () => toggle(false) }, 'Open memory')), log);
  const layer = h('section', { class: 'vx-layer', role: 'dialog', 'aria-label': 'Harbormaster', hidden: '' },
    h('div', { class: 'vx-shade', 'aria-hidden': 'true' }),
    // the lighthouse: its beam sweeps the room, faster while Harbormaster speaks
    h('header', { class: 'vx-top' }, h('div', { class: 'vx-id' }, h('span', { class: 'vx-mark' }, hmMark()), h('div', {}, h('strong', {}, 'Harbormaster'), status)), meeting, h('div', { class: 'vx-tools' }, skipBtn, greetBtn, voiceBtn, logBtn, closeBtn)),
    plates, drawer,
    h('div', { class: 'vx-bottom' }, h('div', { class: 'vx-light', 'aria-hidden': 'true' }, h('i', { class: 'vx-cone' }), h('span', { class: 'vx-tower' }, hmMark())), heard, speaker, tapHint, caption, saved, canvas, aiNote, form, hint));
  document.body.append(fab, layer);

  const setStatus = (t, s) => { status.textContent = t; layer.dataset.s = s || ''; fab.dataset.s = s || ''; wave.mode(s === 'listen' ? 'listen' : s === 'speak' ? 'speak' : s === 'think' ? 'think' : 'idle'); };
  function setLog(v) { logOpen = v; drawer.hidden = !v; logBtn.setAttribute('aria-pressed', String(v)); }
  const logLine = (who, text) => { log.append(h('li', { class: who }, h('small', {}, who === 'me' ? 'You' : 'Harbormaster'), h('p', {}, text))); log.scrollTop = log.scrollHeight; };
  function paintMeeting(m) {
    meeting.hidden = !m; if (!m) return;
    clear(meeting).append(h('i'), h('span', {}, `Meeting${m.project ? `: ${m.project}` : ''}${m.present?.length ? `, with ${m.present.join(', ')}` : ''}`), h('b', {}, 'End'));
  }

  /* ---- subtitles: words appear as they are spoken ---- */
  function setCaption(text) {
    clearInterval(reveal); clear(caption);
    const spans = String(text).split(/(\s+)/).filter(Boolean).map((w) => (/^\s+$/.test(w) ? document.createTextNode(' ') : h('span', { class: 'vx-w' }, w)));
    caption.append(...spans);
    const ws = spans.filter((n) => n.nodeType === 1);
    if (still()) { ws.forEach((n) => n.classList.add('on')); return { ws, mark: () => {} }; }
    let i = 0; const mark = (n) => { while (i <= n && i < ws.length) ws[i++].classList.add('on'); };
    return { ws, mark };
  }
  // Like film subtitles, one sentence is on screen at a time; the full text stays in the log.
  const sentences = (text) => (String(text).match(/[^.!?]+[.!?]*\s*/g) || [String(text)]).map((p) => p.trim()).filter(Boolean);
  let cycle = null;
  function show(text, { speak = false } = {}) {
    clearTimeout(cycle); clearInterval(reveal); stopSpeaking();
    const parts = sentences(text);
    if (speak && voiceOn && canSpeak && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      // browsers only let a page speak after you have touched it, so the words show now and the voice waits for a tap
      tapHint.hidden = false;
      const go = () => { tapHint.hidden = true; removeEventListener('pointerdown', go, true); removeEventListener('keydown', go, true); if (open) show(text, { speak: true }); };
      addEventListener('pointerdown', go, true); addEventListener('keydown', go, true);
      speak = false;
    }
    if (speak && voiceOn && canSpeak) { queue.push(...parts); speakNext(); return; }
    setStatus('Ready');
    // not spoken aloud: each sentence arrives at reading pace, and the last one stays
    let i = 0;
    const next = () => {
      const cap = setCaption(parts[i]); const n = cap.ws.length; let k = 0;
      if (!still()) reveal = setInterval(() => { cap.mark(k++); wave.kick(0.5); if (k >= n) clearInterval(reveal); }, 70);
      if (++i < parts.length) cycle = setTimeout(next, Math.max(1800, n * 280)); else if (talkMode && open) cycle = setTimeout(() => listen(), 600);
    };
    next();
  }

  /* ---- speaking ---- */
  function stopSpeaking() { queue.length = 0; if (canSpeak) speechSynthesis.cancel(); }
  function speakNext() {
    const part = queue.shift();
    if (!part) { skipBtn.hidden = true; if (talkMode && open) setTimeout(() => listen(), 300); else setStatus('Ready'); return; }
    setStatus('Speaking', 'speak');
    const cap = setCaption(part); const n = cap.ws.length;
    const u = new SpeechSynthesisUtterance(part.replace(/\bms\b/g, 'milliseconds')); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
    u.rate = 1.0; u.pitch = 0.95;
    // some voices report no word boundaries: then the words are revealed at speaking pace
    let k = 0; const fallback = setInterval(() => { cap.mark(k++); wave.kick(0.75); if (k >= n) clearInterval(fallback); }, 330);
    u.onboundary = (e) => { if (e.name && e.name !== 'word') return; clearInterval(fallback); const before = part.slice(0, e.charIndex).trim(); cap.mark(before ? before.split(/\s+/).length : 0); wave.kick(0.85 + Math.random() * 0.15); };
    u.onend = u.onerror = () => { clearInterval(fallback); cap.mark(1e9); if (queue.length) setTimeout(speakNext, 160); else speakNext(); };
    speechSynthesis.speak(u);
  }

  /* ---- listening ---- */
  function listen() {
    if (!SR || listening || busy) return;
    stopSpeaking();
    rec = new SR(); rec.lang = 'en-IN'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (e) => { let t = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else t += e.results[i][0].transcript; } heard.textContent = (finalText + t).trim(); wave.kick(0.9); };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { talkMode = false; toast('Allow the microphone for this site to talk to Harbormaster', 'bad'); } };
    rec.onend = () => { listening = false; mic.classList.remove('on'); heard.classList.remove('live'); const t = finalText.trim(); if (t) send(t); else { setStatus('Ready'); talkMode = false; if (heard.textContent === 'Listening') heard.textContent = ''; } };
    try { rec.start(); listening = true; mic.classList.add('on'); heard.classList.add('live'); heard.textContent = 'Listening'; setStatus('Listening', 'listen'); } catch { listening = false; }
  }
  mic.addEventListener('click', () => { if (listening) { talkMode = false; rec?.stop(); return; } talkMode = true; listen(); });

  /* ---- a turn of the conversation ---- */
  const LABEL = { note: 'Saved to memory', person: 'Remembered', followup: 'Coming up', meeting: 'Meeting mode' };
  function savedPlates(list) {
    clear(saved); if (!list?.length) return;
    saved.append(...list.map((s, i) => h('span', { class: 'vx-saved', style: { animationDelay: `${0.15 + i * 0.12}s` } }, h('b', {}, LABEL[s.type] || 'Saved'), ' ', s.text)));
  }
  async function send(text) {
    skipBtn.hidden = true; tapHint.hidden = true;
    heard.textContent = text; logLine('me', text); clear(saved); clear(plates);
    if (/^(stop|stop listening|that'?s all|thank you,? that'?s all|bye|goodbye)[.!]?$/i.test(text.trim())) { talkMode = false; const bye = 'Alright. I am here when you need me.'; logLine('hm', bye); show(bye, { speak: true }); return; }
    busy = true; setStatus('Thinking', 'think'); setCaption('');
    caption.append(h('span', { class: 'vx-dots', role: 'img', 'aria-label': 'Thinking' }, h('i'), h('i'), h('i')));
    try {
      const r = await api('/voice/talk', { method: 'POST', body: { text } });
      busy = false; logLine('hm', r.say); paintMeeting(r.meeting); aiNote.hidden = r.ai !== false || !!hello?.ai;
      show(r.say, { speak: true }); savedPlates(r.saved);
    } catch (e) { busy = false; talkMode = false; show(e.message || 'Something went wrong.'); }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; input.value = ''; talkMode = false; send(t); });

  /* ---- the greeting and its plates ---- */
  function paintPlates(g) {
    clear(plates);
    const bits = [];
    if (g.changes?.length) bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'From the team'), h('ul', {}, g.changes.slice(0, 4).map((c) => h('li', {}, h('b', {}, c.who), h('span', {}, c.what), h('small', {}, c.project || ''))))));
    if (g.projects?.length) {
      const bad = g.projects.filter((p) => !['healthy', 'unknown'].includes(p.status));
      bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'Harbour'), h('p', { class: 'vx-hulls' }, g.projects.map((p) => h('span', { class: 'vx-hull', dataset: { s: p.status }, title: `${p.name}: ${p.status}` }))), h('p', { class: 'vx-plate-sub' }, bad.length ? `${bad.map((b) => b.name).join(', ')} need${bad.length === 1 ? 's' : ''} attention` : `All ${g.projects.length} up`)));
    }
    if (g.followups?.length) bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'Coming up'), h('ul', {}, g.followups.slice(0, 3).map((f) => h('li', {}, h('span', {}, f.text), h('small', {}, when(f.due)))))));
    bits.forEach((b, i) => { b.style.animationDelay = `${0.25 + i * 0.14}s`; });
    plates.append(...bits);
  }
  async function loadHello({ speak }) {
    try {
      hello = await api('/voice/hello');
      clear(log); logLine('hm', hello.say); paintMeeting(hello.meeting); aiNote.hidden = !!hello.ai;
      fab.dataset.news = hello.changes?.length || hello.ask ? '1' : '';
      if (open) { paintPlates(hello); spoke = !!speak; skipBtn.hidden = false; show(hello.say, { speak }); }
    } catch { /* signed out or offline: the button still opens the layer */ }
  }

  function toggle(want = !open) {
    open = want; layer.hidden = !open; fab.setAttribute('aria-expanded', String(open)); document.documentElement.classList.toggle('vx-on', open);
    if (open) {
      fab.dataset.news = ''; wave.start();
      if (!hello) loadHello({ speak: true }); else { paintPlates(hello); if (!spoke) { spoke = true; show(hello.say, { speak: true }); } else if (!caption.textContent.trim()) show(hello.say); }
      setTimeout(() => input.focus({ preventScroll: true }), 80);
    } else { talkMode = false; stopSpeaking(); try { rec?.abort(); } catch { /* idle */ } wave.stop(); setStatus('Ready'); setLog(false); fab.focus({ preventScroll: true }); }
  }
  fab.addEventListener('click', () => toggle());
  const keys = (e) => { if (e.key === 'Escape' && open) toggle(false); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); if (!open) toggle(true); if (SR) { talkMode = true; listen(); } } };
  document.addEventListener('keydown', keys);

  // Right after signing in the browser lets us speak, so Harbormaster greets you out loud.
  const KEY = 'hb-greeted-at'; let last = 0; try { last = +localStorage.getItem(KEY) || 0; } catch { /* private mode */ }
  const fresh = Date.now() - last > 30 * 60000;
  if (greet || (greetOn && fresh)) { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } toggle(true); } else loadHello({ speak: false });

  return { open: () => toggle(true), destroy() { stopSpeaking(); wave.stop(); try { rec?.abort(); } catch { /* idle */ } document.removeEventListener('keydown', keys); document.documentElement.classList.remove('vx-on'); fab.remove(); layer.remove(); } };
}
