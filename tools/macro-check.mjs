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
const hits = [];
let edition = 1;
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    const u = new URL(q.url, 'http://x');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    if (u.pathname === '/') return res.end(`<title>Shop</title><h1>Shop</h1><form action="/search"><input id="q" name="q" placeholder="Search books"><button>Search</button></form><p><label for="pw">Password</label><input id="pw" type="password"></p>`);
    if (u.pathname === '/search') return res.end(`<title>Results</title><h1>Results for ${u.searchParams.get('q')}</h1><a href="/book?id=7">The Rust Book</a>`);
    if (u.pathname === '/book') return res.end(`<title>Book</title><h1>The Rust Book</h1><button onclick="fetch('/cart?id=7').then(()=>document.title='Added')">Add to cart</button>`);
    // The kinds of steps that used to be lost (issue #36).
    if (u.pathname === '/rich') return res.end(`<title>Rich</title><div id="box" contenteditable="true" aria-label="Message" style="min-height:40px;border:1px solid"></div>`);
    if (u.pathname === '/comp') return res.end(`<title>Comp</title><my-card></my-card><shut-card></shut-card><input type="file" id="f"><script>
      customElements.define('my-card', class extends HTMLElement { connectedCallback() { const r = this.attachShadow({ mode: 'open' }); r.innerHTML = '<p>Card</p><button><b>Buy</b></button>'; r.querySelector('button').onclick = () => fetch('/hit?w=comp'); } });
      customElements.define('shut-card', class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'closed' }).innerHTML = '<button>Shut</button>'; } });</script>`);
    if (u.pathname === '/framed') return res.end(`<title>Framed</title><iframe src="http://localhost:${s.address().port}/inner?t=${Date.now()}" width="500" height="150"></iframe>`);
    if (u.pathname === '/inner') return res.end(`<input id="card" placeholder="Card name"><button onclick="fetch('/hit?w=frame-' + document.getElementById('card').value)">Pay</button>`);
    if (u.pathname === '/links') return res.end(`<title>Links</title><a href="/second" target="_blank">Open second</a>`);
    if (u.pathname === '/second') return res.end(`<title>Second</title><button onclick="fetch('/hit?w=second')">In second</button>`);
    // A mail-like page: what a click opens appears only once the page has drawn (requestAnimationFrame).
    if (u.pathname === '/mail') return res.end(`<title>Mail</title><button onclick="requestAnimationFrame(() => requestAnimationFrame(() => { document.body.innerHTML = '<div role=button aria-label=\\'Back to Inbox\\' tabindex=0>Back</div>'; document.querySelector('div').onclick = () => fetch('/hit?w=back'); }))">Open mail</button>`);
    if (u.pathname === '/news') return res.end(`<title>News</title><main>Edition ${edition}</main>`);
    if (u.pathname === '/toslow') return res.end(`<title>To slow</title><a href="/slow">Go slow</a>`);
    if (u.pathname === '/slow') return res.end(`<title>Slow</title><button onclick="fetch('/hit?w=slow')">Early</button><img src="/never">`);
    if (u.pathname === '/never') return setTimeout(() => res.end(''), 6000);
    if (u.pathname === '/hit') { hits.push(u.searchParams.get('w')); return res.end('ok'); }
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
  await ui.goto(`chrome-extension://${EXT}/ui/macros.html?raw`);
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
  // From the Macros page: an address, Record, and Stop on the page itself (Dec 23 2026).
  const mp = await browser.newPage();
  await mp.goto(`chrome-extension://${EXT}/ui/macros.html?raw#steps`);
  await sleep(500);
  await mp.type('#recUrl', 'not an address'); await mp.click('#recBtn'); await sleep(400);
  check('Record refuses what is no address', /not a web address/.test(await mp.$eval('#said', (e) => e.textContent)));
  await mp.$eval('#recUrl', (e) => { e.value = ''; }); await mp.type('#recUrl', base.replace('http://', '') + '/'); await mp.click('#recBtn');
  let rp = null;
  for (let i = 0; i < 40 && !rp; i++) { await sleep(150); for (const x of await browser.pages()) if (x !== shop && x.url() === base + '/') rp = x; }
  await rp.waitForSelector('gamblium-macro-bar', { timeout: 5000 }).catch(() => {});
  await sleep(500);
  const barBox = () => rp.evaluate(() => { const b = document.querySelector('gamblium-macro-bar')?.getBoundingClientRect(); return b && { x: b.right, y: b.top + b.height / 2, w: b.width }; });
  check('the recorded page shows the bar with Stop', (await barBox())?.w > 100, JSON.stringify(await barBox()));
  await rp.click('#q'); await rp.keyboard.type('bar'); await sleep(400);
  const nowRec = await send({ type: 'macro-record-state' });
  check('and the steps are counted from the address on', nowRec.recording && nowRec.steps === 2, JSON.stringify(nowRec));
  const at = await barBox();
  await rp.mouse.click(at.x - 30, at.y); await sleep(1200);
  const dr = await ui.evaluate(async () => (await chrome.storage.session.get('macroDraft')).macroDraft);
  check('Stop on the bar keeps the steps, itself not one of them', JSON.stringify(dr?.steps.map((x) => x.op)) === '["navigate","fill"]' && !dr.missed.length, JSON.stringify(dr));
  check('and the bar goes', (await rp.$('gamblium-macro-bar')) === null);
  check('and the Macros page opens to name it', (await browser.pages()).some((x) => /macros/.test(x.url()) && /draft/.test(x.url())));
  await ui.evaluate(() => chrome.storage.session.remove('macroDraft'));
  // The Watching page's own form.
  const wp = await browser.newPage();
  await wp.goto(`chrome-extension://${EXT}/ui/macros.html?raw`); await sleep(400);
  await wp.type('#addUrl', base.replace('http://', '') + '/news'); await wp.$eval('#addEvery', (e) => { e.value = '7'; }); await wp.click('#addBtn'); await sleep(1500);
  const wl = (await send({ type: 'watch-list' })).watches;
  const mine = wl.find((w) => w.url === base + '/news');
  check('Watching: an address and a rate are enough', mine?.every === 7 && mine.hash && await wp.$$eval('.watch', (x) => x.length) >= 1, JSON.stringify(wl).slice(0, 200));
  if (mine) await send({ type: 'watch-remove', id: mine.id });
  for (const x of [mp, wp, rp]) await x.close().catch(() => {});
  const sched = await send({ type: 'macro-schedule', id: saved.id, schedule: { at: '09:30' } });
  const alarm = await ui.evaluate((id) => chrome.alarms.get(`macro:${id}`), saved.id);
  check('a daily schedule sets its alarm', sched.ok && alarm && alarm.periodInMinutes === 1440, JSON.stringify(sched));

  // ---- Steps that used to be lost while the replay still said it worked (issue #36) ----
  let fresh;
  const record = async (path, act) => {
    await fresh?.close().catch(() => {});
    const page = (fresh = await browser.newPage()); // in front: the replay before left its own tab there
    await page.goto(base + path, { waitUntil: 'load' });
    const id = await ui.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, page.url());
    await send({ type: 'macro-record-start', tabId: id });
    await sleep(400);
    await act();
    await sleep(500);
    return send({ type: 'macro-record-stop' });
  };
  const replay = async (name, steps) => { hits.length = 0; const s = await send({ type: 'macro-save', name, steps }); const out = await send({ type: 'macro-run', id: s.id }); await sleep(400); return { ...out, saved: s }; };

  let m = await record('/rich', async () => { await fresh.click('#box'); await fresh.keyboard.type('hello team'); await fresh.keyboard.press('Enter'); await fresh.keyboard.type('second line'); });
  check('rich text: the text is one fill step', m.steps.length === 2 && m.steps[1].op === 'fill' && /^hello team\n+second line$/.test(m.steps[1].value), JSON.stringify(m.steps));
  let out = await replay('rich', m.steps);
  const richText = await ui.evaluate(async (id) => (await chrome.scripting.executeScript({ target: { tabId: id }, func: () => document.getElementById('box').innerText }))[0].result, out.tab);
  check('rich text: replayed into the box', out.ok && /hello team\s+second line/.test(richText), JSON.stringify([out, richText]));

  m = await record('/comp', async () => { const b = await fresh.evaluateHandle(() => document.querySelector('my-card').shadowRoot.querySelector('b')); await b.click(); await fresh.click('shut-card'); });
  check('component: the button inside is the step', m.steps.length === 2 && / >>> /.test(m.steps[1].selector || ''), JSON.stringify(m.steps));
  check('component: a sealed one is said to be missed', JSON.stringify(m.missed) === '["closed"]', JSON.stringify(m.missed));
  out = await replay('comp', m.steps);
  check('component: the button inside is pressed', out.ok && hits.includes('comp'), JSON.stringify([out, hits]));

  m = await record('/framed', async () => { const f = fresh.frames().find((x) => x.url().includes('/inner')); await f.click('#card'); await fresh.keyboard.type('Ada'); await f.click('button'); });
  check('frame: its steps are kept with the frame', m.steps.length === 3 && m.steps.slice(1).every((s) => /\/inner/.test(s.frame || '')), JSON.stringify(m.steps));
  out = await replay('frame', m.steps); // the frame's address has other parameters now
  check('frame: replayed inside it', out.ok && hits.includes('frame-Ada'), JSON.stringify([out, hits]));

  m = await record('/links', async () => {
    const opened = new Promise((r) => browser.once('targetcreated', r));
    await fresh.click('a');
    const page = await (await opened).page();
    await page.waitForSelector('button');
    await sleep(400);
    await page.click('button');
    await sleep(300);
    await page.close();
  });
  check('new tab: followed', JSON.stringify(m.steps.map((s) => s.op)) === '["navigate","click","tab","click"]', JSON.stringify(m.steps));
  out = await replay('newtab', m.steps);
  check('new tab: replayed there', out.ok && hits.includes('second'), JSON.stringify([out, hits]));
  const cli = await send({ type: 'macro-export', id: out.saved.id });
  check('new tab: exported as open', cli.ok && /"op": "open"/.test(cli.json) && !/"op": "tab"/.test(cli.json));

  m = await record('/toslow', async () => { await fresh.click('a'); await sleep(1200); await (await fresh.$('button')).click(); });
  check('early click: recorded before the page has loaded', m.steps.length === 3 && m.steps[2].text === 'Early', JSON.stringify(m.steps));

  // ---- The owner's recording of Dec 23 2026 ----
  m = await record('/mail', async () => { await fresh.click('button'); await fresh.waitForSelector('[aria-label="Back to Inbox"]'); await fresh.click('[aria-label="Back to Inbox"]'); });
  const front = await browser.newPage(); // what the person looks at meanwhile
  await front.goto(base + '/news');
  const frontId = await ui.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, front.url());
  await ui.evaluate((id) => chrome.tabs.update(id, { active: true }), frontId);
  out = await replay('mail', m.steps);
  check('behind: a page that waits to be drawn goes on', m.steps.length === 3 && out.ok && hits.includes('back'), JSON.stringify([m.steps, out, hits]));
  check('behind: the person keeps their tab in front', await ui.evaluate(async (id) => (await chrome.tabs.get(id)).active, frontId));

  const nt = await ui.evaluate(async () => (await chrome.tabs.create({ url: 'chrome://newtab/' })).id);
  await sleep(1500);
  r = await send({ type: 'macro-record-start', tabId: nt });
  check('New Tab: recording waits for the first page', r.ok && r.waiting === true, JSON.stringify(r));
  await ui.evaluate((id, u) => chrome.tabs.update(id, { url: u }), nt, base + '/toslow');
  await sleep(1500);
  const own = await ui.evaluate(async (u) => (await chrome.tabs.create({ url: u })).id, base + '/second?own'); // Ctrl+T, an address
  await sleep(1500);
  const ownPage = (await browser.pages()).find((p) => p.url() === base + '/second?own');
  await ownPage.bringToFront(); // headless: only draws in front
  await ownPage.click('button');
  await sleep(500);
  m = await send({ type: 'macro-record-stop' });
  check('New Tab: the first page is step 1, and a tab the person opens is followed', JSON.stringify(m.steps.map((x) => x.op)) === '["navigate","tab","click"]', JSON.stringify(m.steps));
  out = await replay('own tab', m.steps);
  check('own tab: replayed there', out.ok && hits.includes('second'), JSON.stringify([out, hits]));
  await ui.evaluate((ids) => chrome.tabs.remove(ids), [nt, own]);

  // Every minute, and told when the page it ends on changes.
  const news = await send({ type: 'macro-save', name: 'news', steps: [{ op: 'navigate', url: base + '/news' }] });
  await send({ type: 'macro-schedule', id: news.id, schedule: { every: 1, tell: true } });
  const tabsBefore = await ui.evaluate(async () => (await chrome.tabs.query({})).length);
  const seen = async () => (await send({ type: 'macro-list' })).macros.find((x) => x.id === news.id).seen;
  for (let i = 0; i < 80 && !(await seen()); i++) await sleep(1000);
  const first = await seen();
  edition = 2;
  for (let i = 0; i < 80 && (await seen())?.hash === first?.hash; i++) await sleep(1000);
  check('every minute: runs by itself and sees the change', /Edition 1/.test(first?.text) && /Edition 2/.test((await seen())?.text), JSON.stringify([first, await seen()]));
  const notes = await ui.evaluate(() => chrome.notifications.getAll());
  check('every minute: says so', Object.keys(notes).includes(`macro:${news.id}`), JSON.stringify(notes));
  await sleep(1000);
  check('every minute: leaves no tabs behind', (await ui.evaluate(async () => (await chrome.tabs.query({})).length)) === tabsBefore);
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
