// Offline browser regression checks. Run with node tools/library-quality.mjs.
// Pass --pages to also smoke-test standalone pages against the same fake APIs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = fileURLToPath(new URL('../extension/', import.meta.url));
const executablePath = process.env.BROWSER_EXE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--disable-sync'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.setRequestInterception(true);
page.on('request', r => {
  const u = new URL(r.url());
  const file = path.resolve(root, '.' + u.pathname);
  if (u.origin !== 'https://fixture.invalid' || !file.startsWith(root) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return r.abort();
  const type = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' };
  return r.respond({ contentType: type[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
});
await page.evaluateOnNewDocument(() => {
  const event = { addListener() {}, removeListener() {} };
  const storage = { get: async x => typeof x === 'object' && !Array.isArray(x) ? x : {}, set: async () => {} };
  const items = [{ id: '1', url: 'https://sample.invalid/', title: 'Sample', lastVisitTime: Date.now() }];
  window.replies = [];
  window.deleted = [];
  Object.assign(chrome, {
    runtime: { getURL: s => location.origin + '/' + s, getManifest: () => ({version:'1.0'}), onMessage: event,
      connect: () => ({ postMessage() {}, onDisconnect: event, onMessage: event }),
      sendMessage: async m => {
        if (m.request?.type === 'named-sessions') return new Promise(resolve => replies.push(resolve));
        if (m.type === 'session-list') return [];
        if (m.type === 'session-urls') return { 'sample.invalid': ['Reading list'] };
        return { ok: false, error: 'Offline preview' };
      }
    },
    tabs: { query: async () => [], getCurrent: async () => null, getZoom: async () => 1,
      onRemoved: event, onCreated: event, onAttached: event, onDetached: event, onActivated: event, onUpdated: event },
    commands: { getAll: async () => [] },
    sessions: { getRecentlyClosed: async () => [] },
    storage: { local: storage, session: storage, sync: storage, onChanged: event },
    windows: { getCurrent: async () => ({ id: 1 }) },
    downloads: { search: async () => [], onCreated: event, onChanged: event },
    history: {
      search: async ({ text }) => {
        if (text === 'slow') return new Promise((_, reject) => { window.rejectOld = () => reject(Error('Old failure')); });
        if (text === 'bad') throw Error('Search failed');
        return items;
      },
      deleteUrl: async ({ url }) => { deleted.push(url); throw Error('Removal failed'); },
    },
  });
});
async function open(name, query = '') {
  await page.goto('https://fixture.invalid/ui/' + name + '.html?raw' + query);
}
const checks = [];
function check(name, ok) {
  console.log(ok ? 'PASS' : 'FAIL', name);
  checks.push(ok);
}
try {
  page.setDefaultTimeout(4000);
  await open('history');
  await page.waitForSelector('#days .rowmenu');
  check('Saved sets are labelled without linking to a retired panel', await page.$eval('#days .where', e =>
    e.innerText.includes('Reading list') && !e.querySelector('a')));
  const search = text => page.$eval('#hq', (e, s) => { e.value = s; e.dispatchEvent(new Event('input')); }, text);
  await search('slow');
  await search('new');
  await page.evaluate(() => rejectOld());
  check('An old search error cannot overwrite newer results', await page.$eval('#said', e => e.hidden));
  await search('bad');
  check('A failed query hides unrelated previous results', await page.$eval('#days', e => !e.childElementCount));
  await search('');
  const remove = async () => {
    await page.click('#days .rowmenu');
    await page.click('.rowmenu-list .danger');
  };
  await remove();
  await page.click('#toast button');
  await page.waitForSelector('#days .rowmenu');
  check('Undo cancels removal', await page.evaluate(() => !deleted.length));
  await remove();
  await page.waitForFunction(() => deleted.length === 1, { timeout: 8500 });
  await page.waitForFunction(() => !!document.querySelector('#days .rowmenu'));
  check('A failed removal restores the row and explains why', await page.evaluate(() =>
    !!document.querySelector('#days .rowmenu') && !document.getElementById('said').hidden));
  await open('sessions');
  await page.waitForFunction(() => replies.length === 1);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => replies.length === 2);
  await page.evaluate(() => replies[1]({ok:true, sessions:Array.from({length:6}, (_,i) => ({
    id:'abcde'+i, name:'Project '+i, state:'stopped', tabs:[], applies:{extensions:[]}
  }))}));
  await page.waitForFunction(() => document.querySelectorAll('#namedRows > li').length === 6);
  await page.evaluate(() => replies[0]({ok:true,sessions:[]}));
  check('Six sessions survive a late empty refresh', await page.$$eval('#namedRows > li', els => els.length === 6));
  await page.$eval('#file', input => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['{'], 'broken.json'));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change'));
  });
  await page.waitForSelector('#said.bad');
  check('Invalid saved tabs show a readable error', await page.$eval('#said', e => e.innerText.includes('Gamblium')));
  await page.type('#nq', 'Project 3');
  check('Filter by project name', await page.$$eval('#namedRows > li', els => els.length === 1 && els[0].innerText.includes('Project 3')));
  await page.evaluate(() => {
    window.actions = [];
    chrome.runtime.sendMessage = async ({request}) => {
      const [action, id] = request.args;
      if (action === 'list') return {ok:true, sessions:[{
        id:'abcde3', name:'Project 3', state:'window', tabs:[], applies:{extensions:[]}
      }]};
      actions.push([action, id]);
      return {ok:false, error:'Could not close'};
    };
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForSelector('#activeRows .npick');
  await page.$eval('#activeRows .npick', e => e.click());
  await page.click('#namedPicked button');
  await page.waitForSelector('#namedSaid:not([hidden])');
  check('Bulk stop reports a helper failure', await page.$eval('#namedSaid', e => e.classList.contains('bad')));
  await page.click('#namedPicked .ending');
  await page.click('#namedPicked .danger');
  await page.waitForFunction(() => actions.length >= 2);
  check('Failed stop blocks delete', await page.evaluate(() =>
    actions.length === 2 && actions.every(([op, id]) => op === 'close' && id === '#abcde3')));
  if (process.argv.includes('--pages')) {
    // No external navigations, live account actions or native helper calls.
    const screens = fs.readdirSync(path.join(root, 'ui'))
      .filter(name => name.endsWith('.html') && name !== 'pentest.html')
      .map(name => 'ui/' + name)
      .concat(['popup.html', 'newtab/index.html', 'pdf/viewer.html', 'phone/phone.html']);
    for (const file of screens) {
      const before = errors.length;
      await page.setViewport({width:1280, height:800});
      await page.goto('https://fixture.invalid/' + file + '?raw&demo', { waitUntil: 'domcontentloaded' });
      const fits = [];
      for (const width of [1280, 640]) {
        await page.setViewport({width, height:800});
        fits.push(await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return document.documentElement.scrollWidth <= innerWidth;
        }));
      }
      check(file + ' startup and document width', before === errors.length && fits.every(Boolean));
    }
  }
  check('No uncaught page errors', !errors.length);
  if (errors.length) console.log(errors);
  assert.ok(checks.every(Boolean), 'Library regression checks failed');
} finally {
  await browser.close();
}
