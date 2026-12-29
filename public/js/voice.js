// Harbormaster, the voice of DevX Harbor, presented like a film over the harbour: its words appear as subtitles while
// it speaks, a voice line runs across the water (sodium orange when it talks, harbour blue while it listens), and the
// briefing rises as plates hanging in the air. It greets whoever signs in by name, listens, answers aloud, and remembers.
// Speech is turned into words in the browser (Chrome, Edge, Safari). In Brave and Firefox a recording is sent to Harbor,
// which asks the connected Gemini or Groq key for the words. Every reply can be paused, resumed or skipped.
import { hmMark } from './hm-mark.js';
import { h, clear, toast } from './ui.js';
import { api } from './api.js';
import { makeRecorder, recordingSupported } from './hm-io.js';
import { getHello } from './hm-hello.js';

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
const PAUSE = () => svg('<path d="M8 5v14M16 5v14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>');
const PLAY = () => svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>');
const STOP = () => svg('<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>');
const SKIP = () => svg('<path d="M6 5.5v13l9-6.5zM18 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>');
const BIN = () => svg('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>');
const WAVES = () => svg('<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>');
const MIC = () => svg('<rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>');
/** The mark: a lighthouse lamp with its beam, which sweeps while Harbormaster speaks. */

/* ---- the voice line across the water ---- */
function makeWave(canvas) {
  const ctx = canvas.getContext('2d'); let w = 0, hgt = 0, dpr = 1, raf = 0, t = 0, energy = 0.15, target = 0.15, mode = 'idle', last = performance.now();
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); w = canvas.clientWidth; hgt = canvas.clientHeight; canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); };
  const COLORS = { idle: ['156,201,232', 0.35], listen: ['156,201,232', 0.9], speak: ['52,211,153', 0.95], think: ['52,211,153', 0.5] };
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
  let spoke = false, open = false, busy = false, talkMode = false, turnsLeft = Infinity, voiceOn = pref('voice', true), hello = null, logOpen = false;

  /* ---- launcher ---- */
  const fab = h('button', { class: 'vx-fab', type: 'button', 'aria-label': 'Open Harbormaster', 'aria-expanded': 'false' }, h('span', { class: 'vx-fab-ring' }, hmMark()), h('span', { class: 'vx-fab-tag' }, 'Harbormaster'));

  /* ---- the cinematic layer ---- */
  const status = h('span', { class: 'vx-status' }, 'Ready');
  const meeting = h('button', { class: 'vx-meeting', type: 'button', hidden: '', title: 'End meeting mode', onclick: async () => { try { await api('/memory/meeting/end', { method: 'POST' }); paintMeeting(null); show('Meeting mode is off.', { speak: true }); } catch (e) { toast(e.message, 'bad'); } } });
  const voiceBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': String(voiceOn), title: 'Read replies aloud', onclick: () => { voiceOn = !voiceOn; setPref('voice', voiceOn); voiceBtn.setAttribute('aria-pressed', String(voiceOn)); voiceBtn.textContent = voiceOn ? 'Voice on' : 'Voice off'; if (!voiceOn && talking && mode === 'speak') { halt(); mode = 'read'; step(); } } }, voiceOn ? 'Voice on' : 'Voice off');
  const logBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': 'false', onclick: () => setLog(!logOpen) }, 'Log');
  const closeBtn = h('button', { class: 'vx-tool', type: 'button', onclick: () => toggle(false) }, 'Close');
  // the greeting when you open Harbor can be skipped once, or switched off for good
  let greetOn = pref('greet', true);
  const greetBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': String(greetOn), title: 'Greet me when I open Harbor', onclick: () => { greetOn = !greetOn; setPref('greet', greetOn); greetBtn.setAttribute('aria-pressed', String(greetOn)); greetBtn.textContent = greetOn ? 'Greeting on' : 'Greeting off'; } }, greetOn ? 'Greeting on' : 'Greeting off');
  const tapHint = h('button', { class: 'vx-tap', type: 'button', hidden: '' }, 'Tap to hear Harbormaster');
  // while Harbormaster talks: Pause / Resume and Skip
  const pauseLabel = h('span', {}, 'Pause');
  const pauseBtn = h('button', { class: 'vx-ctl', type: 'button', title: 'Pause (Space)', onclick: () => (paused ? resumeTalk() : pauseTalk()) }, PAUSE(), pauseLabel);
  const skipLabel = h('span', {}, 'Skip');
  const skipBtn = h('button', { class: 'vx-ctl', type: 'button', title: 'Skip (Esc)', onclick: () => skip() }, SKIP(), skipLabel, h('kbd', {}, 'Esc'));
  const talkCtl = h('div', { class: 'vx-ctrl', role: 'group', 'aria-label': 'Reply controls', hidden: '' }, pauseBtn, skipBtn);
  const canvas = h('canvas', { class: 'vx-wave', 'aria-hidden': 'true' }); const wave = makeWave(canvas);
  const heard = h('p', { class: 'vx-heard' });
  const speaker = h('p', { class: 'vx-speaker' }, 'Harbormaster');
  const caption = h('p', { class: 'vx-caption', 'aria-live': 'polite' });
  const plates = h('div', { class: 'vx-plates' });
  const saved = h('div', { class: 'vx-savedrow', 'aria-live': 'polite' });
  const input = h('textarea', { class: 'vx-input', rows: '1', placeholder: 'Type, or press Record and speak', 'aria-label': 'Message to Harbormaster', maxlength: '1000', autocomplete: 'off' });
  const canRec = recordingSupported();
  const micLabel = h('span', {}, 'Record');
  const mic = h('button', { class: 'vx-mic', type: 'button', title: 'Record a message', hidden: canRec ? null : '' }, MIC(), micLabel);
  const sendBtn = h('button', { class: 'vx-send', type: 'submit', title: 'Send (Enter)' }, 'Send');
  // while recording: a clock, Pause / Resume and Discard
  const recClock = h('b', { class: 'vx-rec-clock' }, '0:00');
  const recWord = h('span', {}, 'Recording');
  const recPauseLabel = h('span', {}, 'Pause');
  const recPause = h('button', { class: 'vx-ctl', type: 'button', onclick: () => (recorder.state === 'paused' ? recorder.resume() : recorder.pause()) }, PAUSE(), recPauseLabel);
  const recBin = h('button', { class: 'vx-ctl', type: 'button', onclick: () => { recorder.cancel(); input.value = ''; heard.textContent = ''; } }, BIN(), h('span', {}, 'Discard'));
  const recBar = h('div', { class: 'vx-recbar', role: 'group', 'aria-label': 'Recording', hidden: '' }, h('i', { class: 'vx-rec-dot' }), recWord, recClock, recPause, recBin);
  const talkLabel = h('span', {}, 'Talk');
  const talkBtn = h('button', { class: 'vx-talk', type: 'button', 'aria-pressed': 'false', title: 'Talk back and forth, hands-free (Ctrl+J)', hidden: canRec ? null : '' }, WAVES(), talkLabel);
  const form = h('form', { class: 'vx-compose' }, talkBtn, mic, input, sendBtn);
  const hint = h('p', { class: 'vx-hint' }, canRec ? 'Talk: a hands-free conversation. Record: speak, check the words, then Send.' : 'This browser cannot record. Typing works everywhere.');
  const aiNote = h('p', { class: 'vx-note', hidden: '' }, 'Basic mode: Harbormaster understands set phrases. Add a free Gemini key in Connections for open conversation.');
  const log = h('ol', { class: 'vx-log' });
  const drawer = h('aside', { class: 'vx-drawer', 'aria-label': 'Conversation log', hidden: '' }, h('div', { class: 'vx-drawer-h' }, h('b', {}, 'Log'), h('a', { href: '#/memory', onclick: () => toggle(false) }, 'Open memory')), log);
  const layer = h('section', { class: 'vx-layer', role: 'dialog', 'aria-label': 'Harbormaster', hidden: '' },
    h('div', { class: 'vx-shade', 'aria-hidden': 'true' }),
    // the lighthouse: its beam sweeps the room, faster while Harbormaster speaks
    h('header', { class: 'vx-top' }, h('div', { class: 'vx-id' }, h('span', { class: 'vx-mark' }, hmMark()), h('div', {}, h('strong', {}, 'Harbormaster'), status)), meeting, h('div', { class: 'vx-tools' }, greetBtn, voiceBtn, logBtn, closeBtn)),
    plates, drawer,
    h('div', { class: 'vx-bottom' }, h('div', { class: 'vx-light', 'aria-hidden': 'true' }, h('i', { class: 'vx-cone' }), h('span', { class: 'vx-tower' }, hmMark())), heard, speaker, tapHint, caption, talkCtl, saved, canvas, aiNote, recBar, form, hint));
  document.body.append(fab, layer);

  const setStatus = (t, s) => { status.textContent = t; layer.dataset.s = s || ''; fab.dataset.s = s || ''; wave.mode(s === 'listen' ? 'listen' : s === 'speak' ? 'speak' : s === 'think' ? 'think' : 'idle'); };
  function setLog(v) { logOpen = v; drawer.hidden = !v; logBtn.setAttribute('aria-pressed', String(v)); }
  const logLine = (who, text) => { log.append(h('li', { class: who }, h('small', {}, who === 'me' ? 'You' : 'Harbormaster'), h('p', {}, text))); log.scrollTop = log.scrollHeight; };
  function paintMeeting(m) {
    meeting.hidden = !m; if (!m) return;
    clear(meeting).append(h('i'), h('span', {}, `Meeting${m.project ? `: ${m.project}` : ''}${m.present?.length ? `, with ${m.present.join(', ')}` : ''}`), h('b', {}, 'End'));
  }

  /* ---- subtitles: words appear as they are spoken ---- */
  let reveal = null;
  function setCaption(text) {
    clearInterval(reveal); clear(caption);
    const spans = String(text).split(/(\s+)/).filter(Boolean).map((w) => (/^\s+$/.test(w) ? document.createTextNode(' ') : h('span', { class: 'vx-w' }, w)));
    caption.append(...spans);
    const ws = spans.filter((n) => n.nodeType === 1);
    caption.classList.toggle('long', ws.length > 22);
    if (still()) { ws.forEach((n) => n.classList.add('on')); return { ws, mark: () => {} }; }
    let i = 0; const mark = (n) => { while (i <= n && i < ws.length) ws[i++].classList.add('on'); };
    return { ws, mark };
  }
  // Like film subtitles, one sentence is on screen at a time; the full text stays in the log.
  const sentences = (text) => (String(text).match(/[^.!?]+[.!?]*\s*/g) || [String(text)]).map((p) => p.trim()).filter(Boolean);

  /* ---- a reply being presented: spoken, or shown at reading pace. Pause, Resume and Skip work on both. ---- */
  let parts = [], idx = 0, mode = 'read', talking = false, paused = false, greeting = false, fullText = '', cycle = null, utter = null;
  function setTalking(v) {
    talking = v; if (!v) paused = false;
    talkCtl.hidden = !v; pauseBtn.setAttribute('aria-pressed', String(paused));
    clear(pauseBtn).append(paused ? PLAY() : PAUSE(), pauseLabel); pauseLabel.textContent = paused ? 'Resume' : 'Pause';
    skipLabel.textContent = greeting ? 'Skip intro' : 'Skip';
  }
  function halt() { clearTimeout(cycle); clearInterval(reveal); utter = null; if (canSpeak) speechSynthesis.cancel(); }
  function show(text, { speak = false, intro = false } = {}) {
    halt(); fullText = String(text); greeting = intro; parts = sentences(fullText); idx = 0; paused = false;
    if (speak && voiceOn && canSpeak && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      // browsers only let a page speak after you have touched it, so the words show now and the voice waits for a tap
      tapHint.hidden = false;
      const go = (e) => { if (e.target.closest?.('.vx-ctl, .vx-tool')) return; tapHint.hidden = true; removeEventListener('pointerdown', go, true); removeEventListener('keydown', go, true); if (open && fullText === String(text) && talking) show(text, { speak: true, intro }); };
      addEventListener('pointerdown', go, true); addEventListener('keydown', go, true);
      speak = false;
    }
    mode = speak && voiceOn && canSpeak ? 'speak' : 'read';
    setTalking(true); step();
  }
  function step() {
    if (paused || !talking) return;
    if (idx >= parts.length) { done(); return; }
    if (mode === 'speak') sayPart(parts[idx]); else readPart(parts[idx]);
  }
  function readPart(part) {
    setStatus('Ready');
    const cap = setCaption(part); const n = cap.ws.length; let k = 0;
    if (!still()) reveal = setInterval(() => { cap.mark(k++); wave.kick(0.5); if (k >= n) clearInterval(reveal); }, 70);
    const last = idx === parts.length - 1;
    cycle = setTimeout(() => { idx++; step(); }, last ? n * 70 + 400 : Math.max(1800, n * 280));
  }
  function sayPart(part) {
    setStatus('Speaking', 'speak');
    const cap = setCaption(part); const n = cap.ws.length;
    const u = new SpeechSynthesisUtterance(part.replace(/\bms\b/g, 'milliseconds')); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
    u.rate = 1.0; u.pitch = 0.95; utter = u;
    // some voices report no word boundaries: then the words are revealed at speaking pace
    let k = 0; const fallback = setInterval(() => { if (utter !== u) { clearInterval(fallback); return; } cap.mark(k++); wave.kick(0.75); if (k >= n) clearInterval(fallback); }, 330);
    u.onboundary = (e) => { if (utter !== u || (e.name && e.name !== 'word')) return; clearInterval(fallback); const before = part.slice(0, e.charIndex).trim(); cap.mark(before ? before.split(/\s+/).length : 0); wave.kick(0.85 + Math.random() * 0.15); };
    u.onend = u.onerror = () => { clearInterval(fallback); if (utter !== u) return; cap.mark(1e9); idx++; cycle = setTimeout(step, 160); };
    speechSynthesis.speak(u);
  }
  function done() {
    setTalking(false); greeting = false; tapHint.hidden = true;
    if (talkMode && open && turnsLeft-- > 0) setTimeout(() => handsFree(), 350); else { if (talkMode) endTalk(); setStatus('Ready'); }
  }
  function pauseTalk() {
    if (!talking || paused) return;
    paused = true; halt(); setTalking(true); setStatus('Paused', 'pause');
    // the sentence stays on screen, complete, until Resume
    caption.querySelectorAll('.vx-w').forEach((w) => w.classList.add('on'));
  }
  function resumeTalk() { if (!talking || !paused) return; paused = false; setTalking(true); step(); }
  function skip() {
    if (!talking) return;
    const wasIntro = greeting; halt();
    if (wasIntro) { setTalking(false); toggle(false); return; }
    // the whole reply at once, so nothing is lost by skipping
    const cap = setCaption(fullText); cap.ws.forEach((w) => w.classList.add('on'));
    setTalking(false); setStatus('Ready');
  }

  /* ---- recording a message ---- */
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const recorder = makeRecorder({
    onText: (t) => { if (recorder.state === 'idle') return; input.value = t; heard.textContent = t || (recorder.state === 'paused' ? 'Paused' : 'Listening'); fit(); },
    onState: (st, secs) => {
      const on = st !== 'idle';
      recBar.hidden = !on || talkMode; mic.classList.toggle('on', on); recBar.dataset.s = st;
      clear(mic).append(on ? STOP() : MIC(), micLabel); micLabel.textContent = on ? (st === 'hearing' ? 'Hearing' : 'Stop') : 'Record';
      mic.title = on ? 'Stop recording' : 'Record a message'; mic.disabled = st === 'hearing' || st === 'stopping';
      recClock.textContent = fmt(secs || 0);
      recWord.textContent = st === 'paused' ? 'Paused' : st === 'hearing' || st === 'stopping' ? 'Finishing' : 'Recording';
      clear(recPause).append(st === 'paused' ? PLAY() : PAUSE(), recPauseLabel); recPauseLabel.textContent = st === 'paused' ? 'Resume' : 'Pause';
      recPause.disabled = recBin.disabled = !(st === 'recording' || st === 'paused');
      heard.classList.toggle('live', st === 'recording');
      if (st === 'recording') setStatus('Listening', 'listen'); else if (st === 'paused') setStatus('Recording paused', 'pause'); else if (st === 'hearing') setStatus('Hearing', 'think'); else if (!busy && !talking) setStatus('Ready');
    },
    onLevel: (v) => wave.kick(v),
    onError: (m) => { endTalk(); toast(m, 'bad'); },
  });
  // Record: speak, pause if you need to, press Stop, check the words, then Send.
  mic.addEventListener('click', async () => {
    if (recorder.state === 'recording' || recorder.state === 'paused') { recorder.stop(); return; }
    if (recorder.state !== 'idle') return;
    if (talking) { halt(); setTalking(false); }
    endTalk(); heard.textContent = 'Listening';
    const t = await recorder.start();
    if (!open) return;
    input.value = t; fit(); heard.textContent = t ? '' : '';
    if (t) { input.focus(); hint.textContent = 'Check the words, change anything, then press Send.'; sendBtn.classList.add('ready'); }
  });
  // Hands-free (Ctrl+J): listens, sends when you stop talking, speaks the reply, and listens again.
  function paintTalk() { talkBtn.setAttribute('aria-pressed', String(talkMode)); talkLabel.textContent = talkMode ? 'End talk' : 'Talk'; talkBtn.classList.toggle('on', talkMode); }
  function endTalk() { talkMode = false; paintTalk(); if (recorder.state !== 'idle') recorder.cancel(); if (heard.textContent === 'Listening') heard.textContent = ''; }
  talkBtn.addEventListener('click', () => { if (talkMode) { endTalk(); return; } turnsLeft = Infinity; handsFree(); });
  async function handsFree() {
    if (!canRec || busy || recorder.state !== 'idle' || !open) return;
    if (talking) { halt(); setTalking(false); }
    talkMode = true; paintTalk(); heard.textContent = 'Listening';
    const t = await recorder.start({ hands: true });
    if (!open) return;
    if (!talkMode) return;
    if (t) { input.value = ''; send(t, { keepTalking: true }); } else { endTalk(); setStatus('Ready'); }
  }
  // the box grows with what you dictate, up to four lines; Enter sends, Shift+Enter starts a new line
  const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 112)}px`; };
  input.addEventListener('input', fit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });

  /* ---- a turn of the conversation ---- */
  const LABEL = { note: 'Saved to memory', person: 'Remembered', followup: 'Coming up', meeting: 'Meeting mode', task: 'Task' };
  function savedPlates(list) {
    clear(saved); if (!list?.length) return;
    saved.append(...list.map((s, i) => h('span', { class: 'vx-saved', style: { animationDelay: `${0.15 + i * 0.12}s` } }, h('b', {}, LABEL[s.type] || 'Saved'), ' ', s.text)));
  }
  async function send(text, { keepTalking = false } = {}) {
    if (!keepTalking && talkMode) endTalk();
    tapHint.hidden = true; sendBtn.classList.remove('ready'); hint.textContent = canRec ? 'Talk: a hands-free conversation. Record: speak, check the words, then Send.' : 'This browser cannot record. Typing works everywhere.';
    if (talking) { halt(); setTalking(false); }
    heard.textContent = text; logLine('me', text); clear(saved); clear(plates);
    if (/^(stop|stop listening|that'?s all|thank you,? that'?s all|bye|goodbye|ok(?:ay)? bye)[.!]?$/i.test(text.trim())) { endTalk(); const bye = 'Alright. I am here when you need me.'; logLine('hm', bye); show(bye, { speak: true }); return; }
    busy = true; setStatus('Thinking', 'think'); setCaption('');
    caption.append(h('span', { class: 'vx-dots', role: 'img', 'aria-label': 'Thinking' }, h('i'), h('i'), h('i')));
    try {
      const r = await api('/voice/talk', { method: 'POST', body: { text }, signal: AbortSignal.timeout(25000) });
      busy = false; logLine('hm', r.say); paintMeeting(r.meeting); aiNote.hidden = r.ai !== false || !!hello?.ai;
      show(r.say, { speak: true }); savedPlates(r.saved);
      window.dispatchEvent(new CustomEvent('hm:changed'));
      if (r.saved?.some((x) => x.type === 'followup')) askToNotify();
    } catch (e) {
      busy = false; endTalk();
      const msg = e.name === 'TimeoutError' || e.name === 'AbortError' ? 'That took too long, so I stopped waiting. Please say it again.' : (e.message || 'Something went wrong.');
      logLine('hm', msg); show(msg);
    }
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (recorder.state === 'recording' || recorder.state === 'paused') { recorder.stop(); return; }
    const t = input.value.trim(); if (!t || busy) return; input.value = ''; fit(); send(t);
  });

  /* ---- the greeting and its plates ---- */
  function paintPlates(g) {
    clear(plates);
    const bits = [];
    if (g.changes?.length) bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'From the team'), h('ul', {}, g.changes.slice(0, 4).map((c) => h('li', {}, h('b', {}, c.who), h('span', {}, c.what), h('small', {}, c.project || ''))))));
    if (g.projects?.length) {
      const bad = g.projects.filter((p) => !['healthy', 'unknown'].includes(p.status));
      bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'Harbour'), h('p', { class: 'vx-hulls' }, g.projects.map((p) => h('span', { class: 'vx-hull', dataset: { s: p.status }, title: `${p.name}: ${p.status}` }))), h('p', { class: 'vx-plate-sub' }, bad.length ? `${bad.map((b) => b.name).join(', ')} need${bad.length === 1 ? 's' : ''} attention` : `All ${g.projects.length} up`)));
    }
    if (g.tasks?.length) bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'Team tasks'), h('ul', {}, g.tasks.slice(0, 3).map((t) => h('li', {}, h('b', {}, t.who || ''), h('span', {}, t.text), h('small', {}, t.due ? when(t.due) : t.status || ''))))));
    if (g.followups?.length) bits.push(h('div', { class: 'vx-plate' }, h('h3', {}, 'Coming up'), h('ul', {}, g.followups.slice(0, 3).map((f) => h('li', {}, h('span', {}, f.text), h('small', {}, `${when(f.due)}${f.time ? `, ${f.time}` : ''}`))))));
    bits.forEach((b, i) => { b.style.animationDelay = `${0.25 + i * 0.14}s`; });
    plates.append(...bits);
  }
  async function loadHello({ speak }) {
    try {
      hello = await getHello();
      clear(log); logLine('hm', hello.say); paintMeeting(hello.meeting); aiNote.hidden = !!hello.ai;
      fab.dataset.news = hello.changes?.length || hello.ask ? '1' : '';
      if (open) { paintPlates(hello); spoke = !!speak; show(hello.say, { speak, intro: true }); }
    } catch { /* signed out or offline: the button still opens the layer */ }
  }

  function toggle(want = !open) {
    open = want; layer.hidden = !open; fab.setAttribute('aria-expanded', String(open)); document.documentElement.classList.toggle('vx-on', open);
    if (open) {
      fab.dataset.news = ''; wave.start();
      if (!hello) loadHello({ speak: true }); else { paintPlates(hello); if (!spoke) { spoke = true; show(hello.say, { speak: true, intro: true }); } else if (!caption.textContent.trim()) show(hello.say); }
      setTimeout(() => input.focus({ preventScroll: true }), 80);
    } else { endTalk(); halt(); setTalking(false); recorder.cancel(); wave.stop(); setStatus('Ready'); setLog(false); fab.focus({ preventScroll: true }); }
  }
  fab.addEventListener('click', () => toggle());

  /* ---- reminders: at the time, a chime, the spoken line, a desktop notice, then it listens for the answer ---- */
  const timers = [];
  const notifyOk = () => 'Notification' in window && Notification.permission === 'granted';
  function askToNotify() { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* not offered */ } }
  function notify(title, body) { try { if (notifyOk() && (document.hidden || !document.hasFocus())) { const n = new Notification(title, { body, icon: '/harbormaster.svg', tag: 'harbormaster' }); n.onclick = () => { window.focus(); n.close(); }; } } catch { /* blocked */ } }
  function chime() {
    try {
      const C = window.AudioContext || window.webkitAudioContext; const ac = new C(); const t0 = ac.currentTime;
      [[880, 0], [1320, 0.16]].forEach(([f, d]) => { const o = ac.createOscillator(); const g = ac.createGain(); o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.18, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.45); o.connect(g).connect(ac.destination); o.start(t0 + d); o.stop(t0 + d + 0.5); });
      setTimeout(() => ac.close(), 900);
    } catch { /* no sound */ }
  }
  const rung = new Set();
  async function ring(item) {
    const key = `${item.id}:${item.kind || 'start'}`; if (rung.has(key)) return; rung.add(key);
    let r; try { r = await api('/voice/ring', { method: 'POST', body: { id: item.id, kind: item.kind || 'start' } }); } catch { return; } // already handled, or still in the meeting
    if (!hello) await loadHello({ speak: false });
    spoke = true; if (!open) toggle(true);
    if (recorder.state !== 'idle') recorder.cancel();
    chime(); notify('Harbormaster', r.say);
    logLine('hm', r.say); window.dispatchEvent(new CustomEvent('hm:said', { detail: r.say }));
    // after asking, it listens for the answer (when this browser can listen)
    if (canRec) { talkMode = true; turnsLeft = item.kind === 'debrief' ? 5 : 3; paintTalk(); } // a short exchange, so it never keeps listening to a meeting
    setTimeout(() => show(r.say, { speak: true }), 650);
  }
  function headsUp(item) { const line = `In 5 minutes: ${item.text}.`; toast(line); notify('Harbormaster', line); }
  async function syncAlarms() {
    let d; try { d = await api('/voice/upcoming'); } catch { return; }
    timers.splice(0).forEach(clearTimeout);
    const skew = (d.now || Date.now()) - Date.now();
    for (const it of d.items || []) {
      const wait = it.at - skew - Date.now();
      timers.push(setTimeout(() => ring(it), Math.max(0, wait)));
      if (it.kind !== 'debrief' && wait > 5.5 * 60e3) timers.push(setTimeout(() => headsUp(it), wait - 5 * 60e3));
    }
  }
  syncAlarms();
  const resync = setInterval(syncAlarms, 60e3); // background tabs run timers late; this keeps them close to the minute
  window.addEventListener('hm:changed', syncAlarms);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncAlarms(); });
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  const keys = (e) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      if (recorder.state !== 'idle') { recorder.cancel(); input.value = ''; fit(); endTalk(); return; }
      if (talking) { skip(); return; }
      toggle(false); return;
    }
    if (open && e.key === ' ' && talking && (!typing(e) || !e.target.value)) { e.preventDefault(); if (paused) resumeTalk(); else pauseTalk(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); if (!open) toggle(true); if (talkMode) endTalk(); else { turnsLeft = Infinity; handsFree(); } }
  };
  document.addEventListener('keydown', keys);

  // Right after signing in the browser lets us speak, so Harbormaster greets you out loud.
  const KEY = 'hb-greeted-at'; let last = 0; try { last = +localStorage.getItem(KEY) || 0; } catch { /* private mode */ }
  const fresh = Date.now() - last > 30 * 60000;
  if (greet || (greetOn && fresh)) { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } toggle(true); } else loadHello({ speak: false });

  return { open: () => toggle(true), destroy() { clearInterval(resync); timers.splice(0).forEach(clearTimeout); window.removeEventListener('hm:changed', syncAlarms); halt(); recorder.cancel(); wave.stop(); document.removeEventListener('keydown', keys); document.documentElement.classList.remove('vx-on'); fab.remove(); layer.remove(); } };
}
