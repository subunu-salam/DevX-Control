// Harbormaster: the always-on watch. Who is on call, which projects wake people, and a log of every check.
import { h, clear, icon, fmt, toast, confirmDialog, actionBtn, copy } from '../ui.js';
import { api } from '../api.js';

const panel = (title, right, ...kids) => h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, title), h('span', { class: 'grow' }), right || ''), h('div', { class: 'hm-body' }, ...kids));
const LOG_ICON = { alert: 'alert', repeat: 'bell', ack: 'check', recovered: 'shieldcheck', blip: 'activity', watch: 'radar', test: 'bolt' };

export function harbormasterPage(ctx) {
  ctx.crumbs([{ label: 'Harbor' }, { label: 'Harbormaster' }]);
  const top = h('section', { class: 'hm-top' }); const crew = h('div'); const people = h('div'); const rules = h('div'); const outside = h('div'); const log = h('ol', { class: 'hm-log' }); const sends = h('div');
  const el = h('div', { class: 'stack hm' },
    h('header', { class: 'page-head' }, h('div', {}, h('div', { class: 'hud-eyebrow' }, 'Always-on watch'), h('h1', {}, 'Harbormaster'), h('p', { class: 'lede' }, 'Checks every live project around the clock, even when nobody has Harbor open. When one goes down it looks again to be sure, then sends the on-call list a WhatsApp message with the likely cause. Critical projects repeat until someone taps "I am on it".'))),
    top,
    h('div', { class: 'hm-cols' },
      panel('On call', null, people),
      panel('Who gets woken, and how often', null, rules)),
    panel('Team chat on Telegram', null, crew),
    panel('Outside watch', h('a', { class: 'btn sm', href: 'https://github.com/new', target: '_blank', rel: 'noopener noreferrer' }, 'New GitHub repo', icon('external', 12)), outside),
    h('div', { class: 'hm-cols' }, panel('Watch log', null, log), panel('WhatsApp deliveries', null, sends)));

  let v = null;
  let t = null;
  async function load() { try { [v, t] = await Promise.all([api('/harbor/master'), api('/harbor/teamchat').catch(() => null)]); paint(); paintCrew(); } catch (e) { clear(top).append(h('div', { class: 'banner bad' }, e.message)); } }

  function paint() {
    const age = v.beat ? Date.now() - v.beat.t : null;
    clear(top).append(h('div', { class: `hm-state ${v.watching ? 'on' : 'off'}` },
      h('div', { class: 'hm-lamp' }, h('i')),
      h('div', {}, h('h2', {}, v.watching ? 'Watching every project' : v.beat ? 'The outside watch has stopped' : 'Not watching from outside yet'),
        h('p', {}, v.watching ? `Last outside check ${fmt.ago(v.beat.t)} from ${v.beat.source}. ${v.projects.length} live projects, ${v.contacts.filter((c) => c.on).length} people on call.`
          : v.beat ? `No check has come in for ${fmt.dur(age)}. Alerts only go out while Harbor is open until the GitHub watch runs again.` : 'Harbor only checks while someone has it open. Set up the GitHub watch below so it checks every 5 minutes.')),
      h('div', { class: 'hm-actions' }, actionBtn({ ic: 'bolt', label: 'Send a test WhatsApp', onClick: async () => { try { const r = await api('/harbor/master/test', { method: 'POST' }); toast(r.to ? `Sent to ${r.ok} of ${r.to}` : 'Add someone on call first', r.ok ? 'ok' : 'bad'); load(); } catch (e) { toast(e.message, 'bad'); } } }))),
      ...v.open.map((o) => h('div', { class: 'hm-open' }, icon('alert', 18), h('div', {}, h('b', {}, `${o.name} is down`), h('span', {}, o.count ? `Alerted ${fmt.ago(o.first)}, ${o.count} WhatsApp round${o.count === 1 ? '' : 's'} sent. ${o.acked ? `${o.acked.by} is on it.` : o.critical ? 'Repeats until someone acknowledges.' : ''}` : `Down since ${fmt.ago(o.first)}. Nobody is on call, so no WhatsApp was sent.`)),
        o.acked ? h('span', { class: 'chip ok' }, `${o.acked.by} on it`) : actionBtn({ ic: 'check', label: 'I am on it', cls: 'primary', sm: true, onClick: async () => { try { await api(`/harbor/master/ack/${encodeURIComponent(o.id)}`, { method: 'POST' }); toast('Marked as yours. Reminders stopped.', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); } } }))));

    // on call
    const name = h('input', { class: 'field', placeholder: 'Name, for example Priyanshi', autocomplete: 'off' });
    const phone = h('input', { class: 'field', type: 'tel', placeholder: '+91 98765 43210', autocomplete: 'off' });
    const key = h('input', { class: 'field', type: 'password', placeholder: 'CallMeBot key', autocomplete: 'off' });
    const add = actionBtn({ ic: 'plus', label: 'Add to on call', cls: 'primary', onClick: async () => { try { await api('/harbor/master/contacts', { method: 'POST', body: { name: name.value, phone: phone.value, apikey: key.value } }); toast(`${name.value} added`, 'ok'); load(); } catch (e) { toast(e.message, 'bad'); } } });
    clear(people).append(
      v.contacts.length ? h('ul', { class: 'hm-people' }, ...v.contacts.map((c) => h('li', { class: c.on ? '' : 'off' },
        h('span', { class: 'hm-av' }, c.name.slice(0, 1).toUpperCase()), h('div', {}, h('b', {}, c.name), h('span', { class: 'mono muted small' }, c.phone)),
        h('label', { class: 'hm-switch', title: c.on ? 'On call' : 'Off call' }, h('input', { type: 'checkbox', checked: c.on, onchange: async (e) => { await api(`/harbor/master/contacts/${c.id}`, { method: 'PATCH', body: { on: e.target.checked } }); load(); } }), h('span', {}, c.on ? 'On call' : 'Off')),
        h('button', { class: 'btn sm icon ghost danger', type: 'button', title: `Remove ${c.name}`, 'aria-label': `Remove ${c.name}`, onclick: async () => { if (await confirmDialog({ title: `Remove ${c.name}?`, body: 'They will stop getting alerts. Their CallMeBot key is deleted from Harbor.', confirm: 'Remove', danger: true })) { await api(`/harbor/master/contacts/${c.id}`, { method: 'DELETE' }); load(); } } }, icon('trash', 15)))))
        : h('p', { class: 'muted' }, 'Nobody is on call yet, so outages are only logged.'),
      h('div', { class: 'hm-add' }, h('label', { class: 'lbl' }, 'Name', name), h('label', { class: 'lbl' }, 'WhatsApp number with country code', phone), h('label', { class: 'lbl' }, 'CallMeBot key', key), h('div', { class: 'hm-add-go' }, add)),
      h('details', { class: 'hm-how' }, h('summary', {}, 'How each person gets their free CallMeBot key (2 minutes)'),
        h('ol', {}, h('li', {}, 'Open ', h('a', { href: 'https://www.callmebot.com/blog/free-api-whatsapp-messages/', target: '_blank', rel: 'noopener noreferrer' }, 'CallMeBot\'s WhatsApp page'), ' and save the bot number it shows to your phone contacts.'),
          h('li', {}, 'From your own WhatsApp, send it: ', h('code', {}, 'I allow callmebot to send me messages')), h('li', {}, 'It replies with your key. Paste the key here with your number.'),
          h('li', {}, 'Press "Send a test WhatsApp" above. Each person links their own number; the key only works for that number.'))));

    // rules
    const crit = new Set(v.rules.critical);
    const every = h('input', { class: 'field sm', type: 'number', min: 3, max: 60, value: v.rules.repeatMin, 'aria-label': 'Minutes between reminders' });
    const most = h('input', { class: 'field sm', type: 'number', min: 0, max: 10, value: v.rules.maxRepeats, 'aria-label': 'Most reminders' });
    const confirmIn = h('input', { class: 'field sm', type: 'number', min: 0, max: 60, value: v.rules.confirmSec, 'aria-label': 'Seconds before the second look' });
    clear(rules).append(
      h('p', { class: 'muted small' }, 'Every outage sends one WhatsApp to everyone on call. Critical projects keep reminding until someone taps the link in the message or the project recovers.'),
      h('ul', { class: 'hm-crit' }, ...v.projects.map((p) => h('li', {}, h('label', {}, h('input', { type: 'checkbox', checked: crit.has(p.id), onchange: (e) => { if (e.target.checked) crit.add(p.id); else crit.delete(p.id); } }), h('span', { class: 'hm-dot', dataset: { s: p.status } }), h('span', {}, p.name)), crit.has(p.id) ? h('span', { class: 'chip warn' }, 'Critical') : ''))),
      h('div', { class: 'hm-nums' },
        h('label', { class: 'lbl' }, 'Remind every', h('span', { class: 'hm-unit' }, every, 'minutes')),
        h('label', { class: 'lbl' }, 'At most', h('span', { class: 'hm-unit' }, most, 'reminders')),
        h('label', { class: 'lbl' }, 'Second look after', h('span', { class: 'hm-unit' }, confirmIn, 'seconds'))),
      h('div', { class: 'row' }, actionBtn({ ic: 'check', label: 'Save rules', cls: 'primary', onClick: async () => { try { await api('/harbor/master/rules', { method: 'PUT', body: { critical: [...crit], repeatMin: every.value, maxRepeats: most.value, confirmSec: confirmIn.value } }); toast('Rules saved', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); } } })),
      !v.ackLinks ? h('p', { class: 'muted small' }, 'Acknowledge links appear in messages after the first outside check or the first save here.') : '');

    // outside watch
    clear(outside).append(h('div', { class: 'hm-steps' },
      h('div', { class: `hm-step ${v.watching ? 'done' : ''}` }, h('b', {}, '1'), h('div', {}, h('strong', {}, 'Create a small public repo called harbor-watch'), h('p', {}, 'It holds only the schedule file, no code, so GitHub runs it free every 5 minutes. Your Harbor code can stay private.'))),
      h('div', { class: `hm-step ${v.watching ? 'done' : ''}` }, h('b', {}, '2'), h('div', {}, h('strong', {}, 'Add the watch file and two secrets'), h('p', {}, 'Upload ', h('code', {}, '.github/workflows/watch.yml'), '. Under Settings, Secrets and variables, Actions, add ', h('code', {}, 'CRON_SECRET'), ' (same value as on Vercel) and ', h('code', {}, 'WA_CONTACTS'), ' (one line per person: number then key). WA_CONTACTS is only used if Harbor itself stops answering.'))),
      h('div', { class: `hm-step ${v.watching ? 'done' : ''}` }, h('b', {}, '3'), h('div', {}, h('strong', {}, 'Run it once'), h('p', {}, 'Actions tab, Harbor watch, Run workflow. This page turns green within a minute.')))));

    // log and deliveries
    clear(log).append(...(v.log.length ? v.log.slice(0, 60).map((x) => h('li', { dataset: { k: x.kind, l: x.level || '' } }, h('span', { class: 'hm-li' }, icon(LOG_ICON[x.kind] || 'activity', 14)), h('time', { title: new Date(x.t).toLocaleString() }, fmt.ago(x.t)), h('span', {}, x.msg))) : [h('li', { class: 'none' }, h('span', {}, 'Nothing yet. The first outside check will appear here.'))]));
    clear(sends).append(v.sent.length ? h('ul', { class: 'hm-sends' }, ...v.sent.map((x) => h('li', {}, h('span', { class: `chip ${x.ok ? 'ok' : 'bad'}` }, x.ok ? 'Delivered' : `Failed${x.status ? ` (${x.status})` : ''}`), h('b', {}, x.to), h('time', {}, fmt.ago(x.t))))) : h('p', { class: 'muted small' }, 'No WhatsApp messages sent yet.'));
  }
  function paintCrew() {
    if (!t) { clear(crew).append(h('p', { class: 'muted small' }, 'Team chat is not available.')); return; }
    const step = (n, done, title, ...body) => h('div', { class: `hm-step ${done ? 'done' : ''}` }, h('b', {}, done ? icon('check', 14) : String(n)), h('div', {}, h('strong', {}, title), ...body));
    const tok = h('input', { class: 'field', type: 'password', autocomplete: 'off', placeholder: t.token ? 'Saved. Paste a new one to replace it' : '123456789:AA... from @BotFather' });
    const saveTok = actionBtn({ ic: 'check', label: 'Save token', sm: true, onClick: async () => { if (!tok.value) return; try { await api('/harbor/channels', { method: 'PUT', body: { telegramToken: tok.value } }); tok.value = ''; toast('Bot token saved', 'ok'); load(); } catch (e) { toast(e.message, 'bad'); } } });
    const connect = actionBtn({ ic: 'bolt', label: t.connected ? 'Reconnect' : 'Connect the bot', cls: 'primary', sm: true, disabled: !t.token, onClick: async () => { try { t = await api('/harbor/teamchat/connect', { method: 'POST' }); toast(`Connected @${t.bot}`, 'ok'); paintCrew(); } catch (e) { toast(e.message, 'bad'); } } });
    const code = t.linkCode ? `/link ${t.linkCode}` : null;
    clear(crew).append(
      h('p', { class: 'muted small' }, 'Harbor joins your team group as a member. Each outage becomes its own thread with the likely cause and an "I\'m on it" button, recoveries come with a short write-up, and anyone can ask /status, /incidents, /briefing or /oncall. Free, no extra server.'),
      t.chat ? h('div', { class: 'hm-linked' }, h('span', { class: 'hm-lamp sm' }, h('i')), h('div', {}, h('b', {}, `Linked to ${t.chat.title}`), h('span', { class: 'muted small' }, `@${t.bot} posts outages, recoveries, the morning briefing and waiting reviews there.${t.ai ? ' Questions go to the AI model.' : ' Connect an AI model to let it answer free questions too.'}`)),
        h('div', { class: 'row' }, actionBtn({ ic: 'bolt', label: 'Send a test', sm: true, onClick: async () => { try { await api('/harbor/teamchat/test', { method: 'POST' }); toast('Sent to the group', 'ok'); } catch (e) { toast(e.message, 'bad'); } } }),
          actionBtn({ ic: 'x', label: 'Disconnect', sm: true, cls: 'danger', onClick: async () => { if (await confirmDialog({ title: 'Disconnect the team chat?', body: 'Harbor stops posting to the group and ignores its messages. WhatsApp alerts keep working.', confirm: 'Disconnect', danger: true })) { t = await api('/harbor/teamchat', { method: 'DELETE' }); paintCrew(); } } })))
        : h('div', { class: 'hm-steps' },
          step(1, t.token, 'Create the bot', h('p', {}, 'In Telegram, open ', h('a', { href: 'https://t.me/BotFather', target: '_blank', rel: 'noopener noreferrer' }, '@BotFather'), ', send /newbot, pick a name such as DevX Harbor, and paste the token here.'), h('div', { class: 'hm-tok' }, tok, saveTok)),
          step(2, t.connected, 'Connect it to Harbor', h('p', {}, 'Harbor tells Telegram where to deliver the group\'s messages.'), connect),
          step(3, false, 'Link your team group', h('p', {}, 'Add the bot to the group, then send this message there:'), code ? h('div', { class: 'hm-code' }, h('code', {}, code), h('button', { class: 'btn sm', type: 'button', onclick: () => copy(code, 'Copied') }, icon('copy', 14), 'Copy')) : h('p', { class: 'muted small' }, 'The code appears after step 2.'))),
      h('details', { class: 'hm-how' }, h('summary', {}, 'What the team can type in the group'), h('ol', {}, h('li', {}, h('code', {}, '/status'), ' or ', h('code', {}, '/status localink'), ': how projects are doing'), h('li', {}, h('code', {}, '/incidents'), ': open and recent outages'), h('li', {}, h('code', {}, '/briefing'), ': today\'s summary'), h('li', {}, h('code', {}, '/ack'), ': take the open outage (stops WhatsApp reminders and tells the others)'), h('li', {}, h('code', {}, '/oncall'), ': who gets woken'), h('li', {}, 'Mention the bot with a question, for example "@devx_harbor_bot why is LocaLink down?"'))));
  }
  load(); const timer = setInterval(load, 30000);
  return { el, title: 'Harbormaster', destroy() { clearInterval(timer); } };
}
