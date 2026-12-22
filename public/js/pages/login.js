// The way in: a bridge console standing in front of the live harbour. The console is layered in depth, rises into
// place, tilts with the pointer, and on sign-in swings away as the camera sails into the port.
import { h, flagMark } from '../ui.js';
import { api, setCsrf } from '../api.js';
import { getStage } from '../stage.js';
import { position } from '../lib/fleetscale.js';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function loginView({ demo, onDone }) {
  const err = h('p', { class: 'gate-err', role: 'alert', id: 'err' });
  const user = h('input', { class: 'field', id: 'user', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, value: (() => { try { return localStorage.getItem('dc-user') || ''; } catch { return ''; } })() });
  const pw = h('input', { class: 'field', id: 'pw', type: 'password', autocomplete: 'current-password', required: true, 'aria-describedby': 'err' });
  const code = h('input', { class: 'field', id: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '\\d{6}', placeholder: '123456' });
  const codeRow = h('label', { class: 'gate-lbl', for: 'code', hidden: true }, h('span', {}, 'Authenticator code'), code);
  const btn = h('button', { class: 'gate-go', type: 'submit' }, h('span', {}, 'Sign in to the bridge'));
  const clock = h('time', { class: 'gate-clock' });
  const tick = () => { clock.textContent = `${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST`; };
  tick(); const ticker = setInterval(tick, 20000);

  const gate = h('div', { class: 'gate' },
    h('div', { class: 'gate-face' }), h('div', { class: 'gate-sheen' }),
    h('div', { class: 'gate-in' },
      h('div', { class: 'gate-top' }, h('span', { class: 'gate-mark' }, flagMark()), h('div', { class: 'gate-port' }, h('b', {}, 'Port of DevX'), h('span', {}, '12°58′ N  77°35′ E')), clock),
      h('h1', { class: 'gate-title' }, 'DevX Harbor'),
      h('p', { class: 'gate-lede' }, demo ? 'Every DevX project, watched from one bridge. Sign in to see yours.' : 'Every platform you run, watched from one bridge.'),
      h('form', { class: 'gate-form', onsubmit: submit },
        h('label', { class: 'gate-lbl', for: 'user' }, h('span', {}, 'Username'), user),
        h('label', { class: 'gate-lbl', for: 'pw' }, h('span', {}, 'Password'), pw),
        codeRow, err, btn),
      h('p', { class: 'gate-foot' }, h('i'), 'Harbormaster keeps watch around the clock.')));
  const caption = h('aside', { class: 'gate-caption' }, h('b', {}, 'Live harbour'), h('span', {}, 'Each ship is a project. The further from the berth, the slower it answers. A ship showing two red lights is down.'));
  const bg = h('div', { class: 'scene-bg', 'aria-hidden': 'true' });
  const el = h('div', { class: 'login gate-wrap' }, bg, h('div', { class: 'gate-stage' }, gate), caption);

  // tilt with the pointer: small, smoothed, and only while it is moving
  let tx = 0, ty = 0, rx = 0, ry = 0, raf = 0;
  const loop = () => {
    rx += (ty - rx) * 0.12; ry += (tx - ry) * 0.12;
    gate.style.setProperty('--rx', `${(-rx * 6).toFixed(2)}deg`); gate.style.setProperty('--ry', `${(ry * 8).toFixed(2)}deg`);
    gate.style.setProperty('--mx', `${(50 + ry * 40).toFixed(1)}%`); gate.style.setProperty('--my', `${(30 + rx * 40).toFixed(1)}%`);
    raf = Math.abs(tx - ry) + Math.abs(ty - rx) > 0.002 ? requestAnimationFrame(loop) : 0;
  };
  el.addEventListener('pointermove', (e) => {
    if (still() || e.pointerType === 'touch') return; const b = gate.getBoundingClientRect();
    tx = Math.max(-1, Math.min(1, (e.clientX - (b.left + b.width / 2)) / (innerWidth / 2))); ty = Math.max(-1, Math.min(1, (e.clientY - (b.top + b.height / 2)) / (innerHeight / 2)));
    if (!raf) raf = requestAnimationFrame(loop);
  });
  el.addEventListener('pointerleave', () => { tx = 0; ty = 0; if (!raf) raf = requestAnimationFrame(loop); });

  async function submit(e) {
    e.preventDefault(); err.textContent = ''; btn.disabled = true; btn.firstChild.textContent = 'Checking...'; gate.classList.remove('shake');
    try {
      const r = await api('/session', { method: 'POST', body: { username: user.value, password: pw.value, code: code.value || undefined } });
      try { localStorage.setItem('dc-user', r.user); } catch { /* ignore */ }
      setCsrf(r.csrf); clearInterval(ticker);
      // the console swings back and the camera sails into the port, then the bridge opens
      btn.firstChild.textContent = 'Welcome aboard'; el.classList.add('leaving'); stage.show('home');
      setTimeout(onDone, still() ? 0 : 900);
    } catch (ex) {
      err.textContent = ex.message; btn.disabled = false; btn.firstChild.textContent = 'Sign in to the bridge';
      void gate.offsetWidth; gate.classList.add('shake');
      if (/6-digit/.test(ex.message)) { codeRow.hidden = false; code.focus(); } else pw.select();
    }
  }

  const stage = getStage(); bg.append(stage.el); stage.show('login');
  stage.fleet([1300, 260, 150, 700, 420, 2600].map((ms, i) => ({ id: `guest-${i}`, quiet: true, status: i === 5 ? 'down' : 'healthy', ms })), position);
  queueMicrotask(() => (user.value ? pw : user).focus());
  return el;
}
