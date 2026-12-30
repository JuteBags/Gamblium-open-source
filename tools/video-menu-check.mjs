// "Download video…" can be reached (issue #35), headless: a player that cancels the right-click for
// a menu of its own, one whose video lies off to the side until it plays, a post in a feed, and a
// player in a frame from another address (through the toolbar menu's message).
// Usage: GAMBLIUM_HOME=<checkout> node tools/video-menu-check.mjs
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
const own = 'oncontextmenu="event.preventDefault(); window.theirs = (window.theirs || 0) + 1"';
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    if (q.url === '/player') return res.end(`<title>P</title><div ${own}><video width="640" height="360" style="background:#222"></video></div>`);
    if (q.url === '/cued') return res.end(`<title>C</title><div class="html5-video-player" ${own} style="position:relative;width:640px;height:360px;background:#333;overflow:hidden"><video style="position:absolute;top:-2000px" width="640" height="360"></video></div>`);
    if (q.url === '/call') return res.end(`<title>Call</title><div ${own}><video id="v" width="640" height="360"></video></div><script>v.srcObject = document.createElement('canvas').captureStream()</script>`);
    if (q.url === '/framed') return res.end(`<title>F</title><iframe src="http://localhost:${s.address().port}/player" width="700" height="400"></iframe>`);
    res.end('<title>x</title>');
  }).listen(0, '127.0.0.1', () => r(s));
});
const base = `http://127.0.0.1:${site.address().port}`;
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-vmenu-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: { width: 1000, height: 700 } }).catch(() => null); if (!browser) await sleep(250); }
try {
  const ui = await browser.newPage();
  // The extension may still be loading right after the start: try until its page opens.
  for (let i = 0; ; i++) { try { await ui.goto(`chrome-extension://${EXT}/ui/macros.html?raw`); break; } catch (e) { if (i >= 20) throw e; await sleep(250); } }
  const page = await browser.newPage();
  const ours = () => page.evaluate(() => document.querySelectorAll('gamblium-menu').length);
  const theirs = () => page.evaluate(() => window.theirs || 0);
  const right = async () => { await page.mouse.click(300, 200, { button: 'right' }); await sleep(400); };
  await page.goto(base + '/player');
  await right();
  check('a player with its own menu: the first right-click is ours', (await ours()) === 1 && (await theirs()) === 0);
  await right();
  check('the second is the player\'s', (await theirs()) === 1 && (await ours()) === 0, `${await ours()} ours, ${await theirs()} theirs`);
  await page.goto(base + '/cued');
  await right();
  check('a video that has not started: ours', (await ours()) === 1);
  await page.goto(base + '/call', { waitUntil: 'domcontentloaded' });
  await sleep(300);
  await right();
  check('a live call keeps its own menu', (await theirs()) === 1 && (await ours()) === 0);
  await page.goto(base + '/framed');
  const tabId = await ui.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, page.url());
  const r = await ui.evaluate((tabId) => chrome.runtime.sendMessage({ type: 'media-sheet', tabId }), tabId);
  await sleep(1500);
  const sheet = page.frames().find((f) => f.url().includes('ui/mediasave.html'));
  check('a player in a frame: the toolbar menu opens the sheet for the page', r?.ok === true && !!sheet && new URL(sheet.url()).searchParams.get('url') === page.url(), sheet?.url().slice(0, 140) || JSON.stringify(r));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
