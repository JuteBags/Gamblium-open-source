// Headed Brave with real Gamblium pages, a fresh profile and a loopback-only fixture.
// Run node tools/live-ui.mjs after installing dependencies and building the release binary.
// Set GAMBLIUM_BIN to use another build. The path printed contains disposable UI evidence.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { capturePage, restorePage } from '../extension/sessions.js';
const require = createRequire(path.resolve(process.env.QA_DEPS || '.', 'package.json'));
const puppeteer = require('puppeteer-core');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gamblium-ui-'));
console.log(root);
const profile = path.join(root, 'profile');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http
  .createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end('<title>Sample page</title><a id="link" href="/preview">Open preview</a><input id="field">');
  })
  .listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const site = 'http://127.0.0.1:' + server.address().port;
let b, origin, p;
async function launch() {
  const port = 12000 + Math.floor(Math.random() * 12000);
  execFileSync(
    path.resolve(process.env.GAMBLIUM_BIN || 'target/release/gamblium.exe'),
    [
      'launch',
      '--user-data-dir',
      profile,
      '--debug-port',
      String(port),
      '--',
      '--window-size=1220,820',
      'about:blank',
    ],
    { env: { ...process.env, LOCALAPPDATA: root, GAMBLIUM_HOME: path.resolve('.') }, stdio: 'pipe' },
  );
  for (let i = 0; i < 60; i++) {
    try {
      b = await puppeteer.connect({
        browserURL: 'http://127.0.0.1:' + port,
        defaultViewport: { width: 1180, height: 760 },
        protocolTimeout: 15000,
      });
      break;
    } catch {
      await delay(250);
    }
  }
  assert(b?.connected);
  const w = await b.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), {
    timeout: 15000,
  });
  origin = w.url().replace('/background.js', '');
  p = await b.newPage();
  await p.bringToFront();
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
}
const go = async (url) => {
  await p.bringToFront();
  await p.goto(url.startsWith('/') ? origin + url : url, { waitUntil: 'domcontentloaded' });
  await delay(850);
};
const shot = async (name) => p.screenshot({ path: path.join(root, name + '.png') });
const restart = async () => {
  await b.close();
  await delay(1300);
  await launch();
};
try {
  await launch();

  await go('/ui/scratch.html');
  await p.click('#notes');
  await p.keyboard.type('Saved at close');
  await p.close();
  p = await b.newPage();
  await go('/newtab/index.html');
  assert.equal(await p.$eval('#notes', (e) => e.value), 'Saved at close');
  await p.click('#todoText');
  await p.keyboard.type('QA todo');
  await p.keyboard.press('Enter');
  await delay(700);
  const dims = () =>
    p.$eval('[data-widget=notes]', (el) => [el.dataset.w, el.dataset.h, el.offsetWidth, el.offsetHeight]);
  const before = await dims();
  await p.focus('[data-widget=notes] .grip');
  await p.keyboard.press('ArrowDown');
  await delay(600);
  const sized = await dims();
  assert(sized[3] > before[3]);
  await shot('resize');
  await restart();
  await go('/newtab/index.html');
  assert.deepEqual(await dims(), sized);
  assert.equal(await p.$eval('#notes', (e) => e.value), 'Saved at close');
  assert.deepEqual(await p.$$eval('#todo li label', (es) => es.map((e) => e.textContent)), ['QA todo']);
  console.log('PASS 58/59 immediate close, shared notes, to-do and keyboard resize after restart');
  await go('/ui/settings.html#tabs');
  let settings = p.frames().find((f) => f.url().includes('/ui/settings.html'));
  assert(await settings.$eval('#peekOn', (e) => e.checked));
  await go(site + '/main');
  await p.keyboard.press('Tab');
  await p.keyboard.down('Shift');
  await p.mouse.click(30, 16);
  await p.keyboard.up('Shift');
  await delay(1800);

  const preview = p.frames().find((f) => f.url() === site + '/preview');
  assert(preview);
  {
    await p.bringToFront();
    await preview.click('#field');
    await preview.waitForFunction(() => document.activeElement.id === 'field');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.getElementById('gamblium-peek'));
    assert.equal(p.frames().length, 1);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'link');
    console.log('PASS 55 Escape from preview');
  }
  await go('/ui/settings.html#browser');
  const sf = p.frames().find((f) => f.url().includes('/ui/settings.html'));
  await sf.click('#ownBangs');
  await p.keyboard.type('   !local    ' + site + '/search?q=%s   ');
  await p.keyboard.press('Tab');
  await delay(400);
  assert.equal(await sf.$eval('#ownBangs', (e) => e.value), 'local ' + site + '/search?q=%s');
  await go('/newtab/index.html');
  await p.click('#q');
  await p.keyboard.type('!local   blue sky');
  await delay(500);
  await p.keyboard.press('Enter');
  await delay(950);
  assert.equal(p.url(), site + '/search?q=blue%20sky');
  await go('/ui/settings.html#browser');
  const again = p.frames().find((f) => f.url().includes('/ui/settings.html'));
  await again.click('#ownBangs');
  await p.keyboard.down('Control');
  await p.keyboard.press('a');
  await p.keyboard.up('Control');
  await p.keyboard.press('Backspace');
  await p.keyboard.press('Tab');
  await delay(500);
  await go('/newtab/index.html');
  await p.click('#q');
  await p.keyboard.type('!local unknown');
  await delay(500);
  assert.match(await p.$eval('#suggest', (e) => e.innerText), /Search the web/);
  console.log('PASS 57 custom alias, whitespace and removal');
  await go('/ui/settings.html#look');
  const appearance = () => p.frames().find((f) => f.url().includes('/ui/settings.html'));
  let look = appearance();

  await look.click('#presets button');
  await delay(400);
  await look.focus('#sat');
  await p.keyboard.press('Home');
  await delay(500);
  const strength = () => look.$eval('#sat', (e) => e.value);
  assert.equal(await strength(), '0');
  await p.reload();
  await delay(1200);
  look = appearance();
  assert.equal(await strength(), '0');
  await look.click('#ownReset');
  await delay(600);
  assert.equal(await look.evaluate(() => document.documentElement.style.colorScheme), '');
  console.log('PASS 76 preset strength and reset');
  await go('chrome://settings/');
  const sw = await b.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'));
  const w = await sw.worker();
  await w.evaluate(() => chrome.action.openPopup());
  await delay(700);
  const pop = b.targets().find((t) => t.url().includes('popup.html'));
  assert(pop);
  {
    const ui = await pop.asPage();
    await ui.click('[data-go="commandbar"]');
    await delay(900);
    const bt = b.targets().find((t) => t.url().includes('ui/commandbar.html'));
    assert(bt);
    {
      const win = await bt.asPage();
      await win.keyboard.type('save video');
      await delay(600);
      assert.match(await win.$eval('#list .row', (e) => e.innerText), /Only on a web page/);
      await win.keyboard.press('Enter');
      await delay(350);
      assert(!win.isClosed());
      assert.equal(await win.$eval('#list .row', (e) => e.getAttribute('aria-disabled')), 'true');
      await win.keyboard.press('Escape').catch((e) => {
        if (!/closed/i.test(e.message)) throw e;
      });
      await delay(450);
      assert(!b.targets().includes(bt));
      console.log('PASS 54 keyboard search, disabled command and Escape');
    }
  }
  const worker = async () =>
    (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'))).worker();
  async function action(query) {
    const w = await worker();
    await w.evaluate(() => chrome.action.openPopup());
    const pop = await b.waitForTarget((t) => t.url().includes('/popup.html'), { timeout: 3500 });
    const ui = await pop.asPage();
    await ui.waitForSelector('[data-go="commandbar"]', { visible: true, timeout: 3000 });
    await ui.click('[data-go="commandbar"]').catch((e) => {
      if (!/closed/i.test(e.message)) throw e;
    });
    await delay(950);
    const f = p.frames().find((f) => f.url().includes('ui/commandbar.html'));
    if (!f) {
      throw Error('Command bar missing');
    }
    await p.bringToFront();
    await f.focus('#q');
    await f.type('#q', query, { delay: 25 });
    await delay(400);

    const row = await f.$eval('#list .row b', (el) => el.textContent);
    if (row !== query) throw Error('Unexpected action ' + row);
    await p.keyboard.press('Enter');
    await delay(1500);
    if (!f.detached) {
      console.log('feedback', await f.evaluate(() => document.body.innerText.slice(-200)));
      await p.keyboard.press('Escape');
      await delay(350);
    }
  }
  async function tabs() {
    return (await worker()).evaluate(async () =>
      (await chrome.tabs.query({})).map((t) => [
        t.url?.split('/').pop(),
        t.windowId,
        t.active,
        t.splitViewId,
        t.discarded,
        t.frozen,
      ]),
    );
  }
  await go(site + '/one');
  p = await b.newPage();
  await go(site + '/two');
  await delay(900);
  await action('Split with the last tab');
  await delay(1200);
  const panes = async () => (await tabs()).filter((t) => ['one', 'two'].includes(t[0]));
  const split = await panes();
  assert.equal(split.length, 2);
  assert(split[0][3] >= 0 && split[0][3] === split[1][3]);
  await action('Put the other tabs to sleep');
  await delay(2000);
  assert((await panes()).every((t) => !t[4] && !t[5] && t[3] === split[0][3]));
  console.log('PASS 56 both panes kept awake under bulk sleep');
  await action('Leave split view');
  const home = (await panes()).find((t) => t[0] === 'two')[1];
  await action('Focus on this tab');
  assert.notEqual((await panes()).find((t) => t[0] === 'two')[1], home);
  await p.mouse.click(120, 140, { button: 'right' });
  await delay(900);
  const tabMenu = await p.$('::-p-aria(This tab)');
  assert(tabMenu);
  await tabMenu.hover();
  await delay(600);
  const leave = await p.$('::-p-aria(Leave focus)');
  assert(leave);
  await leave.click();
  await delay(1000);
  assert((await panes()).some((t) => t[0] === 'two' && t[1] === home && t[2]));
  console.log('PASS 13 Focus returned to original window');
  await savedFieldChecks();
  if (process.argv.includes('--sessions')) await sessionChecks();
} finally {
  if (b?.connected) await b.close();
  server.close();
}
// The saved-set controls were retired. Exercise the real injected functions
// against a loopback page, including a field whose type changes after save.
async function savedFieldChecks() {
  await go(site + '/form');
  await p.setContent(
    '<label>Draft<input id="draft"></label><label>Card number<input id="billing"></label>' +
      '<input id="p" type="password"><input id="two" autocomplete="one-time-code">' +
      '<input id="key" aria-label="API key"><textarea id="ordinary"></textarea>',
  );
  for (const id of ['draft', 'billing', 'p', 'two', 'key', 'ordinary']) await p.type('#' + id, 'sample-' + id);
  await p.evaluate(() => {
    sessionStorage.setItem('access_token', 'sample-token');
    sessionStorage.setItem('layout', 'wide');
  });
  const state = await p.evaluate(capturePage);
  assert.deepEqual(
    state.fields.map((f) => f.sel),
    ['#draft', '#ordinary'],
  );
  assert.deepEqual(state.sessionStorage, { layout: 'wide' });
  await p.evaluate(() => {
    document.querySelector('#draft').type = 'password';
    for (const el of document.querySelectorAll('input,textarea')) el.value = '';
    sessionStorage.clear();
  });
  state.sessionStorage.access_token = 'old-sample';
  state.fields.push({ sel: '#billing', value: 'old-sample' });
  assert.equal(await p.evaluate(restorePage, state), 1);
  assert.equal(await p.$eval('#ordinary', (el) => el.value), 'sample-ordinary');
  assert(await p.evaluate(() => [...document.querySelectorAll('input')].every((el) => !el.value)));
  assert.deepEqual(await p.evaluate(() => ({ ...sessionStorage })), { layout: 'wide' });
  console.log('PASS 35 saved form and storage exclusions on a live sample page');
}
// Use --sessions to also exercise named profiles with the installed native helper.
// Each pair is stopped before creating the next one to limit memory use.
async function sessionChecks() {
  await go('/ui/sessions.html');
  const f = p.frames().find((f) => f.url().includes('/ui/sessions.html'));
  const cli = (...args) =>
    JSON.parse(
      execFileSync(path.resolve(process.env.GAMBLIUM_BIN || 'target/release/gamblium.exe'), ['cli', ...args], {
        env: { ...process.env, LOCALAPPDATA: root, GAMBLIUM_HOME: path.resolve('.') },
        timeout: 120000,
        encoding: 'utf8',
      }),
    );
  const list = () => cli('list', 'verbose=true').sessions;
  assert.equal(list().length, 0);
  const make = async (name, proxy = '') => {
    await f.click('#newBtn');
    await f.type('#namedName', name);
    if (proxy) {
      await f.click('#namedProxyShow');
      await f.type('#namedProxy', proxy);
    }
    await f.click('#namedHidden');
    await delay(3500);
  };

  const names = Array.from({ length: 6 }, (_, i) => 'qa-project-' + (i + 1));
  const proxies = names.map((_, i) => (i % 2 ? '' : 'http://127.0.0.1:' + (20001 + i)));
  async function waitState(name, state) {
    await f.waitForFunction(
      (name, state) =>
        [...document.querySelectorAll('.nsess')].some(
          (el) => el.querySelector('h3')?.textContent === name && el.innerText.includes(state),
        ),
      { timeout: 75000 },
      name,
      state,
    );
    await delay(400);
  }
  async function stopPair(pair) {
    for (const name of pair) await f.click('[aria-label="Select ' + name + '"]');
    await f.click('::-p-text(Stop 2)');
    for (const name of pair) await waitState(name, 'Stopped');
    await f.click('#namedPicked button.quiet:last-child');
  }
  const oldIds = new Map();
  function check(i) {
    const name = names[i],
      row = list().find((s) => s.name === name);
    assert(row.folder.startsWith(root + path.sep));
    assert.equal(row.state, 'hidden');
    assert.equal(row.applies.proxy || '', proxies[i]);
    if (oldIds.has(name)) assert.equal(oldIds.get(name), row.id);
    else oldIds.set(name, row.id);
  }
  try {
    await f.click('#newBtn');
    await f.type('#namedName', 'cancel-test');
    await f.click('#namedProxyShow');
    await f.type('#namedProxy', 'http://127.0.0.1:20123');
    await f.click('#namedCancel');
    await f.click('#newBtn');
    assert(
      await f.evaluate(
        () =>
          document.querySelector('#namedProxy').hidden &&
          !document.querySelector('#namedName').value &&
          !document.querySelector('#namedProxy').value,
      ),
    );
    await p.keyboard.press('Escape');
    console.log('PASS clean cancel');
    for (let i = 0; i < 6; i++) {
      await make(names[i], proxies[i]);
      await waitState(names[i], 'No window');
      check(i);
      console.log('created', i + 1);
      if (i % 2) await stopPair(names.slice(i - 1, i + 1));
    }
    assert.equal(new Set(list().map((s) => s.folder)).size, 6);
    await shot('six');
    for (let i = 0; i < 6; i++) {
      const button = '[aria-label="More for ' + names[i] + '"]';
      await f.$eval(button, (el) => el.scrollIntoView({ block: 'center' }));
      await delay(450);
      await f.click(button);
      await f.waitForSelector('.rowmenu-list', { visible: true });
      await f.click('::-p-text(Start unseen)');
      await waitState(names[i], 'No window');
      check(i);
      console.log('reopened', i + 1);
      if (i % 2) await stopPair(names.slice(i - 1, i + 1));
    }
    assert(list().every((s) => s.state === 'stopped'));
    console.log('PASS 32/34 six session UI profiles and proxy isolation');
  } catch (err) {
    console.log(await f.evaluate(() => document.body.innerText.slice(-550)));
    throw err;
  } finally {
    for (const r of list())
      if (r.folder.startsWith(root + path.sep) && r.name.startsWith('qa-') && r.state != 'stopped')
        cli('close', r.name, '--keep-unpacked');
  }
}
