import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggest, asAddress, fit } from './commandbar.js';

const tabs = [
  { id: 1, windowId: 9, title: 'Pull requests · JuteBags/Gamblium', url: 'https://github.com/JuteBags/Gamblium/pulls' },
  { id: 2, windowId: 9, title: 'Inbox (3) - Gmail', url: 'https://mail.google.com/mail/u/0/' },
];

test('actions, tabs, an address or a search', () => {
  assert.equal(suggest('sleep', tabs)[0].id, 'sleep-others');
  assert.equal(suggest('downl', tabs)[0].title, 'Downloads');
  const gm = suggest('gmail', tabs);
  assert.equal(gm[0].kind, 'tab');
  assert.equal(gm[0].tabId, 2);
  assert.equal(gm.at(-1).kind, 'search');
  assert.equal(suggest('github.com/rust-lang', tabs)[0].url, 'https://github.com/rust-lang');
  const pip = suggest('pip', tabs).filter((l) => l.kind === 'action');
  assert.deepEqual(pip.map((l) => l.id), ['pip-now', 'pip-off', 'pip-on']); // popping out now comes first
  const s = suggest('how tall is everest', tabs);
  assert.deepEqual([s.length, s[0].kind, s[0].query], [1, 'search', 'how tall is everest']);
  assert.ok(suggest('', tabs).every((l) => l.kind === 'action'));
  assert.ok(suggest('', tabs).length <= 9);
});

test('what counts as an address', () => {
  assert.equal(asAddress('example.org'), 'https://example.org');
  assert.equal(asAddress('localhost:3000/x'), 'http://localhost:3000/x');
  assert.equal(asAddress('chrome://gpu'), 'chrome://gpu');
  assert.equal(asAddress('two words'), null);
  assert.equal(asAddress('v1.2'), null);
  assert.equal(asAddress('file.txt'), 'https://file.txt'); // a dotted name: taken as a site
  assert.equal(fit('dl', 'Downloads files'), 0);
  assert.ok(fit('down', 'Downloads') > fit('load', 'Downloads'));
});

// Every feature can be found (Dec 29 2026): what a person would type -> what must come first.
const PHRASES = {
  'save video': 'video-save', screenshot: 'shot', 'read text from image': 'image-text', 'send to my phone': 'phone', record: 'record',
  'watch for changes': 'watch-page', 'stay awake': 'awake-tab', tor: 'tor', 'new session': 'isolated', fork: 'forked', pentest: 'pentest',
  'merge pdf': 'pdf', focus: 'focus', volume: 'mute', 'clean link': 'clean-link', markdown: 'markdown', 'closed group': 'reopen-group',
  magnet: 'add-download', memory: 'tabs', downloads: 'downloads', settings: 'settings', shortcuts: 'shortcuts', import: 'bring',
  'delete history': 'clear', agent: 'sessions',
};
const page = { web: true, video: true, sound: true, space: false, closedGroups: [], macros: [] };

test('25 plain phrases each find their action first, on a page and before the page is known', () => {
  for (const [phrase, id] of Object.entries(PHRASES))
    for (const ctx of [null, page]) assert.equal(suggest(phrase, [], 9, ctx)[0].id, id, phrase);
});

test('an action the page cannot do is listed greyed, with the reason', () => {
  const first = (q, ctx) => suggest(q, [], 9, ctx)[0];
  assert.equal(first('save video', { ...page, video: false }).why, 'No video on this page');
  assert.equal(first('save video', { ...page, video: undefined }).why, ''); // not known: never greyed by a guess
  assert.equal(first('save video', page).why, '');
  assert.equal(first('screenshot', { web: false }).why, "Not on the browser's own pages");
  assert.equal(first('screenshot', { web: false, ours: true }).why, '');
  assert.equal(first('record', { web: false, ours: true, newTab: true }).why, '');
  assert.equal(first('closed group', page).why, 'No group was closed lately');
  // With nothing typed only what works here shows.
  assert.ok(suggest('', [], 9, { web: false }).every((l) => !l.why));
  assert.equal(suggest('', [], 9, page)[0].id, 'shot');
});

test('names follow the state; closed groups, macros and a pasted magnet link get their own lines', () => {
  const ctx = { ...page, awakeTab: true, split: true, closedGroups: [{ id: 'g1', title: 'Work', tabs: 4 }], macros: [{ id: 'm1', name: 'Weekly report' }] };
  assert.equal(suggest('stay awake', [], 9, ctx)[0].title, 'Let this tab rest');
  assert.ok(suggest('leave split', [], 9, ctx).some((l) => l.id === 'unsplit'));
  assert.ok(!suggest('leave split', [], 9, page).some((l) => l.id === 'unsplit'));
  const g = suggest('reopen', [], 9, ctx)[0];
  assert.deepEqual([g.title, g.note, g.do.message.id], ['Reopen a closed group: Work', '4 tabs', 'g1']);
  assert.equal(suggest('weekly', [], 9, ctx)[0].do.message.id, 'm1');
  const m = suggest('magnet:?xt=urn:btih:abc', tabs);
  assert.deepEqual([m.length, m[0].do.on, m[0].do.url], [1, 'torrent', 'magnet:?xt=urn:btih:abc']);
});
