// Harbormaster, the voice of DevX Harbor. Greets whoever signs in by name, tells them what the rest of the
// team changed and what is coming up, listens, answers aloud and remembers what it is told.
// Speech runs in the browser (Chrome, Edge, Safari): nothing is recorded or uploaded except the words heard.
import { h, clear, toast } from './ui.js';
import { api } from './api.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const canSpeak = 'speechSynthesis' in window;
const pref = (k, d) => { try { const v = localStorage.getItem(`vx-${k}`); return v == null ? d : v === '1'; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`vx-${k}`, v ? '1' : '0'); } catch { /* private mode */ } };

/** A calm, clear English voice: Indian English first, then British, then any English. */
function pickVoice() {
  const vs = canSpeak ? speechSynthesis.getVoices() : [];
  const score = (v) => (/en-IN/i.test(v.lang) ? 40 : /en-GB/i.test(v.lang) ? 30 : /^en/i.test(v.lang) ? 20 : 0) + (/natural|online|neural|premium|enhanced/i.test(v.name) ? 15 : 0) + (/google/i.test(v.name) ? 8 : 0) + (v.localService ? 0 : 2);
  return vs.filter((v) => /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] || null;
}

const MARK = () => {
  const ns = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="24" cy="24" r="14.5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".55"/>'
    + '<g class="vx-bars" fill="currentColor"><rect x="15" y="19" width="3" height="10" rx="1.5"/><rect x="20.5" y="14" width="3" height="20" rx="1.5"/><rect x="26" y="17" width="3" height="14" rx="1.5"/><rect x="31.5" y="21" width="3" height="6" rx="1.5"/></g>';
  return s;
};

export function mountVoice({ greet = false } = {}) {
  let spoke = false, open = false, listening = false, busy = false, talkMode = false, voiceOn = pref('voice', true), hello = null, rec = null;
  const queue = []; let speakingNow = false;

  const fab = h('button', { class: 'vx-fab', type: 'button', 'aria-label': 'Talk to Harbormaster', title: 'Harbormaster' }, MARK(), h('span', { class: 'vx-fab-tag' }, 'Harbormaster'));
  const status = h('span', { class: 'vx-status' }, 'Ready');
  const meetingChip = h('button', { class: 'vx-meeting', type: 'button', hidden: '', title: 'End meeting mode', onclick: async () => { try { await api('/memory/meeting/end', { method: 'POST' }); paintMeeting(null); say('Meeting mode is off.'); } catch (e) { toast(e.message, 'bad'); } } });
  const voiceBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-pressed': String(voiceOn), title: 'Speak replies aloud', onclick: () => { voiceOn = !voiceOn; setPref('voice', voiceOn); voiceBtn.setAttribute('aria-pressed', String(voiceOn)); voiceBtn.textContent = voiceOn ? 'Voice on' : 'Voice off'; if (!voiceOn) stopSpeaking(); } }, voiceOn ? 'Voice on' : 'Voice off');
  const closeBtn = h('button', { class: 'vx-tool', type: 'button', 'aria-label': 'Close', onclick: () => toggle(false) }, 'Close');
  const log = h('div', { class: 'vx-log', role: 'log', 'aria-live': 'polite' });
  const interim = h('p', { class: 'vx-interim', hidden: '' });
  const input = h('input', { class: 'vx-input', type: 'text', placeholder: SR ? 'Type, or press the mic and speak' : 'Type to Harbormaster', 'aria-label': 'Message to Harbormaster', maxlength: '1000' });
  const mic = h('button', { class: 'vx-mic', type: 'button', 'aria-label': 'Speak to Harbormaster', hidden: SR ? null : '' }, MARK());
  const sendBtn = h('button', { class: 'vx-send', type: 'submit' }, 'Send');
  const form = h('form', { class: 'vx-compose' }, mic, input, sendBtn);
  const aiNote = h('p', { class: 'vx-note', hidden: '' }, 'Basic mode: Harbormaster understands set phrases. Add a free Gemini key in Connections for full conversation.');
  const panel = h('section', { class: 'vx-panel', role: 'dialog', 'aria-label': 'Harbormaster', hidden: '' },
    h('header', { class: 'vx-head' }, h('div', { class: 'vx-id' }, h('span', { class: 'vx-badge' }, MARK()), h('div', {}, h('strong', {}, 'Harbormaster'), status)), h('div', { class: 'vx-tools' }, voiceBtn, closeBtn)),
    meetingChip, log, interim, aiNote, form,
    h('p', { class: 'vx-hint' }, 'Try: "Remember that Salim is the co-founder of Elister", "I have a demo for Jumbo on Friday", "I\'m with the Elister founders, Salim is here", "What\'s the update on Local Link?"'));
  document.body.append(fab, panel);

  const setStatus = (t, s) => { status.textContent = t; panel.dataset.s = s || ''; fab.dataset.s = s || ''; };
  const bubble = (who, text, extra) => {
    const b = h('div', { class: `vx-msg ${who}` }, h('p', {}, text), extra || null);
    log.append(b); log.scrollTop = log.scrollHeight; return b;
  };
  function paintMeeting(m) {
    meetingChip.hidden = !m; if (!m) return;
    clear(meetingChip).append(h('i'), h('span', {}, `Meeting mode${m.project ? `: ${m.project}` : ''}${m.present?.length ? `, with ${m.present.join(', ')}` : ''}`), h('b', {}, 'End'));
  }

  /* ---- speaking ---- */
  function stopSpeaking() { queue.length = 0; if (canSpeak) speechSynthesis.cancel(); speakingNow = false; }
  function speakNext() {
    if (!queue.length) { speakingNow = false; if (talkMode && open) setTimeout(() => listen(), 250); else setStatus('Ready'); return; }
    speakingNow = true; setStatus('Speaking', 'speak');
    const u = new SpeechSynthesisUtterance(queue.shift()); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
    u.rate = 1.02; u.pitch = 0.95; u.onend = speakNext; u.onerror = speakNext; speechSynthesis.speak(u);
  }
  function say(text) {
    if (!voiceOn || !canSpeak || !text) { if (talkMode && open) setTimeout(() => listen(), 250); return; }
    // short pieces: some browsers stop long speech after about 15 seconds
    queue.push(...String(text).replace(/\bms\b/g, 'milliseconds').match(/[^.!?]+[.!?]*\s*/g).map((s) => s.trim()).filter(Boolean));
    if (!speakingNow) speakNext();
  }

  /* ---- listening ---- */
  function listen() {
    if (!SR || listening || busy) return;
    stopSpeaking();
    rec = new SR(); rec.lang = 'en-IN'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (e) => { let t = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else t += e.results[i][0].transcript; } interim.hidden = false; interim.textContent = (finalText + t).trim(); };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { talkMode = false; toast('Allow the microphone for this site to talk to Harbormaster', 'bad'); } };
    rec.onend = () => { listening = false; mic.classList.remove('on'); interim.hidden = true; interim.textContent = ''; const t = finalText.trim(); if (t) send(t); else { setStatus('Ready'); if (talkMode) talkMode = false; } };
    try { rec.start(); listening = true; mic.classList.add('on'); setStatus('Listening', 'listen'); } catch { listening = false; }
  }
  mic.addEventListener('click', () => { if (listening) { talkMode = false; rec?.stop(); return; } talkMode = true; listen(); });

  /* ---- talking ---- */
  async function send(text) {
    if (/^(stop|stop listening|that'?s all|thank you,? that'?s all|bye|goodbye)[.!]?$/i.test(text.trim())) { talkMode = false; bubble('me', text); bubble('hm', 'Alright. I am here when you need me.'); say('Alright. I am here when you need me.'); return; }
    bubble('me', text); busy = true; setStatus('Thinking', 'think');
    try {
      const r = await api('/voice/talk', { method: 'POST', body: { text } });
      const saved = r.saved?.length ? h('ul', { class: 'vx-saved' }, r.saved.map((s) => h('li', {}, h('b', {}, { note: 'Saved', person: 'Person', followup: 'Coming up', meeting: 'Meeting mode' }[s.type] || 'Saved'), ' ', s.text))) : null;
      bubble('hm', r.say, saved); paintMeeting(r.meeting); aiNote.hidden = r.ai !== false || !!hello?.ai;
      busy = false; say(r.say);
      if (!voiceOn || !canSpeak) setStatus('Ready');
    } catch (e) { busy = false; bubble('hm', e.message || 'Something went wrong.'); setStatus('Ready'); talkMode = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); if (!t) return; input.value = ''; talkMode = false; send(t); });

  /* ---- greeting ---- */
  function greetingCard(g) {
    const bits = [];
    if (g.changes?.length) bits.push(h('div', { class: 'vx-card' }, h('h4', {}, 'From the team'), h('ul', {}, g.changes.slice(0, 5).map((c) => h('li', {}, h('b', {}, c.who), ` ${c.what}`, h('small', {}, c.project || ''))))));
    const bad = (g.projects || []).filter((p) => p.status !== 'healthy' && p.status !== 'unknown');
    if (g.projects?.length) bits.push(h('div', { class: 'vx-card' }, h('h4', {}, 'Projects'), h('p', { class: 'vx-ships' }, g.projects.map((p) => h('span', { class: 'vx-ship', dataset: { s: p.status }, title: `${p.name}: ${p.status}` }))), h('small', {}, bad.length ? `${bad.map((b) => b.name).join(', ')} need${bad.length === 1 ? 's' : ''} attention` : `All ${g.projects.length} up`)));
    if (g.followups?.length) bits.push(h('div', { class: 'vx-card' }, h('h4', {}, 'Coming up'), h('ul', {}, g.followups.slice(0, 4).map((f) => h('li', {}, f.text, h('small', {}, f.due))))));
    return bits.length ? h('div', { class: 'vx-cards' }, bits) : null;
  }
  async function loadHello({ speak }) {
    try {
      hello = await api('/voice/hello');
      clear(log); bubble('hm', hello.say, greetingCard(hello)); paintMeeting(hello.meeting); aiNote.hidden = !!hello.ai;
      fab.dataset.news = hello.changes?.length || hello.ask ? '1' : '';
      if (speak) { spoke = true; say(hello.say); }
    } catch { /* signed out or offline: the button still opens the panel */ }
  }

  function toggle(want = !open) {
    open = want; panel.hidden = !open; fab.setAttribute('aria-expanded', String(open));
    if (open) { fab.dataset.news = ''; if (!log.childElementCount) loadHello({ speak: true }); else if (!spoke && hello) { spoke = true; say(hello.say); } setTimeout(() => input.focus({ preventScroll: true }), 60); }
    else { talkMode = false; stopSpeaking(); try { rec?.abort(); } catch { /* idle */ } setStatus('Ready'); }
  }
  fab.addEventListener('click', () => toggle());
  const keys = (e) => { if (e.key === 'Escape' && open) toggle(false); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); toggle(true); if (SR) { talkMode = true; listen(); } } };
  document.addEventListener('keydown', keys);
  if (canSpeak) speechSynthesis.onvoiceschanged = () => {};

  // Right after signing in the browser lets us speak, so Harbormaster greets you out loud.
  if (greet) { toggle(true); } else loadHello({ speak: false });

  return { open: () => toggle(true), destroy() { stopSpeaking(); try { rec?.abort(); } catch { /* idle */ } document.removeEventListener('keydown', keys); fab.remove(); panel.remove(); } };
}
