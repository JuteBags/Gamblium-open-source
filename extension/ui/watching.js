// The watched pages on Repeat (repeat.js): the page watcher's list (../watch.js, background.js watch*). Each watch with what
// changed last (the old words struck, the new ones green), how often it is checked, Check now,
// Pause and Remove. Opened from a change's notification (with #<id>), the command bar or the menu.
import { $, send, el, say } from './page.js';
import { fmtAgo } from './pages-logic.js';
import { WATCH_EVERY } from '../watch.js';
import { webAddress } from '../webaddress.js';

let tell = () => {};
/** Calls back with how many pages are watched and how many changed since the last look. */
export const onWatches = (fn) => { tell = fn; };

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = webAddress($('addUrl').value);
  if (!url) return say($('said'), 'bad', 'That is not a web address. Try one like example.com/news.');
  const b = $('addBtn');
  b.disabled = true;
  b.textContent = 'Reading it…';
  const r = await send({ type: 'watch-add', url, every: Number($('addEvery').value) });
  b.disabled = false;
  b.textContent = 'Watch';
  if (r?.ok === false) return say($('said'), 'bad', `Not watched: ${r.error || 'the page could not be read'}.`);
  $('addUrl').value = '';
  say($('said'), 'ok', r?.already ? 'You watch that page already.' : 'Watching. You get a notification when it changes, while Gamblium is open.');
  load();
});

const focus = location.hash.slice(1);

function card(w, now) {
  const head = el('div', { className: 'whead' }, [
    el('a', { href: w.url, target: '_blank', rel: 'noopener', className: 'wlabel', textContent: w.label }),
    ...(w.unseen ? [el('span', { className: 'pill t-done', textContent: 'Changed' })] : []),
    ...(w.paused ? [el('span', { className: 'pill', textContent: 'Paused' })] : []),
  ]);
  const where = el('p', { className: 'wurl', textContent: (w.url.replace(/^https?:\/\/(www\.)?/, '') + (w.selector ? '  ·  one part of the page' : '')) });
  const status = w.error
    ? el('p', { className: 'werr', textContent: `Last check failed: ${w.error}` })
    : el('p', { className: 'wmeta', textContent: [w.checkedAt ? `Checked ${fmtAgo(w.checkedAt, now)}` : 'Not checked yet', w.changedAt ? `changed ${fmtAgo(w.changedAt, now)}` : 'no change seen yet'].join(' · ') });
  const change = w.change ? el('p', { className: 'wchange' }, [el('del', { textContent: w.change.before || '(nothing)' }), el('span', { className: 'arrow', textContent: ' → ' }), el('ins', { textContent: w.change.after || '(nothing)' })]) : null;
  const every = el('select', { ariaLabel: 'How often' }, WATCH_EVERY.map((e) => el('option', { value: String(e.min), textContent: e.label, selected: e.min === w.every })));
  // Any other rate: "Every … minutes" opens a box for the number.
  if (!WATCH_EVERY.some((e) => e.min === w.every)) every.append(el('option', { value: String(w.every), textContent: `Every ${w.every} minutes`, selected: true }));
  every.append(el('option', { value: 'own', textContent: 'Other…' }));
  const set = (n) => send({ type: 'watch-set', id: w.id, every: n }).then(load);
  every.addEventListener('change', () => {
    if (every.value !== 'own') return void set(Number(every.value));
    const n = el('input', { type: 'number', min: '1', max: '10080', value: String(w.every), ariaLabel: 'Minutes between checks', className: 'num' });
    const form = el('form', { className: 'wown' }, [el('span', { textContent: 'Every' }), n, el('span', { textContent: 'minutes' }), el('button', { type: 'submit', className: 'primary', textContent: 'Set' })]);
    form.addEventListener('submit', (e) => { e.preventDefault(); set(Number(n.value)); });
    every.replaceWith(form);
    n.select();
  });
  const btn = (text, fn, cls = 'quiet') => Object.assign(el('button', { type: 'button', className: cls, textContent: text }), { onclick: fn });
  const acts = el('div', { className: 'wacts' }, [
    every,
    btn('Check now', async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; await send({ type: 'watch-check', id: w.id }); load(); }),
    btn(w.paused ? 'Resume' : 'Pause', () => send({ type: 'watch-set', id: w.id, paused: !w.paused }).then(load)),
    btn('Remove', () => send({ type: 'watch-remove', id: w.id }).then(load), 'quiet ending'),
  ]);
  return el('li', { className: 'watch' + (w.id === focus ? ' focus' : ''), id: 'w-' + w.id }, [head, where, status, ...(change ? [change] : []), acts]);
}

let told = null;
let seeing = null;
async function load() {
  const r = await send({ type: 'watch-list' });
  const ws = (r && r.watches) || [];
  const now = Date.now();
  $('watchPanel').hidden = !ws.length;
  const changed = ws.filter((w) => w.unseen).length;
  if (changed || !told) tell(ws.length, changed); // marking them seen draws this again: what changed stays said
  else tell(ws.length, told.changed);
  told = { changed: Math.max(changed, told?.changed ?? 0) };
  $('watches').replaceChildren(...[...ws].sort((a, b) => (b.changedAt || 0) - (a.changedAt || 0)).map((w) => card(w, now)));
  if (focus) document.getElementById('w-' + focus)?.scrollIntoView({ block: 'center' });
  // Seen once the page has been in view a moment. Not at once: opened from a notification it loads
  // twice (ui/address.js moves it to its clean address), and the first load would use the news up.
  clearTimeout(seeing);
  const fresh = ws.filter((x) => x.unseen);
  if (fresh.length) seeing = setTimeout(() => {
    if (document.visibilityState !== 'visible') return document.addEventListener('visibilitychange', load, { once: true });
    for (const w of fresh) send({ type: 'watch-set', id: w.id, seen: true });
  }, 1500);
}
load();
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.watches) setTimeout(load, 300); });
