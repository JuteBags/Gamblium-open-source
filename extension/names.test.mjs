// One name per action: what the command bar, the toolbar menu and the right-click menu call the
// same thing. The menus are read from their source (they need a browser to run).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIONS } from './commandbar.js';
import { TITLES } from './routes.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const unquote = (s) => s.replace(/\\'/g, "'");
/** id -> every label it is given. */
function labels(source, pattern) {
  const out = new Map();
  for (const [, id, a, b] of source.matchAll(pattern)) out.set(id, (out.get(id) || new Set()).add(a !== undefined ? unquote(a) : b));
  return out;
}
const popupSource = read('./popup.js');
const popup = labels(popupSource.slice(popupSource.indexOf('const MENU = ['), popupSource.indexOf('\n];', popupSource.indexOf('const MENU = ['))), /\['([\w-]+)', (?:'((?:[^'\\]|\\.)*)'|"([^"]*)"),/g);
const menu = labels(read('./content/menu.js'), /\bid: '([\w-]+)', label: (?:'((?:[^'\\]|\\.)*)'|"([^"]*)")/g);

// command bar id -> [toolbar menu id, right-click id]
const SAME = {
  'video-save': ['video', 'video-save'], shot: ['shot', 'shot'], 'image-text': [null, 'image-ocr'], 'awake-tab': [null, 'awake-tab'],
  'watch-page': ['watch', 'watch-page'], record: ['record'], phone: ['phone'], 'clean-link': [null, 'link-copy-clean'], markdown: ['markdown', 'page-markdown'],
  'lyrics-now': [null, 'video-lyrics'], 'pip-now': [null, 'video-pip'], split: [null, 'tab-split'], unsplit: [null, 'tab-unsplit'],
  'new-tab': ['tab'], window: ['window'], private: ['private'], tor: ['tor'], isolated: ['isolated'], forked: ['forked'],
  'sleep-others': [null, 'sleep-others'], 'group-sleep': [null, 'group-sleep'], 'space-new': [null, 'space-new'],
  tabs: ['dashboard', 'open-dashboard'], downloads: ['downloads'], watching: ['watching'], macros: ['macros'], security: ['security'], pentest: ['pentest', 'pentest'],
  settings: ['ours', 'open-settings'], 'browser-settings': ['settings'], shortcuts: ['shortcuts'], extensions: ['extensions'], passwords: ['passwords'], clear: ['clear'],
};

test('the same action has the same name in the command bar and both menus', () => {
  for (const [id, [inPopup, inMenu]] of Object.entries(SAME)) {
    const title = ACTIONS.find((a) => a.id === id)?.title;
    assert.ok(title, `the command bar has ${id}`);
    for (const [where, map, key] of [['toolbar menu', popup, inPopup], ['right-click menu', menu, inMenu]]) {
      if (!key) continue;
      const names = [...(map.get(key) || [])].filter((n) => !(key === 'space-new' && n === 'Start a space with this tab')); // the first one starts from the tab
      assert.deepEqual(names, [title], `${id} in the ${where}`);
    }
  }
});

test('no toolbar menu row has two names, and the pages keep theirs', () => {
  for (const [id, names] of popup) assert.equal(names.size, 1, `${id}: ${[...names].join(' / ')}`);
  for (const [id, page] of [['tabs', 'tabs'], ['downloads', 'downloads'], ['phone', 'phone'], ['security', 'security'], ['shortcuts', 'shortcuts'], ['sessions', 'sessions'], ['history', 'history']])
    assert.equal(TITLES[page], ACTIONS.find((a) => a.id === id).title);
});

test('Tor is never called a VPN in the command bar, and ids are unique', () => {
  for (const a of ACTIONS) assert.ok(!/vpn/i.test(`${a.title} ${a.about} ${a.words}`), a.id);
  assert.equal(new Set(ACTIONS.map((a) => a.id)).size, ACTIONS.length);
});

test('one word for each thing: saved tabs, in the background, session', () => {
  // Visible text only: comments and internal names (space-container) keep the old words.
  const visible = (f) => read(f).replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*(\*|\/\*).*$/gm, '').replace(/(^|\s)\/\/ .*$/gm, '');
  for (const f of ['./popup.html', './popup.js', './commandbar.js', './rules.js', './ui/settings.html', './ui/sessions.html', './ui/sessions.js', './ui/history.js', './ui/dashboard.html', './newtab/index.html', './newtab/logic.js'])
    assert.doesNotMatch(visible(f), /tab sets?\b|saved sets?\b|saved sessions?\b|put away|background level|frozen while hidden|own container|a container of|In the container|textContent: 'Container'/i, f);
});
