// Sessions: put the open windows away under a name, and bring a saved one back.
// A session is drawn as its windows: one row of site icons per window, so it is
// recognised by sight. Nothing here runs on a timer: the page is read on load,
// when it is shown again, and after each action.
// sessions.html?demo shows made-up sessions, to look at the page.
import { $, send, el, button, say } from './page.js';
import { findInSessions, urlKey } from '../sessions.js';
import { guardIcon } from '../site-icons.js';
import {
  fmtAgo, checkpointName, sessionSites, savedLine, restoredLine, exportFileName,
  nowShape, stripOf, sessionWhen, filterSessions, sessionFacts, sessionTabs, GROUP_COLOURS,
  namedNameError, nameKey, proxyAddress, namedView, namedActionLabel, filterNamed, namedDeleteQuestion, siteLabel,
} from './pages-logic.js';

const demo = new URLSearchParams(location.search).has('demo');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let list = [];
let scope = 'all';
let query = '';
let found = null; // while something is typed: Map of session name -> { nameHit, total, tabs }
let turn = 0;
let opened = null; // the name of the session whose tabs show
let confirming = null; // 'delete:<name>' or 'replace:<name>' after the first press
let withSettings = false;
const full = new Map(); // name -> the whole session, read when it is opened

// ---- A window as a row of site icons -------------------------------------------------

const icon = (t, size = 16) => {
  const own = typeof t.icon === 'string' && /^(https:|data:image\/)/.test(t.icon) ? t.icon : null;
  const img = guardIcon(el('img', { alt: '', width: size, height: size, loading: 'lazy', src: own || chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(t.url)}&size=32`) }));
  const chip = el('span', { className: 'tabicon' }, img);
  if (t.pinned) chip.dataset.pinned = '';
  if (t.asleep) chip.dataset.asleep = '';
  if (t.color) chip.style.setProperty('--group', GROUP_COLOURS[t.color] ?? GROUP_COLOURS.grey);
  return chip;
};

// `hits` is a set of page keys to point out: those icons stay bright, the others step back.
function windowRow(win, limit, hits = null) {
  const { icons, more } = stripOf(win, limit);
  const li = el('li', { className: 'win' }, [
    el('span', { className: 'wcount num', textContent: plural(win.tabs, 'tab'), title: plural(win.tabs, 'tab') }),
    el('span', { className: 'strip' }, [...icons.map((t) => {
      const chip = icon(t);
      if (hits) chip.dataset[hits.has(urlKey(t.url)) ? 'hit' : 'miss'] = '';
      return chip;
    }), ...(more ? [el('span', { className: 'more num', textContent: `+${more}` })] : [])]),
  ]);
  return li;
}

// ---- Named sessions: a browser of its own each ---------------------------------------
// The helper keeps them (gamblium-cli makes the same ones): named-sessions ["list"] and
// ["create" | "open" | "hide" | "close" | "delete" | "set" | "rename" | "focus" | "fork" | "clone"
// | "shortcut" | "shortcut-remove", name, ...]. Starting, opening and hiding restart a browser and
// take a few seconds, so the row says it is busy meanwhile.
// Layout (design, Dec 18 2026): one list, "Open now" then "Stopped"; each row is a name, a status
// (dot and word), its tabs, one action in a fixed column, and the rest under More.

let named = [];
let mainGamblium = null; // the owner's own Gamblium, as the helper lists it ("default")
let mainSets = []; // its saved tab sets, mirrored (cli-view.sealed)
let listOk = null; // null: not read yet; false: the helper did not answer
// The session this page runs in, if it is one (owner, Nov 16 2026: opened in the Work window the
// page called Work "This Gamblium" and listed it again under Active, and the owner's own Gamblium
// was nowhere).
const mySession = () => { try { return myPid ? named.find((s) => s.pid && s.pid === myPid) : null; } catch { return null; } }; // myPid is declared further down
// No session windows are left out of the lists, but this page may run in one (Nov 28 2026: the
// page called a No session window "This Gamblium, your own", so nothing said it was temporary; issue #2).
let temps = [];
const myTemp = () => { try { return myPid ? temps.find((s) => s.pid && s.pid === myPid) ?? null : null; } catch { return null; } };
let busy = null; // the name being started, opened, hidden or stopped
let editing = null; // the name whose proxy is being changed
let namedConfirm = null; // the name whose Delete was pressed once
let namedShown = null; // the session whose tabs are listed
let menuFor = null; // the row whose More menu is open
let rowErr = null; // { name, text, retry }: an action that failed, said under its row

// Sessions are sent to the helper by id (#k3f9qa), never by name: an id is exact and never changes.
const idOf = (name) => { const s = named.find((x) => x.name === name); return s?.id ? `#${s.id}` : name; };
const byId = (args) => (args[0] === 'create' ? args : args.map((a, i) => (i === 1 && !(args[0] === 'fork') ? idOf(a) : a.startsWith('from=') ? `from=${idOf(a.slice(5))}` : a)));
const namedCall = (...args) => (demo ? DEMO_NAMED(args) : send({ type: 'native', request: { type: 'named-sessions', args: byId(args) } }));

async function readNamed() {
  const r = await namedCall('list', 'tabs=true').catch(() => null); // this page is in the person's own browser: no question
  const ok = r?.ok !== false && Array.isArray(r?.sessions);
  const showTests = new URLSearchParams(location.search).has('tests');
  listOk = ok;
  if (ok) {
    named = r.sessions.filter((s) => (showTests || !s.test) && !s.temp);
    temps = r.sessions.filter((s) => s.temp);
    mainGamblium = r.default || null;
    mainSets = Array.isArray(r.tabSets) ? r.tabSets : [];
  }
  renderNamed();
}

let namedQuery = '';
const picked = new Set(); // names ticked for deleting together
let pickedConfirm = false;

const STATUS = { window: 'In a window', hidden: 'No window', stopped: 'Stopped', private: 'Private window' };
function statusEl(state, word = STATUS[state], title = '') {
  const s = el('span', { className: 'status', title }, [el('i', { className: 'dot', ariaHidden: 'true' }), word]);
  s.dataset.state = state;
  return s;
}

function renderNamed() {
  for (const n of [...picked]) if (!named.some((s) => s.name === n)) picked.delete(n);
  $('namedTools').hidden = picked.size === 0;
  renderPicked();
  if ($('namedRows').contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return; // someone is typing a proxy
  if ($('activeRows').contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
  const shown = filterNamed(named, namedQuery);
  const down = listOk === false;
  $('listDown').hidden = !down;
  $('namedRows').classList.toggle('picking', picked.size > 0);
  $('activeRows').classList.toggle('picking', picked.size > 0);
  const me = mySession();
  // A No session window is not the owner's own Gamblium either: theirs is listed like a session's.
  const neutral = me ? null : myTemp();
  const here = me || neutral;
  const active = shown.filter((s) => s.state !== 'stopped' && s !== me);
  // In a session, the owner's own Gamblium is another browser: listed with the others.
  const ownMatches = here && mainGamblium && filterNamed([{ name: mainGamblium.named ? mainGamblium.name : 'Your Gamblium', tabs: (mainGamblium.windows || []).flatMap((w) => w.tabs || []) }], namedQuery).length;
  const own = ownMatches && mainGamblium.state === 'running' ? [mainRow(mainGamblium)] : [];
  // Closed, it is a stopped session like any other (owner, Nov 16 2026: it vanished from the list).
  const ownClosed = ownMatches && mainGamblium.state !== 'running' ? [mainRow(mainGamblium)] : [];
  const inactive = shown.filter((s) => s.state === 'stopped');
  const anon = privateWindows > 0 && !namedQuery ? [rowLi({
    key: 'anon',
    title: el('h3', { textContent: 'Anonymous session' }),
    status: statusEl('private', `${plural(privateWindows, 'private window')}`, 'Nothing of it is listed, saved or kept'),
  })] : [];
  const nActive = active.length + anon.length + own.length;
  $('activeRows').hidden = nActive === 0;
  $('activeRows').replaceChildren(...own, ...anon, ...active.map(namedLi));
  $('activeCount').textContent = String(nActive + 1);
  const nStopped = inactive.length + ownClosed.length;
  $('namedRows').replaceChildren(...ownClosed, ...inactive.map(namedLi));
  $('inactCount').textContent = nStopped ? String(nStopped) : '';
  const nothingAtAll = listOk && named.length === 0 && !(here && mainGamblium);
  $('namedNone').hidden = !nothingAtAll || !!namedQuery;
  $('stoppedHead').hidden = down || nothingAtAll;
  $('inactNone').hidden = down || nothingAtAll || nStopped > 0 || !!namedQuery;
  const noMatch = !!namedQuery && nActive + nStopped === 0;
  $('namedNomatch').hidden = !noMatch;
  $('namedNomatch').textContent = noMatch ? `No other session or tab matches "${namedQuery.trim()}".` : '';
  // The first row is the browser this page is in: a session by its name, or the owner's own.
  const mainName = mainGamblium?.named ? mainGamblium.name : null;
  $('now-title').firstChild.textContent = me ? `${me.name} ` : neutral ? `${neutral.name} ` : `${mainName || 'Your Gamblium'} `;
  $('now-title').querySelector('.kind').textContent = me ? `#${me.id}` : neutral ? 'not a session: gone once you close it' : 'every window you open normally';
  $('mainRename').hidden = !!here || !mainGamblium;
  render();
  if (menuFor) document.querySelector(`.rmenu [role="menuitem"]`)?.focus();
}

/**
 * One row: [tick] [name, status line, tabs] [one action] [More].
 * `primary` is the one action; `menu` the rest, as [label, fn, cls?]; Delete goes last.
 */
function rowLi({ key, title, chips = [], status: st, line = [], strip = null, list = null, primary = null, menu = [], tick = null, asking = null, isBusy = false }) {
  const menuOpen = menuFor === key && !asking;
  const more = menu.length ? el('button', { type: 'button', className: 'quiet rmore', textContent: 'More', ariaHaspopup: 'menu', ariaExpanded: String(menuOpen), ariaLabel: `More for ${key === 'default' ? 'your Gamblium' : key}` }) : null;
  if (more) {
    more.disabled = isBusy;
    more.addEventListener('click', (e) => { e.stopPropagation(); menuFor = menuOpen ? null : key; renderNamed(); if (!menuOpen) document.querySelector('.rmenu [role="menuitem"]')?.focus(); });
  }
  const pop = menuOpen ? menuEl(key, menu, more) : null;
  const err = rowErr?.name === key ? el('p', { className: 'rowerr', role: 'alert' }, [rowErr.text, ' ', ...(rowErr.retry ? [button('Retry', () => { const r = rowErr.retry; rowErr = null; r(); }, 'quiet')] : []), button('Dismiss', () => { rowErr = null; renderNamed(); }, 'quiet')]) : null;
  const acts = asking ?? [...(primary ? [primary] : []), ...(more ? [el('span', { className: 'morewrap' }, [more, ...(pop ? [pop] : [])])] : [])];
  if (primary) primary.disabled = isBusy;
  const li = el('li', { className: 'nsess' }, [
    tick ?? el('span', { ariaHidden: 'true' }),
    el('div', { className: 'nmain' }, [
      el('div', { className: 'ntop' }, [title, ...chips]),
      el('p', { className: 'nline' }, [st, ...line.filter(Boolean).map((t) => (typeof t === 'string' ? el('span', { textContent: t }) : t))]),
      ...(strip ? [strip] : []),
      ...(list ? [list] : []),
      ...(err ? [err] : []),
    ]),
    el('div', { className: 'sacts' }, acts),
  ]);
  if (isBusy) li.dataset.busy = '';
  if (asking) li.dataset.asking = '';
  return li;
}

// The More menu: a short list under its button. Arrows move, Esc and Tab close, a choice closes it.
function menuEl(key, items, opener) {
  const close = (refocus) => { menuFor = null; renderNamed(); if (refocus) document.querySelector(`[aria-label="${opener.getAttribute('aria-label')}"]`)?.focus(); };
  const m = el('div', { className: 'rmenu', role: 'menu' }, items.map(([label, fn, cls = '']) => {
    const b = el('button', { type: 'button', role: 'menuitem', className: cls, textContent: label });
    b.addEventListener('click', (e) => { e.stopPropagation(); menuFor = null; fn(); });
    return b;
  }));
  m.addEventListener('keydown', (e) => {
    const all = [...m.querySelectorAll('[role="menuitem"]')];
    const i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); all[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); all.at(-1).focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'Tab') close(false);
  });
  return m;
}
document.addEventListener('click', (e) => { if (menuFor && !e.target.closest('.rmenu')) { menuFor = null; renderNamed(); } });

const webTabs = (tabs) => (tabs || []).filter((t) => /^https?:/i.test(t.url || ''));
const tabList = (web) => el('ul', { className: 'ntabs' }, web.map((t) => el('li', {}, [icon({ url: t.url, title: t.title || t.url, icon: t.icon }), el('span', { className: 'ttitle', textContent: t.title || t.url }), el('span', { className: 'thost', textContent: t.url.replace(/^https?:\/\/(www\.)?/, '') })])));
const iconStrip = (web, name) => (web.length ? el('ul', { className: 'wins', ariaLabel: `The tabs of ${name}` }, [windowRow({ tabs: web.length, icons: web.map((t) => ({ url: t.url, title: t.title || t.url, icon: t.icon, asleep: t.asleep })) }, 14)]) : null);

/** The owner's own Gamblium as a row, seen from a session. */
function mainRow(m) {
  const all = webTabs((Array.isArray(m.windows) ? m.windows : []).flatMap((w) => w.tabs || []));
  const nWin = (Array.isArray(m.windows) ? m.windows : []).filter((w) => webTabs(w.tabs).length).length;
  const name = m.named ? m.name : 'Your Gamblium';
  const showing = namedShown === 'default';
  const running = m.state === 'running';
  return rowLi({
    key: 'default',
    title: renaming === 'default' ? renameEditor(name, 'default') : el('h3', { textContent: name }),
    status: statusEl(running ? 'window' : 'stopped', running ? STATUS.window : STATUS.stopped, m.pid ? `Process ${m.pid}` : ''),
    line: [all.length ? `${plural(all.length, 'tab')}${nWin > 1 ? ` · ${plural(nWin, 'window')}` : ''}` : '', 'every window you open normally'],
    strip: iconStrip(all, name),
    list: showing && all.length ? tabList(all) : null,
    primary: button(running ? 'Go to it' : 'Start', () => send({ type: 'native', request: { type: 'start-main' } }).then(() => setTimeout(readNamed, 2500)), 'reopen'),
    menu: [
      ...(all.length ? [[showing ? 'Hide its tabs' : 'Show its tabs', () => { namedShown = showing ? null : 'default'; renderNamed(); }]] : []),
      ['Rename…', () => { renaming = 'default'; renderNamed(); document.querySelector('.renameedit input')?.select(); }],
      ['Fork: same sign-ins, no tabs', () => namedDo('fork', freeName(`${name}-child`), 'from=default', '--window')],
      [m.shortcut ? 'Remove from desktop' : 'Add to desktop', () => namedDo(m.shortcut ? 'shortcut-remove' : 'shortcut', 'default', name)],
    ],
  });
}

function namedLi(s) {
  const v = namedView(s);
  const isBusy = busy === v.name;
  const asking = namedConfirm === v.name
    ? [el('span', { className: 'ask', textContent: namedDeleteQuestion([v.name]) }), button('Delete', () => namedDo('delete', v.name), 'danger'), button('Keep it', () => { namedConfirm = null; renderNamed(); }, 'quiet')]
    : null;
  const [first, ...rest] = v.actions;
  const web = webTabs(s.tabs);
  const showing = namedShown === v.name;
  const tick = el('input', { type: 'checkbox', className: 'npick', checked: picked.has(v.name), ariaLabel: `Select ${v.name}` });
  tick.addEventListener('change', () => { tick.checked ? picked.add(v.name) : picked.delete(v.name); pickedConfirm = false; renderNamed(); });
  const chips = [
    ...(s.id ? [idChip(s.id)] : []),
    ...(s.kind === 'child' ? [el('span', { className: 'kind', textContent: `child of ${s.parent || 'your Gamblium'}` })] : []),
    ...(s.named === false ? [el('span', { className: 'kind', textContent: 'unnamed', title: 'Made by the menu with a made-up name. Rename it to keep it.' })] : []),
  ];
  const tabCount = web.length || s.tabCount || 0;
  const li = rowLi({
    key: v.name,
    title: renaming === v.name ? renameEditor(v.name) : el('h3', { textContent: v.name }),
    chips,
    status: statusEl(v.state, isBusy ? 'One moment…' : STATUS[v.state], s.pid ? `Process ${s.pid}` : ''),
    line: [tabCount ? plural(tabCount, 'tab') : '', ...v.facts.filter((f) => f !== 'No proxy' && f !== 'No extensions of its own')],
    strip: editing === v.name ? proxyEditor(v) : iconStrip(web, v.name),
    list: showing && web.length ? tabList(web) : null,
    primary: first ? button(namedActionLabel(first, v.state), () => namedDo(first, v.name), 'reopen') : null,
    menu: [
      ...rest.filter((a) => a !== 'delete').map((a) => [namedActionLabel(a, v.state), () => namedDo(a, v.name)]),
      ...(web.length ? [[showing ? 'Hide its tabs' : 'Show its tabs', () => { namedShown = showing ? null : v.name; renderNamed(); }]] : []),
      ['Rename…', () => { renaming = v.name; renderNamed(); document.querySelector('.renameedit input')?.select(); }],
      [v.proxy ? 'Change the proxy…' : 'Set a proxy…', () => { editing = v.name; renderNamed(); document.querySelector('.proxyedit input')?.focus(); }],
      ['Fork: same sign-ins, no tabs', () => namedDo('fork', freeName(`${v.name}-child`), `from=${v.name}`, '--window')],
      ['Clone: same sign-ins and tabs', () => namedDo('clone', v.name, freeName(`${v.name}-copy`), '--window')],
      [s.shortcut ? 'Remove from desktop' : 'Add to desktop', () => namedDo(s.shortcut ? 'shortcut-remove' : 'shortcut', v.name, v.name)],
      ['Delete…', () => { namedConfirm = v.name; renderNamed(); document.querySelector('.nsess[data-asking] .sacts .quiet')?.focus(); }, 'ending'],
    ],
    tick,
    asking,
    isBusy,
  });
  li.dataset.state = v.state;
  if (picked.has(v.name)) li.dataset.picked = '';
  return li;
}

// The session's id, small: a click copies it, for telling an agent which session (gamblium-cli #id ...).
function idChip(id) {
  const b = el('button', { type: 'button', className: 'idchip num', textContent: `#${id}`, title: 'This session\'s id: it never changes. Click to copy.' });
  b.addEventListener('click', async () => {
    await navigator.clipboard.writeText(`#${id}`).catch(() => {});
    say($('namedSaid'), 'ok', `Copied #${id}. An agent can use it: gamblium-cli #${id} tabs`);
  });
  return b;
}

// A name not taken yet: base, base-2, base-3 ... (spaces and capitals do not count).
function freeName(base) {
  const taken = new Set(named.map((s) => nameKey(s.name)));
  const has = (n) => taken.has(nameKey(n));
  const b = base.slice(0, 36);
  if (!has(b)) return b;
  for (let i = 2; ; i += 1) if (!has(`${b}-${i}`)) return `${b}-${i}`;
}

let renaming = null;
function renameEditor(name, as = name) {
  const input = el('input', { type: 'text', value: name, spellcheck: false, ariaLabel: `New name for ${name}` });
  const form = el('form', { className: 'renameedit' }, [input, el('button', { type: 'submit', textContent: 'Rename' }), button('Cancel', () => { renaming = null; renderNamed(); }, 'quiet')]);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { renaming = null; renderNamed(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const to = input.value.trim();
    renaming = null;
    if (!to || to === name) return renderNamed();
    const bad = namedNameError(to, named.map((s) => s.name));
    if (bad) { rowErr = { name: as, text: bad }; return renderNamed(); }
    await namedDo('rename', as, to);
  });
  return form;
}

function renderPicked() {
  const box = $('namedPicked');
  box.hidden = picked.size === 0;
  if (!picked.size) return box.replaceChildren();
  const names = [...picked];
  const running = names.filter((n) => named.find((s) => s.name === n)?.state !== 'stopped').length;
  box.replaceChildren(...(pickedConfirm
    ? [el('span', { className: 'ask', textContent: namedDeleteQuestion(names) }), button(running ? `Stop and delete ${names.length}` : 'Delete', deletePicked, 'danger'), button('Keep them', () => { pickedConfirm = false; renderNamed(); }, 'quiet')]
    : [el('span', { className: 'n num', textContent: `${names.length} selected` }), ...(running ? [button(`Stop ${running}`, stopPicked, 'quiet')] : []), button('Delete…', () => { pickedConfirm = true; renderNamed(); box.querySelector('.quiet')?.focus(); }, 'quiet ending'), button('Clear', () => { picked.clear(); pickedConfirm = false; renderNamed(); }, 'quiet')]));
}

async function stopPicked() {
  const names = [...picked].filter((n) => named.find((s) => s.name === n)?.state !== 'stopped');
  for (const name of names) {
    busy = name;
    renderNamed();
    await namedCall('close', name);
  }
  busy = null;
  say($('namedSaid'), 'ok', `${plural(names.length, 'session')} stopped. Their sign-ins and tabs are kept.`);
  await readNamed();
}

async function deletePicked() {
  const names = [...picked];
  picked.clear();
  pickedConfirm = false;
  let failed = 0;
  for (const name of names) {
    busy = name;
    renderNamed();
    const s = named.find((x) => x.name === name);
    if (s && s.state !== 'stopped') await namedCall('close', name);
    const r = await namedCall('delete', name);
    if (r?.ok === false) failed += 1;
  }
  busy = null;
  say($('namedSaid'), failed ? 'bad' : 'ok', failed ? `${names.length - failed} deleted; ${failed} could not be.` : names.length === 1 ? `"${names[0]}" and everything in it is deleted.` : `${names.length} sessions and everything in them are deleted.`);
  await readNamed();
}

$('nq').addEventListener('input', () => { namedQuery = $('nq').value; renderNamed(); });

function proxyEditor(v) {
  const input = el('input', { type: 'text', value: v.proxy ?? '', spellcheck: false, placeholder: 'socks5://127.0.0.1:9050, or empty for none', ariaLabel: `Proxy for ${v.name}` });
  const form = el('form', { className: 'proxyedit' }, [input, el('button', { type: 'submit', textContent: 'Use it' }), button('Cancel', () => { editing = null; document.activeElement?.blur(); renderNamed(); }, 'quiet')]);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { editing = null; renderNamed(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const addr = proxyAddress(input.value);
    if (!addr.ok) { rowErr = { name: v.name, text: addr.error }; return renderNamed(); }
    editing = null;
    document.activeElement?.blur();
    await namedDo('set', v.name, `proxy=${addr.value}`);
  });
  return form;
}

async function namedDo(action, name, ...more) {
  namedConfirm = null;
  rowErr = null;
  busy = name;
  renderNamed();
  const r = await namedCall(action, name, ...(action === 'shortcut' || action === 'shortcut-remove' ? [] : more)).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  busy = null;
  const label = more[0] || name;
  const done = {
    focus: `"${name}" is in front.`,
    fork: `"${name}" is open in its own window, signed in like ${String(more[0] || '').replace('from=', '').replace(/^default$/, 'your Gamblium')}.`,
    clone: `"${more[0]}" is open: a copy of ${name} with its sign-ins and ${r?.tabs ?? 0} tabs.`,
    rename: `"${name}" is now "${more[0]}".`,
    shortcut: `A shortcut to "${label}" is on your desktop: double-click it to open the session.`,
    'shortcut-remove': `The desktop shortcut of "${label}" is gone.`,
    open: `"${name}" is open in a window.`, hide: `"${name}" is running with no window.`, close: `"${name}" is stopped. Its sign-ins and tabs are kept.`, delete: `"${name}" and everything in it is deleted.`, set: `"${name}" uses ${r?.session?.applies?.proxy ?? 'no proxy'} from now on.`, create: `"${name}" is made.` }[action];
  if (r?.ok === false) {
    // Said under the row it is about, with a way to try again (a new session has no row yet).
    const where = action === 'create' || action === 'fork' ? null : action === 'clone' ? name : name;
    if (where && (named.some((s) => s.name === where) || where === 'default')) rowErr = { name: where, text: r.error || 'That did not work.', retry: () => namedDo(action, name, ...more) };
    else say($('namedSaid'), 'bad', r.error || 'That did not work.');
  } else say($('namedSaid'), 'ok', done);
  await readNamed();
}

// New session: the button by the title opens the form; Cancel, Esc or making one closes it.
function newOpen(open) {
  $('named').hidden = !open;
  $('newBtn').setAttribute('aria-expanded', String(open));
  if (open) $('namedName').focus();
  else $('newBtn').focus();
}
$('newBtn').addEventListener('click', () => newOpen($('named').hidden));
$('newBtn2').addEventListener('click', () => newOpen(true));
$('namedCancel').addEventListener('click', () => newOpen(false));
$('named').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); newOpen(false); } });
$('listRetry').addEventListener('click', () => { listOk = null; renderNamed(); readNamed(); });

$('namedForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('namedName').value.trim();
  const bad = namedNameError(name, named.map((s) => s.name));
  if (bad) return say($('namedSaid'), 'bad', bad);
  const addr = proxyAddress($('namedProxy').value);
  if (!addr.ok) return say($('namedSaid'), 'bad', addr.error);
  const args = [name, ...(addr.value === 'none' ? [] : [`proxy=${addr.value}`]), ...(e.submitter === $('namedOpen') ? ['--window'] : [])];
  $('namedName').value = '';
  $('namedProxy').value = '';
  newOpen(false);
  named = [{ name, state: 'stopped', applies: { proxy: addr.value === 'none' ? null : addr.value, always: true } }, ...named];
  await namedDo('create', ...args);
});

// ---- Filter: All, Named, Unnamed, Saved tab sets ----------------------------------------
let filter = 'all';
for (const b of document.querySelectorAll('#sfilter [data-filter]')) {
  b.addEventListener('click', () => {
    filter = b.dataset.filter;
    for (const x of document.querySelectorAll('#sfilter [data-filter]')) x.setAttribute('aria-pressed', String(x === b));
    renderNamed();
  });
}

// ---- Open now ----------------------------------------------------------------------

let now = { shape: [], windows: 0, tabs: 0, skipped: 0 };
let privateWindows = 0; // open private windows: shown as one "Anonymous session", nothing more
let currentWindow = null;

async function readNow() {
  if (demo) {
    now = DEMO_NOW();
    currentWindow = now.shape[0]?.id ?? null;
    privateWindows = DEMO === 'empty' ? 0 : 1;
    renderNamed();
  } else {
    const [all, groups, win] = await Promise.all([chrome.tabs.query({}), chrome.tabGroups ? chrome.tabGroups.query({}) : [], chrome.windows.getCurrent()]);
    currentWindow = win.id;
    const tabs = all.filter((t) => !t.incognito);
    privateWindows = new Set(all.filter((t) => t.incognito).map((t) => t.windowId)).size;
    now = nowShape(tabs, groups, win.id);
    renderNamed();
  }
  renderNow();
}

// Naming the owner's own Gamblium ("Personal"): the same name in every window's manager.
$('mainRename').addEventListener('click', () => {
  const h = $('now-title');
  const input = el('input', { value: mainGamblium?.named ? mainGamblium.name : '', placeholder: 'A name, e.g. Personal', className: 'renameedit' });
  let over = false; // taking the box away blurs it, which would save a second time (or after Esc)
  const done = async (keep) => {
    if (over) return;
    over = true;
    const v = input.value.trim();
    input.remove();
    h.hidden = false;
    if (!keep || !v) return;
    const r = await namedCall('rename', 'default', v);
    if (r?.ok === false) say($('namedSaid'), 'bad', r.error);
    await readNamed();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
  input.addEventListener('blur', () => done(true));
  h.hidden = true;
  h.after(input);
  input.focus();
  input.select();
});

function renderNow() {
  const mine = now.shape.filter((w) => scope === 'all' || w.id === currentWindow);
  const tabs = mine.reduce((n, w) => n + w.tabs, 0);
  const parts = [tabs ? `${plural(tabs, 'tab')}${mine.length > 1 ? ` · ${plural(mine.length, 'window')}` : ''}` : ''];
  $('nowLine').textContent = parts.join(' · ');
  $('nowNone').hidden = now.shape.length > 0;
  $('nowWins').hidden = now.shape.length === 0;
  $('nowWins').replaceChildren(...now.shape.map((w) => {
    const li = windowRow(w, 22);
    if (w.tabs <= 2) li.append(el('span', { className: 'whosts', textContent: [...new Set(w.icons.map((t) => siteLabel(t.url)))].join(', ') }));
    if (scope === 'window' && w.id !== currentWindow) li.dataset.off = '';
    if (w.id === currentWindow && now.shape.length > 1) li.append(el('span', { className: 'here', textContent: 'this window' }));
    return li;
  }));
  for (const b of document.querySelectorAll('#saveForm [data-scope]')) b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
  $('saveKeep').disabled = $('saveClose').disabled = tabs === 0;
  matchNow(mine, parts);
}

// The open tabs may be a saved session come back (the browser reopens them after a restart, or
// Reopen did): then that session's name is offered, and saving brings it up to date instead of
// adding a second copy. A name typed by hand is never replaced.
let nameTyped = false;
let openMatch = null; // the saved set whose tabs are the ones open now
let myPid = null;
if (!demo) send({ type: 'native', request: { type: 'ping' } }).then((r) => { myPid = r?.browserPid ?? null; renderNamed(); }).catch(() => {});
let nameOffered = null;
$('name').addEventListener('input', () => { nameTyped = true; });
async function matchNow(mine, parts) {
  if (demo) return;
  const urls = mine.flatMap((w) => w.icons.map((i) => i.url));
  const r = urls.length ? await send({ type: 'session-match', urls }) : null;
  const m = r && r.ok !== false ? r.match : null;
  if ((m?.name ?? null) !== openMatch) {
    openMatch = m?.name ?? null;
    render();
  }
  if (m) {
    if (!nameTyped) {
      $('name').value = m.name;
      nameOffered = m.name;
    }
  } else if (nameOffered && !nameTyped) {
    $('name').value = checkpointName();
    nameOffered = null;
  }
}

for (const b of document.querySelectorAll('#saveForm [data-scope]')) {
  b.addEventListener('click', () => {
    scope = b.dataset.scope;
    renderNow();
  });
}

$('saveForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const closeAfter = e.submitter === $('saveClose');
  const name = $('name').value;
  if (demo) return say($('said'), 'ok', `Saved "${name}" (made-up data: nothing was saved).`);
  const r = await send({ type: 'session-save', name, scope, windowId: currentWindow, closeAfter, withPages: $('withPages').checked });
  const line = savedLine(r);
  say($('said'), line.cls, line.text);
  if (r.ok !== false) {
    $('name').value = checkpointName();
    nameTyped = false;
    nameOffered = null;
    full.delete(r.name);
  }
  refresh();
});

// Fork: a new session, signed in where this one is, with none of its tabs (background.js sessionFork).
const hereName = () => mySession()?.name || (mainGamblium?.named ? mainGamblium.name : 'Gamblium');
$('forkNow').addEventListener('click', async () => {
  const name = freeName(`${hereName()}-child`);
  if (demo) return say($('said'), 'ok', `Forked "${name}" (made-up data: nothing was made).`);
  $('forkNow').disabled = true;
  say($('said'), 'ok', `Making "${name}"…`);
  const r = await send({ type: 'session-fork', name });
  $('forkNow').disabled = false;
  if (r?.ok === false) return say($('said'), 'bad', r.error || 'The session could not be made.');
  say($('said'), 'ok', `"${r.name}" is open in its own window, signed in like this one (${r.cookies} sign-in cookies).`);
  refresh();
});

// Clone: a new main session with this browser's sign-ins and these same tabs.
$('cloneNow').addEventListener('click', async () => {
  const name = freeName(`${hereName()}-copy`);
  if (demo) return say($('said'), 'ok', `Cloned "${name}" (made-up data: nothing was made).`);
  $('cloneNow').disabled = true;
  say($('said'), 'ok', `Making "${name}"…`);
  const r = await send({ type: 'session-fork', name, kind: 'main' });
  if (r?.ok === false) {
    $('cloneNow').disabled = false;
    return say($('said'), 'bad', r.error || 'The session could not be made.');
  }
  const tabs = (await chrome.tabs.query({})).filter((t) => !t.incognito);
  const urls = tabs.map((t) => t.url).filter((u) => /^https?:/.test(u || ''));
  let n = 0;
  for (const u of urls) {
    const o = await send({ type: 'native', request: { type: 'named-sessions', args: ['open-url', r.name, u] } });
    if (o?.ok !== false) n += 1;
  }
  $('cloneNow').disabled = false;
  say($('said'), 'ok', `"${r.name}" is open: your sign-ins and ${n} of these tabs, a main session of its own.`);
  readNamed();
});

// ---- Saved sessions ------------------------------------------------------------------

async function readList() {
  if (demo) {
    if (!list.length) list = DEMO_LIST();
    return render();
  }
  const r = await send({ type: 'session-list' });
  if (!Array.isArray(r)) return say($('said'), 'bad', r?.error || 'The tabs put away could not be read.');
  list = r;
  render();
}

function render() {
  const sets = filter === 'all' || filter === 'sets' ? list.filter((s) => s.name !== openMatch) : [];
  const shown = found ? sets.filter((s) => found.has(s.name)) : filterSessions(sets, query);
  const me = mySession();
  const mirrored = me && (filter === 'all' || filter === 'sets') ? filterSessions(mainSets, query) : [];
  $('none').hidden = shown.length + mirrored.length > 0 || !!(query || found);
  $('nomatch').hidden = !((query || found) && shown.length + mirrored.length === 0);
  $('sq').hidden = sets.length + (me ? mainSets.length : 0) === 0 && !query;
  $('count').textContent = shown.length + mirrored.length ? String(shown.length + mirrored.length) : '';
  $('mirrorRows').replaceChildren(...mirrored.map((s) => mirrorCard(s, me)));
  const tabsFound = found ? [...found.values()].reduce((n, f) => n + f.total, 0) : 0;
  $('foundLine').hidden = !(found && shown.length);
  $('foundLine').textContent = found ? (tabsFound ? `${plural(tabsFound, 'tab')} in ${plural(shown.length, 'set')}` : `${plural(shown.length, 'set')} by name`) : '';
  const t = Date.now();
  $('rows').replaceChildren(...shown.map((s) => card(s, t)));
}

/** A tab set saved in the owner's own Gamblium, seen from a session: its tabs open here. */
function mirrorCard(s, me) {
  const tabs = (s.windows || []).flatMap((w) => w.tabs || []).filter((t) => /^https?:/i.test(t.url || ''));
  const open = button('Open here', async () => {
    open.disabled = true;
    const r = await namedCall('open-set', `#${s.id}`, `in=#${me.id}`);
    open.disabled = false;
    say($('namedSaid'), r?.ok === false ? 'bad' : 'ok', r?.ok === false ? (r.error || 'Could not open it') : `${s.name}: its tabs are open in ${me.name}.`);
  }, 'reopen');
  return el('li', { className: 'sess' }, [
    el('div', { className: 'shead' }, [
      el('div', {}, [el('h3', { textContent: s.name }), el('p', { className: 'swhen num', textContent: `${sessionWhen(s.savedAt)} · ${plural(s.tabCount ?? tabs.length, 'tab')} · saved in ${mainGamblium?.named ? mainGamblium.name : 'your Gamblium'}` })]),
      el('div', { className: 'sacts' }, [open]),
    ]),
    el('ul', { className: 'wins' }, [windowRow({ tabs: tabs.length, icons: tabs.map((t) => ({ url: t.url, title: t.title || t.url })) }, 22)]),
  ]);
}

function card(s, t) {
  const isOpen = opened === s.name;
  const hit = found?.get(s.name);
  const facts = sessionFacts(s);
  const more = button(isOpen ? 'Hide tabs' : 'Show tabs', () => toggle(s.name), 'quiet');
  more.setAttribute('aria-expanded', String(isOpen));
  const li = el('li', { className: 'sess' }, [
    el('div', { className: 'shead' }, [
      el('div', { className: 'sname' }, [
        el('h3', { textContent: s.name, title: s.name }),
        el('p', { className: 'smeta num' }, [
          el('time', { textContent: sessionWhen(s.savedAt, t), title: `${new Date(s.savedAt).toLocaleString()} (${fmtAgo(s.savedAt, t)})`, dateTime: new Date(s.savedAt).toISOString() }),
          ` · ${plural(s.tabs, 'tab')} in ${plural(s.windows, 'window')}`,
        ]),
      ]),
      el('div', { className: 'sacts' }, [
        openMatch === s.name
          ? el('span', { className: 'live num', title: myPid ? `Open now, process ${myPid}` : 'Open now' }, [el('i', { className: 'dot', ariaHidden: 'true' }), 'Open now'])
          : button('Reopen', () => restore(s.name), 'reopen'),
        more,
      ]),
    ]),
    el('ul', { className: 'wins', ariaLabel: `The windows of ${s.name}` }, (s.shape ?? []).map((w) => windowRow(w, 26, hit?.total ? new Set(hit.tabs.map((t) => urlKey(t.url))) : null))),
    ...(hit?.total ? [hits(hit)] : []),
    el('p', { className: 'sub' }, [sessionSites(s), ...(facts.length ? [el('span', { className: 'kept', textContent: `Kept: ${facts.join(', ')}` })] : [])]),
    ...(isOpen ? [detail(s)] : []),
  ]);
  if (isOpen) li.dataset.open = '';
  return li;
}

// What was typed, found in this session: the tabs themselves. A click opens just that one.
function hits(hit) {
  const rows = hit.tabs.map((t) => tabButton({ url: t.url, title: t.title.trim() || t.url, pinned: t.pinned, host: `Window ${t.window + 1} · ${t.url.replace(/^https?:\/\/(www\.)?/, '')}` }));
  const rest = hit.total - hit.tabs.length;
  return el('div', { className: 'shits' }, [
    el('h4', { textContent: hit.total === 1 ? '1 tab matches' : `${hit.total} tabs match` }),
    el('ul', {}, rows.map((b) => el('li', {}, b))),
    ...(rest > 0 ? [el('p', { className: 'hint', textContent: `and ${rest} more: "Show tabs" lists them all.` })] : []),
  ]);
}

function tabButton(tab) {
  const b = el('button', { type: 'button', className: 'stab', title: `Open only this tab\n${tab.url}` }, [
    icon(tab),
    el('span', { className: 'ttitle', textContent: tab.title }),
    el('span', { className: 'thost', textContent: tab.host }),
  ]);
  b.addEventListener('click', () => openOne(tab.url));
  return b;
}

// The session opened: every tab by window (a click opens just that one), and what else can be done with it.
function detail(s) {
  const session = full.get(s.name);
  const body = !session
    ? [el('p', { className: 'hint', textContent: 'Reading its tabs…' })]
    : [el('div', { className: 'swins' }, sessionTabs(session).map((w) => el('section', { className: 'swin' }, [
      el('h4', {}, [w.title, el('span', { className: 'n num', textContent: String(w.count) })]),
      el('ul', {}, w.tabs.map((tab) => el('li', {}, tabButton({ ...tab, host: [tab.pinned ? 'pinned' : '', tab.group, tab.host].filter(Boolean).join(' · ') })))),
    ])))];
  const ask = (key, first, second, act) => (confirming === `${key}:${s.name}`
    ? [button(second, act, 'danger'), button('Keep it', () => { confirming = null; render(); }, 'quiet')]
    : [button(first, () => { confirming = `${key}:${s.name}`; render(); }, 'quiet')]);
  const tools = el('div', { className: 'stools' }, [
    ...(s.hasSettings ? [el('label', { className: 'check' }, [Object.assign(el('input', { type: 'checkbox', checked: withSettings }), { onchange: (e) => { withSettings = e.target.checked; } }), ' Reopen with the settings saved in it'])] : []),
    el('span', { className: 'grow' }),
    ...ask('replace', 'Replace with what is open now', 'Replace it for good', () => replace(s.name)),
    button('Export', () => exportOne(s.name), 'quiet'),
    ...ask('delete', 'Delete', 'Delete for good', () => remove(s.name)),
  ]);
  return el('div', { className: 'sdetail' }, [...body, tools]);
}

async function toggle(name) {
  confirming = null;
  opened = opened === name ? null : name;
  render();
  if (!opened || full.has(name)) return;
  const session = demo ? DEMO_FULL(list.find((s) => s.name === name)) : await send({ type: 'session-export', name });
  if (!session || session.ok === false) return say($('said'), 'bad', session?.error || 'Those tabs are gone.');
  full.set(name, session);
  if (opened === name) render();
}

async function restore(name) {
  if (demo) return say($('said'), 'ok', `Reopened "${name}" (made-up data: nothing was opened).`);
  const r = await send({ type: 'session-restore', name, withSettings });
  const line = restoredLine(r);
  say($('said'), line.cls, line.text);
}

async function openOne(url) {
  if (demo) return say($('said'), '', `Would open ${url}`);
  await chrome.tabs.create({ url, active: false });
  say($('said'), '', 'Opened in a new tab behind this one.');
}

async function replace(name) {
  confirming = null;
  if (demo) return render();
  const r = await send({ type: 'session-save', name, scope: 'all', windowId: currentWindow, closeAfter: false, withPages: $('withPages').checked });
  const line = savedLine(r);
  say($('said'), line.cls, r.ok === false ? line.text : line.text.replace(/^Saved/, 'Replaced'));
  full.delete(name);
  if (opened === name) opened = null;
  refresh();
}

async function remove(name) {
  confirming = null;
  if (demo) {
    list = list.filter((s) => s.name !== name);
    return render();
  }
  const r = await send({ type: 'session-delete', name });
  say($('said'), r.ok === false ? 'bad' : '', r.ok === false ? r.error : `Deleted "${name}".`);
  full.delete(name);
  if (opened === name) opened = null;
  refresh();
}

async function exportOne(name) {
  const session = demo ? DEMO_FULL(list.find((s) => s.name === name)) : await send({ type: 'session-export', name });
  if (!session || session.ok === false) return say($('said'), 'bad', session?.error || 'Those tabs are gone.');
  const url = URL.createObjectURL(new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: exportFileName(name) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  say($('said'), '', `Exported "${name}" to your download folder. The file holds page addresses and any form text that was kept, so treat it as private.`);
}

// Typing looks inside every saved session: tab addresses and titles, and session names.
async function search() {
  query = $('sq').value.trim();
  const mine = ++turn;
  if (!query) {
    found = null;
    return render();
  }
  const r = demo ? findInSessions(Object.fromEntries(list.map((s) => [s.name, DEMO_FULL(s)])), query) : await send({ type: 'session-find', query });
  if (mine !== turn) return; // a later keystroke already answered
  found = new Map((Array.isArray(r) ? r : []).map((f) => [f.name, f]));
  render();
}
$('sq').addEventListener('input', search);

$('importBtn').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  let session;
  try {
    session = JSON.parse(await file.text());
  } catch {
    return say($('said'), 'bad', 'That file does not hold tabs put away by Gamblium.');
  }
  const r = await send({ type: 'session-import', session });
  say($('said'), r.ok === false ? 'bad' : 'ok', r.ok === false ? r.error : `Imported "${r.name}". It is in the list below.`);
  refresh();
});

function refresh() {
  return Promise.all([readNamed(), readNow(), readList().then(() => (query ? search() : null))]);
}
// Tabs change while this page is in the background; look again when it is shown.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    readNow();
    if (!busy) readNamed(); // an agent or a terminal may have started or stopped one meanwhile
  }
});

// ---- Made-up data for ?demo ------------------------------------------------------------

const SITES = ['https://github.com/', 'https://www.wikipedia.org/', 'https://www.youtube.com/', 'https://www.bbc.com/news', 'https://developer.mozilla.org/', 'https://news.ycombinator.com/', 'https://stackoverflow.com/', 'https://www.openstreetmap.org/', 'https://example.com/'];
const fake = (n, start, extra = () => ({})) => Array.from({ length: n }, (_, i) => ({ url: SITES[(start + i * 2 + (i % 3)) % SITES.length], pinned: false, color: null, ...extra(i) }));
const DEMO = new URLSearchParams(location.search).get('demo') || '';
const dtabs = (n, start) => fake(n, start).map((t, i) => ({ url: t.url, title: ['Pull requests', 'Release checklist', 'Notes', 'Docs', 'Search'][i % 5], asleep: i > 3 }));
let demoNamed = DEMO === 'empty' ? [] : [
  { id: 'k3f9qa', name: 'research', state: 'hidden', by: 'cli', pid: 5120, tabs: dtabs(9, 1), applies: { proxy: 'socks5://127.0.0.1:9050', always: true, extensions: ['JSON viewer', 'Zotero Connector', 'uBlock filters'] } },
  { id: 'w0rk22', name: 'work', state: 'window', by: 'page', person: true, pid: 4242, shortcut: true, tabs: dtabs(12, 4), applies: { proxy: null, always: true, extensions: ['Bitwarden', 'Claude'] } },
  { id: 'c4ild1', name: 'work-child', kind: 'child', parent: 'work', state: 'window', by: 'page', pid: 4310, tabs: dtabs(2, 0), applies: { proxy: null, always: true, extensions: [] } },
  { id: 'b4nk00', name: 'bank', state: 'stopped', by: 'page', person: true, tabs: dtabs(3, 2), applies: { proxy: null, always: true, extensions: [] } },
  { id: 'p3nt3s', name: 'pen-test-lab', state: 'stopped', by: 'cli', tabs: dtabs(5, 6), applies: { proxy: 'http://127.0.0.1:8080', always: true, extensions: ['Wappalyzer'] } },
  { id: 'sh0pp1', name: 'shopping', state: 'stopped', by: 'page', tabs: [], applies: { proxy: null, always: true, extensions: [] } },
  { id: 'qz81mm', name: 'quiet-otter', named: false, state: 'stopped', by: 'page', tabs: dtabs(1, 3), applies: { proxy: null, always: true, extensions: [] } },
];
if (DEMO === 'insession') myPid = 4242; // the page opened inside the Work window
async function DEMO_NAMED([action, name, ...more]) {
  if (DEMO === 'down') return { ok: false, error: 'no helper' };
  if (action === 'list') return { ok: true, sessions: demoNamed, default: { name: 'default', named: false, state: DEMO === 'insession-closed' ? 'stopped' : 'running', windows: [{ tabs: dtabs(6, 0) }, { tabs: dtabs(3, 5) }] } };
  await new Promise((r) => setTimeout(r, 900));
  if (DEMO === 'fail') return { ok: false, error: `Could not ${action} ${name}: its browser did not answer within 20 s.` };
  const proxy = more.find((m) => m.startsWith('proxy='))?.slice(6);
  if (action === 'create') demoNamed = [{ id: Math.random().toString(36).slice(2, 8), name, state: more.includes('--window') ? 'window' : 'hidden', by: 'page', tabs: [], applies: { proxy: proxy ?? null, always: true, extensions: [] } }, ...demoNamed];
  else if (action === 'delete') demoNamed = demoNamed.filter((s) => s.name !== name);
  else if (action === 'rename') demoNamed = demoNamed.map((s) => (s.name === name ? { ...s, name: more[0] } : s));
  else if (action === 'shortcut' || action === 'shortcut-remove') demoNamed = demoNamed.map((s) => (s.name === name ? { ...s, shortcut: action === 'shortcut' } : s));
  else demoNamed = demoNamed.map((s) => (s.name !== name ? s : action === 'set' ? { ...s, applies: { ...s.applies, proxy: proxy === 'none' ? null : proxy } } : { ...s, state: { open: 'window', hide: 'hidden', close: 'stopped' }[action] ?? s.state }));
  return { ok: true, session: demoNamed.find((s) => s.name === name) ?? null };
}
function DEMO_NOW() {
  return { shape: [
    { id: 1, tabs: 17, icons: fake(17, 0, (i) => ({ pinned: i < 3, color: i > 4 && i < 9 ? 'blue' : i > 11 ? 'green' : null, asleep: i > 9 })) },
    { id: 2, tabs: 9, icons: fake(9, 3, (i) => ({ asleep: i > 5 })) },
    { id: 3, tabs: 4, icons: fake(4, 6) },
  ], windows: 3, tabs: 30, skipped: 2 };
}
function DEMO_LIST() {
  const t = Date.now();
  const s = (name, ago, wins, more = {}) => ({ name, savedAt: t - ago, windows: wins.length, tabs: wins.reduce((n, w) => n + w.tabs, 0), hosts: [...new Set(wins.flatMap((w) => w.icons.map((i) => new URL(i.url).hostname.replace(/^www\./, ''))))].slice(0, 3), profile: null, pagesCaptured: 0, hasSettings: true, shape: wins, ...more });
  return [
    s('Release week', 42 * 60000, [{ tabs: 41, icons: fake(28, 0, (i) => ({ pinned: i < 4, color: i > 5 && i < 14 ? 'purple' : i > 18 ? 'orange' : null })) }, { tabs: 12, icons: fake(12, 4, (i) => ({ color: i < 5 ? 'cyan' : null })) }, { tabs: 3, icons: fake(3, 7) }], { pagesCaptured: 19, profile: 'Work' }),
    s('Flat hunting', 26 * 3600000, [{ tabs: 14, icons: fake(14, 5, (i) => ({ color: i < 6 ? 'yellow' : null })) }], { pagesCaptured: 6 }),
    s('Reading list', 3 * 86400000, [{ tabs: 8, icons: fake(8, 2) }, { tabs: 5, icons: fake(5, 8) }], { hasSettings: false }),
    s('Tax return 2026', 9 * 86400000, [{ tabs: 6, icons: fake(6, 1, (i) => ({ pinned: i === 0 })) }], { pagesCaptured: 2 }),
    s('Conference talk', 40 * 86400000, [{ tabs: 22, icons: fake(22, 3, (i) => ({ color: i > 8 && i < 16 ? 'red' : null })) }, { tabs: 2, icons: fake(2, 0) }]),
  ];
}
function DEMO_FULL(s) {
  const titles = ['Pull requests', 'Release checklist', 'Build 0.5.0 is green', 'Notes from the review', 'Changelog draft', 'How tab freezing works', 'Issue 214: the popup on small screens'];
  return { version: 2, name: s.name, savedAt: s.savedAt, windows: s.shape.map((w) => ({
    groups: [...new Set(w.icons.map((i) => i.color).filter(Boolean))].map((c) => ({ title: { purple: 'Review', orange: 'Docs', cyan: 'Design', yellow: 'Shortlist', red: 'Slides' }[c] ?? '', color: c })),
    tabs: w.icons.map((i, k, all) => ({ url: i.url, title: titles[k % titles.length], pinned: i.pinned, group: i.color ? [...new Set(all.map((x) => x.color).filter(Boolean))].indexOf(i.color) : null, page: k % 3 === 0 ? {} : null })),
  })) };
}

$('name').value = checkpointName();
// sessions.html?q=<text> arrives with something to find already typed (History links here).
const asked = new URLSearchParams(location.search).get('q');
if (asked) {
  $('sq').value = asked;
  query = asked;
}
refresh();

// The settings panel: opened from the icon by the title, closed by Close, Esc or the icon again.
function settingsOpen(open) {
  $('sSettings').hidden = !open;
  $('sGear').setAttribute('aria-expanded', String(open));
  if (open) $('withPages').focus();
  else $('sGear').focus();
}
$('sGear').addEventListener('click', () => settingsOpen($('sSettings').hidden));
$('sSettingsClose').addEventListener('click', () => settingsOpen(false));
$('sSettings').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); settingsOpen(false); } });

// The proxy of a new session: only when asked for (almost nobody sets one at creation).
$('namedProxyShow').addEventListener('click', () => {
  $('namedProxy').hidden = false;
  $('namedProxyShow').hidden = true;
  $('namedProxy').focus();
});
