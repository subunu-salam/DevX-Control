// Harbormaster at your elbow: a small live chat that sits beside the Command center headline.
// Type or press the microphone; the answer appears here (and is spoken if you asked by voice).
// "Open" lifts the conversation into the full Harbormaster screen.
import { h, clear, icon } from './ui.js';
import { api } from './api.js';
import { hmMark } from './hm-mark.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const ASKS = ['What needs attention?', 'Brief me', 'What is coming up?'];

export function hmChat() {
  const list = h('ol', { class: 'hcc-log', 'aria-live': 'polite' });
  const input = h('input', { class: 'hcc-input', type: 'text', placeholder: 'Ask Harbormaster anything', 'aria-label': 'Ask Harbormaster', autocomplete: 'off' });
  const mic = h('button', { class: 'hcc-mic', type: 'button', 'aria-label': 'Talk to Harbormaster', title: 'Talk', hidden: SR ? null : '' }, icon('mic', 16));
  const send = h('button', { class: 'hcc-send', type: 'submit', 'aria-label': 'Send' }, icon('send', 15));
  const form = h('form', { class: 'hcc-form' }, mic, input, send);
  const status = h('small', { class: 'hcc-status' }, h('i'), 'Online');
  const chips = h('div', { class: 'hcc-chips' }, ASKS.map((q) => h('button', { type: 'button', class: 'hcc-chip', onclick: () => ask(q) }, q)));
  const openFull = h('button', { class: 'hcc-open', type: 'button', title: 'Open the full Harbormaster screen', onclick: () => document.querySelector('.vx-fab')?.click() }, icon('external', 13), h('span', {}, 'Open'));
  const el = h('aside', { class: 'hc-chat', 'aria-label': 'Harbormaster chat' },
    h('header', { class: 'hcc-head' }, h('span', { class: 'hcc-mark' }, hmMark()), h('div', { class: 'hcc-id' }, h('b', {}, 'Harbormaster'), status), openFull),
    list, chips, form);

  const line = (who, text) => {
    const li = h('li', { class: `hcc-msg ${who}` }, h('p', {}, text));
    list.append(li); while (list.children.length > 6) list.firstChild.remove();
    list.scrollTop = list.scrollHeight; return li;
  };
  let busy = false;
  async function ask(text, { spoken = false } = {}) {
    if (!text || busy) return;
    busy = true; line('me', text); chips.hidden = true;
    const wait = line('hm', ''); wait.classList.add('wait'); wait.firstChild.append(h('span', { class: 'vx-dots' }, h('i'), h('i'), h('i')));
    try {
      const r = await api('/voice/talk', { method: 'POST', body: { text } });
      wait.classList.remove('wait'); clear(wait.firstChild).append(r.say);
      if (spoken && 'speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(r.say); u.lang = 'en-IN'; speechSynthesis.cancel(); speechSynthesis.speak(u); }
    } catch (e) { wait.classList.remove('wait'); clear(wait.firstChild).append(e.message || 'Harbormaster could not answer just now.'); }
    busy = false; list.scrollTop = list.scrollHeight;
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); const t = input.value.trim(); input.value = ''; ask(t); });
  let rec = null;
  mic.addEventListener('click', () => {
    if (rec) { rec.abort(); return; }
    rec = new SR(); rec.lang = 'en-IN'; rec.interimResults = true;
    mic.classList.add('on'); input.placeholder = 'Listening';
    rec.onresult = (e) => { const r = e.results[e.results.length - 1]; input.value = r[0].transcript; if (r.isFinal) { const t = input.value.trim(); input.value = ''; ask(t, { spoken: true }); } };
    rec.onend = rec.onerror = () => { rec = null; mic.classList.remove('on'); input.placeholder = 'Ask Harbormaster anything'; };
    try { rec.start(); } catch { rec = null; mic.classList.remove('on'); }
  });
  api('/voice/hello').then((g) => { line('hm', g.say); if (!g.ai) status.lastChild.textContent = 'Online, basic mode'; }).catch(() => line('hm', 'Hello. Ask me what needs attention, or tell me something to remember.'));
  return el;
}
