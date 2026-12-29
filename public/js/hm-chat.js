// Harbormaster at your elbow: a small live chat that sits beside the Command center headline.
// Type, or press Record and speak (pause and resume as you like, then Stop, check the words and Send).
// Replies are read aloud when you asked by voice or switched Voice on, and can be paused, resumed or stopped.
// "Open" lifts the conversation into the full Harbormaster screen.
import { h, clear, icon } from './ui.js';
import { api } from './api.js';
import { hmMark } from './hm-mark.js';
import { makeRecorder, makeSpeaker, recordingSupported } from './hm-io.js';
import { getHello } from './hm-hello.js';

const ASKS = ['What needs attention?', 'Brief me', 'What is coming up?'];
const pref = (k, d) => { try { const v = localStorage.getItem(`vx-${k}`); return v == null ? d : v === '1'; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(`vx-${k}`, v ? '1' : '0'); } catch { /* private mode */ } };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function hmChat() {
  const canRec = recordingSupported();
  let readAloud = pref('chat-voice', false);
  const list = h('ol', { class: 'hcc-log', 'aria-live': 'polite' });
  const input = h('input', { class: 'hcc-input', type: 'text', placeholder: 'Ask Harbormaster anything', 'aria-label': 'Ask Harbormaster', autocomplete: 'off', maxlength: '1000' });
  const mic = h('button', { class: 'hcc-mic', type: 'button', 'aria-label': 'Record a message', title: 'Record', hidden: canRec ? null : '' }, icon('mic', 16));
  const send = h('button', { class: 'hcc-send', type: 'submit', 'aria-label': 'Send', title: 'Send' }, icon('send', 15));
  const form = h('form', { class: 'hcc-form' }, mic, input, send);

  // recording strip: clock, Pause / Resume, Discard, Stop
  const recClock = h('b', {}, '0:00'); const recWord = h('span', {}, 'Recording');
  const recPause = h('button', { type: 'button', class: 'hcc-ctl', onclick: () => (rec.state === 'paused' ? rec.resume() : rec.pause()) });
  const recBin = h('button', { type: 'button', class: 'hcc-ctl hcc-only', 'aria-label': 'Discard recording', title: 'Discard', onclick: () => { rec.cancel(); input.value = ''; } }, icon('x', 13));
  const recStop = h('button', { type: 'button', class: 'hcc-ctl strong', onclick: () => rec.stop() }, icon('stop', 12), h('span', {}, 'Stop'));
  const recBar = h('div', { class: 'hcc-rec', role: 'group', 'aria-label': 'Recording', hidden: '' }, h('i', { class: 'hcc-dot' }), recWord, recClock, h('span', { class: 'hcc-gap' }), recPause, recBin, recStop);

  // speaking strip: Pause / Resume, Stop
  const talkPause = h('button', { type: 'button', class: 'hcc-ctl', onclick: () => (voice.state === 'paused' ? voice.resume() : voice.pause()) });
  const talkStop = h('button', { type: 'button', class: 'hcc-ctl', onclick: () => voice.stop() }, icon('stop', 12), h('span', {}, 'Stop'));
  const talkBar = h('div', { class: 'hcc-talk', role: 'group', 'aria-label': 'Reply controls', hidden: '' }, h('span', { class: 'hcc-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: 'hcc-talk-w' }, 'Speaking'), h('span', { class: 'hcc-gap' }), talkPause, talkStop);

  const status = h('small', { class: 'hcc-status' }, h('i'), 'Online');
  const chips = h('div', { class: 'hcc-chips' }, ASKS.map((q) => h('button', { type: 'button', class: 'hcc-chip', onclick: () => ask(q) }, q)));
  const voiceTitle = () => (readAloud ? 'Replies are read aloud. Turn off' : 'Read replies aloud');
  const voiceBtn = h('button', { class: 'hcc-open hcc-icon', type: 'button', 'aria-pressed': String(readAloud), 'aria-label': 'Read replies aloud', title: voiceTitle(), onclick: () => { readAloud = !readAloud; setPref('chat-voice', readAloud); voiceBtn.setAttribute('aria-pressed', String(readAloud)); voiceBtn.title = voiceTitle(); if (!readAloud) voice.stop(); } }, icon('volume', 15));
  const openFull = h('button', { class: 'hcc-open hcc-icon', type: 'button', 'aria-label': 'Open the full Harbormaster screen', title: 'Open full screen', onclick: () => { endConvo(); voice.stop(); document.querySelector('.vx-fab')?.click(); } }, icon('external', 14));
  // Talk: a hands-free conversation. It listens, sends when you stop speaking, reads the answer aloud and listens again.
  const talkWord = h('span', {}, 'Talk');
  const talkBtn = h('button', { class: 'hcc-talkbtn', type: 'button', 'aria-pressed': 'false', title: 'Talk back and forth, hands-free', hidden: canRec ? null : '', onclick: () => (convo ? endConvo() : startConvo()) }, h('span', { class: 'hcc-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), talkWord);
  const el = h('aside', { class: 'hc-chat', 'aria-label': 'Harbormaster chat' },
    h('header', { class: 'hcc-head' }, h('span', { class: 'hcc-mark' }, hmMark()), h('div', { class: 'hcc-id' }, h('b', {}, 'Harbormaster'), status), talkBtn, voiceBtn, openFull),
    list, chips, talkBar, recBar, form);

  const paintBtn = (b, isPaused) => clear(b).append(icon(isPaused ? 'play' : 'pause', 12), h('span', {}, isPaused ? 'Resume' : 'Pause'));
  let convo = false;
  const paintConvo = () => { talkBtn.setAttribute('aria-pressed', String(convo)); talkBtn.classList.toggle('on', convo); talkWord.textContent = convo ? 'End' : 'Talk'; };
  function endConvo() { if (!convo) return; convo = false; paintConvo(); if (rec.state !== 'idle') rec.cancel(); }
  async function startConvo() { if (busy) return; convo = true; paintConvo(); voice.stop(); listenTurn(); }
  async function listenTurn() {
    if (!convo || busy || rec.state !== 'idle') return;
    const t = await rec.start({ hands: true });
    if (!convo) return;
    input.value = '';
    if (!t) { endConvo(); line('hm', 'I did not hear anything, so I stopped listening. Press Talk to start again.'); return; }
    if (/^(stop|stop listening|that'?s all|thank you,? that'?s all|bye|goodbye|ok(?:ay)? bye)[.!]?$/i.test(t)) { line('me', t); endConvo(); line('hm', 'Alright. I am here when you need me.'); return; }
    await ask(t, { spoken: true });
    if (convo && voice.state === 'idle') setTimeout(listenTurn, 300); // nothing was spoken: listen straight away
  }
  const voice = makeSpeaker({ onState: (s) => { if (s === 'idle' && convo) setTimeout(listenTurn, 350); talkBar.hidden = s === 'idle'; talkBar.dataset.s = s; talkBar.querySelector('.hcc-talk-w').textContent = s === 'paused' ? 'Paused' : 'Speaking'; paintBtn(talkPause, s === 'paused'); } });
  const rec = makeRecorder({
    onText: (t) => { if (rec.state !== 'idle') input.value = t; },
    onState: (s, secs) => {
      const on = s !== 'idle';
      recBar.hidden = !on; recBar.dataset.s = s; mic.classList.toggle('on', on); mic.disabled = s === 'hearing' || s === 'stopping';
      mic.setAttribute('aria-label', on ? 'Stop recording' : 'Record a message');
      recClock.textContent = fmt(secs || 0); recWord.textContent = s === 'paused' ? 'Paused' : s === 'hearing' || s === 'stopping' ? 'Finishing' : 'Recording';
      paintBtn(recPause, s === 'paused'); recPause.disabled = recBin.disabled = recStop.disabled = !(s === 'recording' || s === 'paused');
      input.placeholder = on ? 'Speak now' : 'Ask Harbormaster anything';
    },
    onError: (m) => line('hm', m),
  });

  const line = (who, text) => {
    const li = h('li', { class: `hcc-msg ${who}` }, h('p', {}, text));
    list.append(li); while (list.children.length > 6) list.firstChild.remove();
    list.scrollTop = list.scrollHeight; return li;
  };
  let busy = false, spokenTurn = false;
  async function ask(text, { spoken = false } = {}) {
    if (!text || busy) return;
    busy = true; voice.stop(); line('me', text); chips.hidden = true; send.classList.remove('ready');
    const wait = line('hm', ''); wait.classList.add('wait'); wait.firstChild.append(h('span', { class: 'vx-dots' }, h('i'), h('i'), h('i')));
    try {
      const r = await api('/voice/talk', { method: 'POST', body: { text }, signal: AbortSignal.timeout(25000) });
      wait.classList.remove('wait'); clear(wait.firstChild).append(r.say);
      window.dispatchEvent(new CustomEvent('hm:changed'));
      if (r.saved?.some((x) => x.type === 'followup')) { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* not offered */ } }
      if (spoken || readAloud) voice.say(r.say);
    } catch (e) {
      wait.classList.remove('wait'); endConvo();
      clear(wait.firstChild).append(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'That took too long, so I stopped waiting. Please ask again.' : (e.message || 'Harbormaster could not answer just now.'));
    }
    busy = false; list.scrollTop = list.scrollHeight;
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (rec.state === 'recording' || rec.state === 'paused') { rec.stop(); return; }
    const t = input.value.trim(); input.value = ''; const sp = spokenTurn; spokenTurn = false; endConvo(); ask(t, { spoken: sp });
  });
  // a reminder Harbormaster spoke on the full screen shows here too
  const said = (e) => { if (el.isConnected) line('hm', e.detail); else window.removeEventListener('hm:said', said); };
  window.addEventListener('hm:said', said);
  mic.addEventListener('click', async () => {
    if (convo) { endConvo(); return; }
    if (rec.state === 'recording' || rec.state === 'paused') { rec.stop(); return; }
    if (rec.state !== 'idle') return;
    voice.stop();
    const t = await rec.start();
    input.value = t;
    // the words wait in the box: check them, then press Send (the reply is then read aloud)
    if (t) { spokenTurn = true; send.classList.add('ready'); input.focus(); }
  });
  getHello().then((g) => { line('hm', g.say); if (!g.ai) status.lastChild.textContent = 'Online, basic mode'; }).catch(() => line('hm', 'Hello. Ask me what needs attention, or tell me something to remember.'));
  return el;
}
