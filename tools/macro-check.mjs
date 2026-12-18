// Record and replay end to end, headless (extension/macro.js, content/recorder.js): a local shop
// is used by real input while recording; the recording is checked (steps, no password value kept),
// saved, replayed in a new tab to the same end state, and a broken macro stops at its step.
// Usage: GAMBLIUM_HOME=<checkout> node tools/macro-check.mjs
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

const SECRET_PW = 'hunter2-' + Date.now();
const carts = [];
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    const u = new URL(q.url, 'http://x');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    if (u.pathname === '/') return res.end(`<title>Shop</title><h1>Shop</h1><form action="/search"><input id="q" name="q" placeholder="Search books"><button>Search</button></form><p><label for="pw">Password</label><input id="pw" type="password"></p>`);
    if (u.pathname === '/search') return res.end(`<title>Results</title><h1>Results for ${u.searchParams.get('q')}</h1><a href="/book?id=7">The Rust Book</a>`);
    if (u.pathname === '/book') return res.end(`<title>Book</title><h1>The Rust Book</h1><button onclick="fetch('/cart?id=7').then(()=>document.title='Added')">Add to cart</button>`);
    if (u.pathname === '/cart') { carts.push(u.searchParams.get('id')); return res.end('ok'); }
    res.end('');
  }).listen(0, '127.0.0.1', () => r(s));
});
const base = `http://127.0.0.1:${site.address().port}`;
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-macro-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: { width: 1000, height: 700 } }).catch(() => null); if (!browser) await sleep(250); }
try {
  const ui = await browser.newPage();
  await ui.goto(`chrome-extension://${EXT}/ui/watching.html`);
  const send = (m) => ui.evaluate((m) => chrome.runtime.sendMessage(m), m);
  const shop = await browser.newPage();
  await shop.goto(base + '/');
  const tabId = await ui.evaluate(async (b) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(b))?.id, base);
  let r = await send({ type: 'macro-record-start', tabId });
  check('recording starts on a web page', r.ok === true, JSON.stringify(r));
  await sleep(400);
  // Real input: type a password (must not be kept), search, open the result, add to cart.
  await shop.click('#pw'); await shop.keyboard.type(SECRET_PW);
  await shop.click('#q'); await shop.keyboard.type('rust');
  await shop.keyboard.press('Enter');
  await shop.waitForNavigation({ waitUntil: 'load' }).catch(() => {});
  await sleep(700);
  // At the link's very edge (the design session's click there was recorded as <html>).
  const box = await (await shop.$('a')).boundingBox();
  await shop.mouse.click(box.x + 2, box.y + box.height / 2); await shop.waitForNavigation({ waitUntil: 'load' }).catch(() => {});
  await sleep(700);
  await shop.click('button'); await sleep(500);
  const st = await send({ type: 'macro-record-state' });
  check('the recording counts its steps', st.recording && st.steps >= 4, JSON.stringify(st));
  r = await send({ type: 'macro-record-stop' });
  const ops = (r.steps || []).map((s) => s.op + (s.text ? `:${s.text}` : s.key ? `:${s.key}` : ''));
  // Enter in a form is also the browser's own click on its button: either step sends the search.
  const want = (enter) => JSON.stringify(['navigate', 'login', 'fill', enter, 'click:The Rust Book', 'click:Add to cart']);
  check('steps: open, sign-in, fill, send the search, click the book, Add to cart', [want('press:Enter'), want('click:Search')].includes(JSON.stringify(ops)), JSON.stringify(ops));
  check('no password value anywhere in the recording', !JSON.stringify(r).includes(SECRET_PW));
  check('the search word was kept', (r.steps || []).some((s) => s.op === 'fill' && s.value === 'rust'));
  check('a name from the site', /^127\.0\.0\.1, 6 steps$/.test(r.name || ''), r.name);
  // Replay without the sign-in step (a test profile has no saved login).
  const steps = r.steps.filter((s) => s.op !== 'login');
  const saved = await send({ type: 'macro-save', name: 'Buy the Rust book', steps });
  check('saved', saved.ok && saved.id, JSON.stringify(saved));
  const list = await send({ type: 'macro-list' });
  check('listed', list.macros.some((m) => m.id === saved.id && m.name === 'Buy the Rust book'));
  carts.length = 0;
  const run = await send({ type: 'macro-run', id: saved.id });
  check('the replay runs every step', run.ok === true && run.steps === steps.length, JSON.stringify(run));
  check('and does what the person did (the book is in the cart)', carts.includes('7'), JSON.stringify(carts));
  const last = (await send({ type: 'macro-list' })).macros.find((m) => m.id === saved.id);
  check('the macro remembers it worked', last.lastResult?.ok === true && last.lastRun > 0);
  // A step that cannot be done stops the replay there, and says which.
  const broken = await send({ type: 'macro-save', name: 'broken', steps: [{ op: 'navigate', url: base + '/' }, { op: 'click', text: 'No such button' }] });
  const bad = await send({ type: 'macro-run', id: broken.id });
  check('a broken step stops the replay and says which', bad.ok === false && bad.step === 1 && /No such button|not found|did not appear|wait/i.test(bad.error || ''), JSON.stringify(bad).slice(0, 160));
  const ex = await send({ type: 'macro-export', id: saved.id });
  check('export gives steps for gamblium-cli run', ex.ok && JSON.parse(ex.json).steps.length > steps.length);
  const fileStep = await send({ type: 'macro-save', name: 'x', steps: [{ op: 'navigate', url: 'file:///C:/Windows/win.ini' }] });
  check('a macro may not open local files', fileStep.ok === false, fileStep.error);
  const sched = await send({ type: 'macro-schedule', id: saved.id, schedule: { at: '09:30' } });
  const alarm = await ui.evaluate((id) => chrome.alarms.get(`macro:${id}`), saved.id);
  check('a daily schedule sets its alarm', sched.ok && alarm && alarm.periodInMinutes === 1440, JSON.stringify(sched));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
