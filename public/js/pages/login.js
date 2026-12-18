import { h } from '../ui.js';
import { api, setCsrf } from '../api.js';
import { flagMark } from '../nav.js';

/** Depth lines around a harbour, drawn once. Decoration only: it shows no data. */
function chart() {
  const line = (r) => { const p = []; for (let a = 0; a <= 360; a += 4) { const t = (a * Math.PI) / 180; const k = r * (1 + .09 * Math.sin(t * 3 + r / 130) + .05 * Math.sin(t * 5 + 1 + r / 90)); p.push(`${(420 + k * 1.15 * Math.cos(t)).toFixed(1)} ${(430 + k * Math.sin(t)).toFixed(1)}`); } return `M${p.join(' L')} Z`; };
  const flag = (x, y) => h('g', { transform: `translate(${x} ${y})` }, h('path', { class: 'pole', d: 'M0 0V-34' }), h('path', { class: 'cloth', d: 'M0 -34h24l-7.500 7.500 7.500 7.500H0z' }));
  return h('svg', { viewBox: '0 0 840 860', preserveAspectRatio: 'xMidYMid slice' }, [620, 500, 390, 285, 190].map((r, i) => h('path', { class: `depth d${5 - i}`, d: line(r) })), h('path', { class: 'land', d: line(104) }), flag(395, 440), flag(610, 330), flag(240, 560), flag(560, 620));
}

export function loginView({ onDone }) {
  const err = h('p', { class: 'err', role: 'alert', id: 'err' });
  const user = h('input', { class: 'field', id: 'user', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, value: (() => { try { return localStorage.getItem('dc-user') || ''; } catch { return ''; } })() });
  const pw = h('input', { class: 'field', id: 'pw', type: 'password', autocomplete: 'current-password', required: true, 'aria-describedby': 'err' });
  const code = h('input', { class: 'field mono', id: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '\\d{6}', placeholder: '123456' });
  const codeRow = h('label', { class: 'lbl', for: 'code', hidden: true }, 'Authenticator code', code);
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; btn.disabled = true; btn.textContent = 'Signing in';
      try {
        const r = await api('/session', { method: 'POST', body: { username: user.value, password: pw.value, code: code.value || undefined } });
        try { localStorage.setItem('dc-user', r.user); } catch { /* ignore */ }
        setCsrf(r.csrf); onDone();
      } catch (ex) {
        err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Sign in';
        if (/6-digit/.test(ex.message)) { codeRow.hidden = false; code.focus(); } else pw.select();
      }
    },
  },
    h('label', { class: 'lbl', for: 'user' }, 'Username', user),
    h('label', { class: 'lbl', for: 'pw' }, 'Password', pw),
    codeRow, err, btn);
  const el = h('div', { class: 'login' },
    h('div', { class: 'login-form' },
      h('div', { class: 'n-brand' }, flagMark(), h('span', {}, 'DevX Fleet')),
      h('h1', {}, 'Sign in'),
      h('p', { class: 'lede' }, 'See which projects are up, how fast they answer, and what changed.'),
      form),
    h('div', { class: 'login-chart', 'aria-hidden': 'true' }, chart()));
  queueMicrotask(() => (user.value ? pw : user).focus());
  return el;
}
