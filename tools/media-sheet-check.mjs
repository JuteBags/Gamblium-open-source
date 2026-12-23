// The save sheet (ui/mediasave.html) is web-accessible, so a website can frame it with an address
// of its choosing. Checked headless: framed by a website without a ticket, or with a made-up one,
// it is refused before anything reaches the helper; with the ticket our own right-click menu gets
// (asked from the content script's world, as menu.js does) it works.
// Usage: GAMBLIUM_HOME=<checkout> node tools/media-sheet-check.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const EXT = 'pbgbdlkcienglhbfadbjolphinilbpia';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const site = await new Promise((r) => {
  const s = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>evil</title><video width=320 height=180></video>'); }).listen(0, '127.0.0.1', () => r(s));
});
const page0 = `http://127.0.0.1:${site.address().port}/`;
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-sheet-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!browser) await sleep(250); }
const sheetText = async (page) => {
  for (let i = 0; i < 160; i++) {
    await sleep(250);
    const f = page.frames().find((fr) => fr.url().startsWith(`chrome-extension://${EXT}/ui/mediasave.html`));
    if (f) { const t = await f.evaluate(() => document.body.innerText).catch(() => ''); if (t && !/^\s*$/.test(t) && !/Reading/i.test(t)) return t; }
  }
  return '';
};
try {
  await sleep(3000); // a new profile's first start may reload the extension once
  const page = await browser.newPage();
  await page.goto(page0);
  const frameIt = (u) => page.evaluate((src) => { document.querySelectorAll('iframe').forEach((f) => f.remove()); const f = document.createElement('iframe'); f.src = src; f.style.cssText = 'width:400px;height:300px'; document.body.append(f); }, u);
  const sheet = (t) => `chrome-extension://${EXT}/ui/mediasave.html?url=${encodeURIComponent('https://www.youtube.com/watch?v=jNQXAC9IVRw')}${t ? `&t=${t}` : ''}`;

  await frameIt(sheet(''));
  let t = await sheetText(page);
  check('framed by a website without a ticket: refused', /right-click menu/i.test(t), t.slice(0, 120).replace(/\s+/g, ' '));
  await frameIt(sheet('00000000-0000-4000-8000-000000000000'));
  t = await sheetText(page);
  check('with a made-up ticket: refused', /right-click menu/i.test(t), t.slice(0, 120).replace(/\s+/g, ' '));

  // Our content script's world on this page: ask for a ticket as menu.js does.
  const cdp = await page.createCDPSession();
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', (e) => worlds.push(e.context));
  await cdp.send('Runtime.enable');
  await sleep(500);
  const ours = worlds.find((c) => c.auxData?.type === 'isolated' && c.origin?.includes(EXT) || c.name?.toLowerCase().includes('gamblium'));
  const r = await cdp.send('Runtime.evaluate', { contextId: ours?.id, awaitPromise: true, returnByValue: true, expression: 'chrome.runtime.sendMessage({ type: "media-ticket", url: location.href })' });
  const ticket = r.result?.value?.ticket;
  check('our menu\'s world gets a ticket for this tab', /^[0-9a-f-]{36}$/.test(ticket || ''), JSON.stringify(r.result?.value || r.exceptionDetails?.exception?.description || r.exceptionDetails?.text));
  // A ticket is for the page it was asked on: the sheet for another address is still refused.
  await frameIt(sheet(ticket));
  t = await sheetText(page);
  check('a ticket for this page does not open another address', /right-click menu/i.test(t), t.slice(0, 100).replace(/\s+/g, ' '));
  await frameIt(`chrome-extension://${EXT}/ui/mediasave.html?url=${encodeURIComponent(page0)}&t=${ticket}`);
  t = await sheetText(page);
  check('with the real ticket the sheet goes on (no refusal)', t && !/right-click menu/i.test(t), t.slice(0, 120).replace(/\s+/g, ' '));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
