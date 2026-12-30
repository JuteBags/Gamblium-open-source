// First run in three steps: you (name, light or dark), your things (import, sites), ready. What is
// asked sits on the left of the card, the choices on the right. Everything else has a default and
// its place in Settings. Opened once per profile by the background
// while storage "onboarded" is not true. Every choice is saved the moment it
// is made, so closing the tab loses nothing; "onboarded" is set when the
// person finishes or skips.
import { readPrefs, greeting, timeOptions, isPinned, togglePin, ENGINES, STARTERS, DEFAULT_LAYOUT } from '../newtab/logic.js';
import { lookOf } from './pages-logic.js';
import { siteIcon, siteIconEl } from '../site-icons.js';
import './address.js'; // shown under the clean address

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const make = (tag, props = {}, children = []) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...[].concat(children));
  return e;
};
const helper = async (request) => {
  try {
    return (await chrome.runtime.sendMessage({ type: 'native', request })) ?? { ok: false };
  } catch {
    return { ok: false };
  }
};
const local = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage is blocked; extension storage still has it.
  }
};

// ---- what is being chosen

const stored = await chrome.storage.local.get({ newtab: null, colours: null, lookOwnKeys: [], newtabBefore: null });
let prefs = readPrefs(stored.newtab);
// This window's own card places stay its own (owner, Nov 16 2026: what a session chose wins), and
// what it had is kept before the onboarding changes anything here (review 10, H15).
const ownKeys = new Set(Array.isArray(stored.lookOwnKeys) ? stored.lookOwnKeys : []);
if (!stored.newtabBefore && stored.newtab) chrome.storage.local.set({ newtabBefore: { at: Date.now(), newtab: stored.newtab, lookOwnKeys: [...ownKeys] } }).catch(() => {});
// The cards this update shows by default (owner, Nov 16 2026), switched on as well as placed (H16).
const DEFAULT_ON = ['closed', 'status', 'browsers', 'notes', 'todo'];
const withDefaultCards = (w) => ({ ...(w || {}), ...Object.fromEntries(DEFAULT_ON.map((k) => [k, true])) });
// One merge per onboarding run, not per write (review 10, H5): sessions merge once for this id.
// A later visit of the page keeps the id of the run that is already in global memory.
// Older global memory of this form has no run id: its version stands for it (as in followGlobal).
const known = await helper({ type: 'global-get' });
const runOf = (g) => (g?.look?.merge >= 2 ? g.look.mergeRun || g.version : null);
let mergeRun = runOf(known?.global) || Date.now();
// A window with nothing of its own yet starts from global memory, not from defaults (H17).
if (!stored.newtab && known?.global?.look?.newtab) prefs = readPrefs(known.global.look.newtab);
// The default cards, once, before the card screen is drawn: what the person then ticks or
// unticks there stands. A window that chose its own cards keeps them.
if (!ownKeys.has('widgets')) prefs.widgets = withDefaultCards(prefs.widgets);
let theme = 'moon-dark';
let colours = stored.colours; // {accent, bg} when the person made their own
let bringShown = false;

// Onboarding's choices are the browser's: global memory (helper), read by every session.
// Written at most once a second while choosing (review 10, H5: every keystroke made a new version
// that every session merged again), and always when the onboarding is finished.
let globalTimer = null;
function keepGlobalSoon() {
  clearTimeout(globalTimer);
  globalTimer = setTimeout(keepGlobal, 1200);
}
async function keepGlobal() {
  clearTimeout(globalTimer);
  // An onboarding tab in another window that wrote first set the run: this one joins it, so
  // sessions merge once (review 10, H5).
  const now = await helper({ type: 'global-get' });
  mergeRun = runOf(now?.global) || mergeRun;
  // The default card layout of this update (owner, Nov 16 2026), for every session; the default
  // cards on for all even when this window chose its own.
  const newtab = { ...prefs, layout: DEFAULT_LAYOUT, widgets: ownKeys.has('widgets') ? withDefaultCards(prefs.widgets) : prefs.widgets };
  delete newtab.notes;
  delete newtab.todos;
  // merge 2: every session follows this once more, its own keys set aside (background.js followGlobal).
  await helper({ type: 'global-set', look: { newtab, colours: colours ?? null, merge: 2, mergeRun } });
}
function keepPrefs() {
  // This update's default cards here too, unless this window placed or chose its own.
  if (!ownKeys.has('layout')) prefs.layout = DEFAULT_LAYOUT;
  chrome.storage.local.set({ newtab: prefs });
  local('gamblium.newtab', JSON.stringify(prefs));
  keepGlobalSoon();
}

// ---- the look, on this page now and on the browser at its next start

function wear() {
  const s = root.style;
  for (const p of ['--bg', '--accent', '--hi']) s.removeProperty(p);
  if (colours?.bg) s.setProperty('--bg', colours.bg);
  if (colours?.accent) {
    s.setProperty('--accent', colours.accent);
    s.setProperty('--hi', colours.accent);
  }
  const look = colours?.bg ? lookOf(colours.bg) : theme === 'moon-light' ? 'light' : 'dark';
  root.dataset.look = look;
  // Own colours are neither of the two themes, so neither card is marked.
  for (const r of document.querySelectorAll('input[name="look"]')) r.checked = !colours && r.value === theme;
  $('nightRow').hidden = look !== 'dark';
  return look;
}
async function keepLook() {
  const look = wear();
  await chrome.storage.local.set({ colours: colours ?? null });
  local('gamblium.colours', colours ? JSON.stringify(colours) : null);
  keepGlobal();
  // The preset decides the frame; with own colours the launcher derives it from them.
  helper({ type: 'brand-set', theme: look === 'light' ? 'moon-light' : 'moon-dark', darkPages: look === 'dark' && $('night').checked });
}
for (const r of document.querySelectorAll('input[name="look"]')) {
  r.addEventListener('change', () => {
    theme = r.value;
    colours = null;
    keepLook();
  });
}
$('night').addEventListener('change', keepLook);

// ---- name: the top of a new tab, greeting you as you type

function paintHello() {
  const now = new Date();
  $('pHello').textContent = greeting(now.getHours(), prefs.name);
  $('pDate').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  $('pTime').textContent = new Intl.DateTimeFormat([], timeOptions(prefs.clock)).format(now).replace(/\s?[AP]M$/i, '');
}
if (!prefs.search) prefs.search = ENGINES[0].id; // the first one unless another is chosen on the last step
$('engine').replaceChildren(...ENGINES.map((e) => new Option(e.name, e.id, false, e.id === prefs.search)));
$('engine').addEventListener('change', () => {
  prefs.search = $('engine').value;
  keepPrefs();
});
$('name').value = prefs.name;
$('name').addEventListener('input', () => {
  prefs.name = $('name').value.trim().slice(0, 30);
  keepPrefs();
  paintHello();
});

// ---- sites you use most: they become tiles on the new tab page

$('starters').replaceChildren(...STARTERS.map((site) => {
  const box = make('input', { type: 'checkbox', checked: isPinned(prefs.pins, site.url) });
  box.addEventListener('change', () => {
    prefs.pins = togglePin(prefs.pins, site, box.checked);
    keepPrefs();
  });
  const mark = siteIcon(site.url);
  const badge = make('span', { className: 'mono', ariaHidden: 'true' }, mark ? [siteIconEl(mark, 24)] : []);
  if (!mark) badge.textContent = site.title[0];
  return make('li', {}, make('label', {}, [box, badge, site.title, make('span', { className: 'tick', ariaHidden: 'true' })]));
}));

// ---- the screens

const SCREENS = {
  you: { title: 'What should I call you?', line: 'Only to greet you on new tabs. Your name stays on this computer. Then pick a light.' },
  things: { title: 'Bring your things?', line: 'Passwords, bookmarks and history come over from your other browser. The sites you tick become tiles on your new tab.' },
  done: { title: 'Ready.', line: 'The window\'s frame and tabs take the new look the next time Gamblium starts.', next: 'Open a new tab' },
};
const ORDER = Object.keys(SCREENS);
let at = 'you';

function paintDots() {
  $('dots').replaceChildren(...ORDER.map((id) => make('li', { className: id === at ? 'on' : '' })));
  $('count').textContent = `${ORDER.indexOf(at) + 1} of ${ORDER.length}`;
}
function show(id) {
  at = id;
  const s = SCREENS[id];
  for (const step of document.querySelectorAll('.step')) step.hidden = step.dataset.id !== id;
  $('title').textContent = id === 'done' && prefs.name ? `Ready, ${prefs.name}.` : s.title;
  $('line').textContent = s.line;
  $('next').textContent = s.next ?? 'Next';
  $('back').disabled = ORDER[0] === id;
  $('said').textContent = '';
  if (id === 'things' && !bringShown) {
    bringShown = true;
    import('./bring.js').then((m) => m.renderBring($('bringBox')));
  }
  paintDots();
  (id === 'you' ? $('name') : $('title')).focus();
}
const done = () => chrome.storage.local.set({ onboarded: true });
async function finish() {
  // Finished with nothing changed still writes global memory: otherwise the onboarding came back
  // at every start, for good (review 10, H2).
  await keepGlobal();
  await done();
  location.replace(chrome.runtime.getURL('newtab/index.html'));
}
async function forward() {
  if (at === 'done') return finish();
  show(ORDER[ORDER.indexOf(at) + 1]);
}
$('next').addEventListener('click', forward);
$('back').addEventListener('click', () => {
  show(ORDER[Math.max(0, ORDER.indexOf(at) - 1)]);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'name') forward();
});
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', async () => {
  await keepGlobal();
  await done();
  chrome.tabs.create({ url: chrome.runtime.getURL(b.dataset.open) });
});
$('restart').addEventListener('click', async () => {
  await done();
  const r = await helper({ type: 'restart' });
  if (r.ok === false) $('said').textContent = 'Gamblium could not restart itself. Close it and open it again to see the new look on the window.';
});

wear();
paintHello();
show('you');
