// Memory: what Harbormaster remembers for the team, in two parts (development and business),
// plus the people it knows, what is coming up, and how it recognises your own GitHub changes.
import { h, clear, icon, fmt, toast, actionBtn, confirmDialog } from '../ui.js';
import { api } from '../api.js';

const head = (eyebrow, title, lede, ...right) => h('header', { class: 'page-head' }, h('div', {}, h('div', { class: 'hud-eyebrow' }, eyebrow), h('h1', {}, title), h('p', { class: 'lede' }, lede)), right.length ? h('div', { class: 'row' }, ...right) : null);
const TABS = [
  { id: 'biz', label: 'Business', note: 'Meetings, founders, clients and decisions' },
  { id: 'dev', label: 'Development', note: 'Architecture, commits and deployments' },
  { id: 'people', label: 'People', note: 'Who is who, for meeting mode' },
  { id: 'up', label: 'Coming up', note: 'Meetings and calls Harbormaster will ask about' },
  { id: 'you', label: 'You', note: 'Your name and how your own changes are recognised' },
];
const STATE = { open: 'Coming up', done: 'Happened', missed: 'Did not happen' };

export function memoryPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Memory' }]);
  let tab = 'biz', data = null;
  const tabs = h('div', { class: 'mem-tabs', role: 'tablist' });
  const body = h('div', { class: 'mem-body' }, h('div', { class: 'skeleton', style: { height: '160px' } }));
  const banner = h('div', { class: 'mem-banner', hidden: '' });

  const del = (kind, item, what) => h('button', { class: 'mem-del', type: 'button', 'aria-label': `Forget ${what}`, title: 'Forget', onclick: async () => {
    if (!(await confirmDialog({ title: 'Forget this?', body: what, confirm: 'Forget', danger: true }))) return;
    try { await api(`/memory/${kind}/${item.id}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'bad'); }
  } }, icon('x', 16));
  const who = (by) => h('small', { class: 'mem-by' }, `${by ? by[0].toUpperCase() + by.slice(1) : 'Someone'}`);

  function notes(kind) {
    const text = h('textarea', { class: 'field', rows: 2, maxlength: 600, placeholder: kind === 'dev' ? 'For example: Elister now runs on Render with its own MongoDB database' : 'For example: Elister founders want the clinic dashboard by January' });
    const add = actionBtn({ ic: 'plus', label: 'Remember', cls: 'primary', onClick: async () => {
      if (!text.value.trim()) return; try { await api('/memory/note', { method: 'POST', body: { kind, text: text.value } }); text.value = ''; load(); } catch (e) { toast(e.message, 'bad'); }
    } });
    const list = data.notes.filter((n) => n.kind === kind);
    return h('div', { class: 'stack' }, h('div', { class: 'mem-add' }, text, add),
      list.length ? h('ol', { class: 'mem-list' }, list.map((n) => h('li', {}, h('div', {}, h('p', {}, n.text), h('div', { class: 'mem-meta' }, n.project && h('span', { class: 'chip' }, n.project), who(n.by), h('small', {}, fmt.ago(n.at)))), del('note', n, n.text))))
        : h('div', { class: 'empty' }, h('b', {}, 'Nothing yet'), h('p', { class: 'muted' }, 'Tell Harbormaster, or write it here. Anything you say starting with "remember" is saved too.')));
  }
  function people() {
    const name = h('input', { class: 'field', placeholder: 'Name', maxlength: 60 });
    const role = h('input', { class: 'field', placeholder: 'Role, e.g. co-founder', maxlength: 60 });
    const org = h('input', { class: 'field', placeholder: 'Company or project', maxlength: 80 });
    const add = actionBtn({ ic: 'plus', label: 'Add person', cls: 'primary', onClick: async () => {
      if (!name.value.trim()) return; try { await api('/memory/person', { method: 'POST', body: { name: name.value, role: role.value, org: org.value } }); name.value = role.value = org.value = ''; load(); } catch (e) { toast(e.message, 'bad'); }
    } });
    return h('div', { class: 'stack' }, h('div', { class: 'mem-add three' }, name, role, org, add),
      data.people.length ? h('div', { class: 'mem-people' }, data.people.map((p) => h('div', { class: 'mem-person' }, h('span', { class: 'mem-initial', 'aria-hidden': 'true' }, p.name.slice(0, 1)), h('div', {}, h('b', {}, p.name), h('p', {}, [p.role, p.org].filter(Boolean).join(', ') || 'No role yet'), p.note && h('small', {}, p.note)), del('person', p, p.name))))
        : h('div', { class: 'empty' }, h('b', {}, 'No people yet'), h('p', { class: 'muted' }, 'Say "Salim is the co-founder of Elister" and Harbormaster will greet him by name in meetings.')));
  }
  function upcoming() {
    const what = h('input', { class: 'field', placeholder: 'What, e.g. the meeting with the Elister team', maxlength: 200 });
    const when = h('input', { class: 'field', type: 'date', 'aria-label': 'When' });
    const add = actionBtn({ ic: 'plus', label: 'Add', cls: 'primary', onClick: async () => {
      if (!what.value.trim() || !when.value) return toast('Give what and when', 'bad');
      try { await api('/memory/followup', { method: 'POST', body: { text: what.value, due: when.value } }); what.value = ''; load(); } catch (e) { toast(e.message, 'bad'); }
    } });
    const mine = data.followups.filter((f) => f.by === data.me.user);
    return h('div', { class: 'stack' }, h('div', { class: 'mem-add two' }, what, when, add),
      mine.length ? h('ol', { class: 'mem-list' }, mine.map((f) => h('li', { dataset: { state: f.state } }, h('div', {}, h('p', {}, f.text), h('div', { class: 'mem-meta' }, h('span', { class: `chip ${f.state === 'done' ? 'ok' : f.state === 'missed' ? 'bad' : ''}` }, STATE[f.state] || f.state), h('small', {}, f.due), f.project && h('span', { class: 'chip' }, f.project))), del('followup', f, f.text))))
        : h('div', { class: 'empty' }, h('b', {}, 'Nothing coming up'), h('p', { class: 'muted' }, 'Tell Harbormaster "I have a meeting with the Elister team tomorrow" and it will ask you how it went.')));
  }
  function you() {
    const display = h('input', { class: 'field', value: data.me.display || '', placeholder: 'How Harbormaster greets you', maxlength: 40 });
    const git = h('input', { class: 'field mono', value: data.me.git.join(', '), placeholder: 'GitHub username, git author names' });
    const save = actionBtn({ ic: 'check', label: 'Save', cls: 'primary', onClick: async () => {
      try { await api('/memory/profile', { method: 'PUT', body: { display: display.value, git: git.value } }); toast('Saved', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); }
    } });
    return h('div', { class: 'stack mem-you' },
      h('label', { class: 'mem-field' }, h('span', {}, 'Your name'), display),
      h('label', { class: 'mem-field' }, h('span', {}, 'Your GitHub names'), git, h('small', { class: 'muted' }, 'Commits by these names are yours, so Harbormaster tells the rest of the team about them and does not repeat them to you. Separate several with commas.')),
      h('div', { class: 'row' }, save));
  }

  function paint() {
    if (!data) return;
    clear(tabs).append(...TABS.map((t) => { const n = t.id === 'people' ? data.people.length : t.id === 'up' ? data.followups.filter((f) => f.state === 'open' && f.by === data.me.user).length : t.id === 'you' ? null : data.notes.filter((x) => x.kind === t.id).length;
      return h('button', { class: 'mem-tab', role: 'tab', 'aria-selected': String(tab === t.id), type: 'button', onclick: () => { tab = t.id; paint(); } }, h('b', {}, t.label), n != null && h('span', {}, String(n)), h('small', {}, t.note)); }));
    banner.hidden = !data.meeting;
    if (data.meeting) clear(banner).append(h('i'), h('span', {}, `Meeting mode is on${data.meeting.project ? ` for ${data.meeting.project}` : ''}${data.meeting.present?.length ? `, with ${data.meeting.present.join(', ')}` : ''}.`), actionBtn({ ic: 'x', label: 'End meeting', sm: true, onClick: async () => { await api('/memory/meeting/end', { method: 'POST' }); load(); } }));
    clear(body).append(tab === 'people' ? people() : tab === 'up' ? upcoming() : tab === 'you' ? you() : notes(tab));
  }
  async function load() { try { data = await api('/memory'); paint(); } catch (e) { clear(body).append(h('div', { class: 'banner bad' }, icon('alert'), h('span', {}, e.message))); } }
  load();
  const talk = actionBtn({ ic: 'mic', label: 'Talk to Harbormaster', cls: 'primary', onClick: () => ctx.state.assistant?.open?.() });
  return { el: h('div', { class: 'stack mem-page' }, head('The team\'s memory', 'Memory', 'What Harbormaster remembers and greets you with. Tell it by voice, or add here. Everyone on the team shares this memory.', talk), banner, tabs, body) };
}
