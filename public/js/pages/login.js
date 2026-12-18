import { h } from '../ui.js';
import { api, setCsrf } from '../api.js';
import { flagMark } from '../nav.js';
import { getStage } from '../stage.js';
import { position } from '../lib/fleetscale.js';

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
  const stage = getStage(); stage.fill(null); stage.show('login');
  stage.fleet([1300, 260, 150, 700, 420].map((ms, i) => ({ id: `guest-${i}`, quiet: true, status: 'healthy', ms })), position);
  const el = h('div', { class: 'login' }, stage.el,
    h('div', { class: 'login-form' },
      h('div', { class: 'n-brand' }, flagMark(), h('span', {}, 'DevX Fleet')),
      h('h1', {}, 'Sign in'),
      h('p', { class: 'lede' }, 'See which projects are up, how fast they answer, and what changed.'),
      form));
  queueMicrotask(() => (user.value ? pw : user).focus());
  return el;
}
