// Watching: the page watcher's list (../watch.js, background.js watch*). Each watch with what
// changed last (the old words struck, the new ones green), how often it is checked, Check now,
// Pause and Remove. Opened from a change's notification (with #<id>), the command bar or the menu.
import { $, send, el } from './page.js';
import { fmtAgo } from './pages-logic.js';
import { WATCH_EVERY } from '../watch.js';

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
  every.addEventListener('change', () => send({ type: 'watch-set', id: w.id, every: Number(every.value) }).then(load));
  const btn = (text, fn, cls = 'quiet') => Object.assign(el('button', { type: 'button', className: cls, textContent: text }), { onclick: fn });
  const acts = el('div', { className: 'wacts' }, [
    every,
    btn('Check now', async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; await send({ type: 'watch-check', id: w.id }); load(); }),
    btn(w.paused ? 'Resume' : 'Pause', () => send({ type: 'watch-set', id: w.id, paused: !w.paused }).then(load)),
    btn('Remove', () => send({ type: 'watch-remove', id: w.id }).then(load), 'quiet ending'),
  ]);
  return el('li', { className: 'watch' + (w.id === focus ? ' focus' : ''), id: 'w-' + w.id }, [head, where, status, ...(change ? [change] : []), acts]);
}

async function load() {
  const r = await send({ type: 'watch-list' });
  const ws = (r && r.watches) || [];
  const now = Date.now();
  $('none').hidden = ws.length > 0;
  const changed = ws.filter((w) => w.unseen).length;
  $('line').textContent = !ws.length ? '' : `${ws.length} watched${changed ? ` · ${changed} changed since you last looked` : ''}`;
  $('list').replaceChildren(...[...ws].sort((a, b) => (b.changedAt || 0) - (a.changedAt || 0)).map((w) => card(w, now)));
  if (focus) document.getElementById('w-' + focus)?.scrollIntoView({ block: 'center' });
  // Seen now.
  for (const w of ws.filter((x) => x.unseen)) send({ type: 'watch-set', id: w.id, seen: true });
}
load();
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.watches) setTimeout(load, 300); });
