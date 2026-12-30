// Photographs Gamblium's features being used, step by step, for the tour film:
//   node marketing/demo-film/capture-tour.mjs [section ...]    -> shots/tour/*.png and shots/tour/spots.json
// The installed browser, headless, on a throwaway profile whose LOCALAPPDATA is a temporary folder: nothing of the
// person's own can appear. Sites, names and files are made up. Pages opened with ?demo show their own sample data.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
const pp = createRequire('S:/projects/Gamblium/package.json')('puppeteer-core');
const HERE = import.meta.dirname, OUT = path.join(HERE, 'shots', 'tour'); fs.mkdirSync(OUT, { recursive: true });
const want = process.argv.slice(2), exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const X = 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/', sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SPOTS = path.join(OUT, 'spots.json'), spots = fs.existsSync(SPOTS) ? JSON.parse(fs.readFileSync(SPOTS)) : {};
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gamblium-tour-')), prof = path.join(root, 'profile');
// Downloads go to the person's own folder here: the one made-up file is removed again at the end.
const DL = path.join(os.homedir(), 'Downloads'), mine = () => fs.readdirSync(DL).filter((f) => /^(coast-survey|sea-charts)( \(\d+\))?\.zip/.test(f)), had = new Set(mine());

const css = 'body{margin:0;background:#f7f6f2;color:#1b1c1f;font:18px/1.6 "Segoe UI",sans-serif}header{padding:18px 48px;background:#1f3d33;color:#fff;font-weight:600;font-size:20px}main{max-width:880px;margin:0 auto;padding:56px 40px}h1{font:600 46px/1.15 Georgia,serif;margin:0 0 14px}button{font:600 18px "Segoe UI";border:0;border-radius:10px;background:#1f3d33;color:#fff;padding:14px 26px}input{font:18px "Segoe UI";padding:13px 16px;border:1px solid #9a9ea6;border-radius:10px;width:340px;margin-right:12px}.price{font:600 44px Georgia,serif;margin:18px 0}';
let price = '₹2,499';
const SIZE = 48e6, gate = { let: 0, refused: 0 };
const site = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), html = (t, b, s = '') => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(`<!doctype html><title>${t}</title><style>${css}${s}</style>${b}`); };
  if (u.pathname === '/members') { r.setHeader('set-cookie', 'member=asha-4417; HttpOnly; Path=/; Max-Age=3600'); return html('Sea charts', '<header>Harbour Members</header><main><p>Signed in as Asha Verma</p><h1>Sea charts, 2026</h1><p>For members only.</p><p style="margin-top:36px"><a id="get" href="/sea-charts.zip"><button>Download, 48 MB</button></a></p></main>'); }
  if (u.pathname === '/sea-charts.zip') { const ok = /member=asha-4417/.test(q.headers.cookie || ''); gate[ok ? 'let' : 'refused'] += 1; if (!ok) { r.writeHead(403); return r.end('Sign in first'); } }
  if (['/coast-survey.zip', '/sea-charts.zip'].includes(u.pathname)) { // slow per connection: worth splitting
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? +m[2] : SIZE - 1; let at = a;
    r.writeHead(m ? 206 : 200, { 'content-type': 'application/zip', 'accept-ranges': 'bytes', 'content-length': z - a + 1, 'content-disposition': `attachment; filename="${u.pathname.slice(1)}"`, ...(m ? { 'content-range': `bytes ${a}-${z}/${SIZE}` } : {}) });
    const go = setInterval(() => { const n = Math.min(60000, z - at + 1); if (n <= 0) { clearInterval(go); return r.end(); } r.write(Buffer.alloc(n, 7)); at += n; }, 100); return void q.on('close', () => clearInterval(go));
  }
  if (u.pathname === '/jetty.mp4') { const f = fs.readFileSync(path.join(HERE, 'site', 'jetty.mp4')), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, z = m && m[2] ? +m[2] : f.length - 1; r.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': z - a + 1, ...(m ? { 'content-range': `bytes ${a}-${z}/${f.length}` } : {}) }); return r.end(f.subarray(a, z + 1)); }
  if (u.pathname === '/lecture') return html('Lecture 4: tides and the moon', '<header>Open Lectures</header><main><video src="/jetty.mp4" muted loop style="width:100%;border-radius:14px;display:block;aspect-ratio:16/9;background:#25464f"></video><h1 style="font-size:34px;margin-top:22px">Lecture 4: tides and the moon</h1><p>Filmed on the jetty, 48 minutes.</p></main>', 'main{max-width:1080px;padding:26px 24px}@media(max-width:700px){main{padding:150px 14px}}');
  if (u.pathname === '/inbox') { const [who, mail, rows] = u.searchParams.get('as') === 'ravi' ? ['Ravi Menon', 'ravi@mail.example', [['Tide Survey', 'Your shift on Monday'], ['Meera', 'Keys for the boat house'], ['Accounts', 'Travel claim approved']]] : ['Asha Verma', 'asha@mail.example', [['Island Ferry Co.', 'Your booking for Monday'], ['Paper Lane Books', 'The Monsoon Atlas is on its way'], ['Joseph', 'Photos from the lighthouse']]];
    return html('Harbour Mail', `<header>Harbour Mail</header><main><p class="who"><b>${who[0]}</b><span>${who}<br><small>${mail}</small></span></p><h1>Inbox</h1>${rows.map(([a, b]) => `<p class="row"><b>${a}</b>${b}</p>`).join('')}</main>`, 'main{padding:34px 40px;max-width:none}.who{display:flex;gap:16px;align-items:center;font-size:24px;line-height:1.25;margin:0 0 26px}.who b{width:62px;height:62px;border-radius:50%;background:#1f3d33;color:#fff;display:grid;place-items:center;font-size:28px}.who small{font-size:17px;color:#5b6069}h1{font-size:34px}.row{border-top:1px solid #dcdad2;margin:0;padding:15px 0;font-size:19px}.row b{display:block}'); }
  if (u.pathname === '/files') return html('Coast survey', '<header>Open Shore Data</header><main><h1>Coast survey, 2026</h1><p>Every beach, jetty and tide station on the coast, in one archive.</p><p style="margin-top:36px"><a id="get" href="/coast-survey.zip"><button>Download, 48 MB</button></a></p></main>');
  if (u.pathname === '/booking.html') return html('Booking', '<main><h1>Island Ferry Co.</h1><p class="big">Booking 2041</p><p class="big">Leaving Friday</p><p>Two passengers and one bicycle.</p><p>First boat, 06:40 from the jetty.</p><p>Passenger phone: 555 0142</p><p style="margin-top:160px">Signed by the passenger:</p></main>', 'body{background:#fff}main{max-width:none;padding:50px 60px}h1{font:600 40px Georgia}.big{font:26px Georgia;margin:14px 0}p{font:19px Georgia}');
  if (u.pathname === '/pages.html') return html('Pages', ['Booking 2041', 'Timetable', 'Island map', 'What to bring', 'Bicycles', 'Going home'].map((t, i) => `<section><h1>${t}</h1><p>${'The first boat leaves at 06:40 and the last at 19:15. '.repeat(3 + i)}</p></section>`).join(''), 'body{background:#fff}section{break-after:page;padding:50px 60px}');
  if (u.pathname === '/guide') return html('The island in a day', `<header>Field Notes</header><main><h1>The island in a day</h1><video src="/jetty.mp4" muted style="width:100%;border-radius:12px;display:block;aspect-ratio:16/9"></video>${[['06:40, the first boat', '#dfe8ea'], ['08:00, tea by the jetty', '#efe6d6'], ['10:30, the lighthouse path', '#dde8dc'], ['13:00, lunch at the boat house', '#efdfd8'], ['16:00, low tide, the long beach', '#dfe3ee'], ['19:15, the last boat', '#e8e0ea']].map(([t, c]) => `<h2>${t}</h2><p>Bring a hat, a bottle of water and something to read. The path is easy to follow and nobody is in a hurry.</p><div style="height:190px;border-radius:12px;background:${c}"></div>`).join('')}</main>`, 'h2{font:600 30px Georgia,serif;margin:44px 0 8px}');
  if (u.pathname === '/search') return html('Results', '<header>Paper Lane Books</header><main><h1>1 result</h1><a href="/atlas" style="font-size:26px">The Monsoon Atlas</a></main>');
  if (u.pathname === '/atlas') return html('The Monsoon Atlas', `<header>Paper Lane Books</header><main><h1>The Monsoon Atlas</h1>Hardback, 312 pages<p class="price">${price}</p><button onclick="this.textContent='Added to basket'">Add to basket</button></main>`);
  if (u.pathname === '/shop') return html('Paper Lane Books', '<header>Paper Lane Books</header><main><h1>Find a book</h1><form action="/search"><input id="q" name="q" placeholder="Title or author"><button>Search</button></form></main>');
  html('Page', '<main><h1>Page</h1></main>');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const env = { ...process.env, LOCALAPPDATA: root }; delete env.GAMBLIUM_HOME; if (process.env.FILM_HOME) env.GAMBLIUM_HOME = process.env.FILM_HOME;   // FILM_HOME=<checkout>: its extension instead of the installed one
const port = 9400 + Math.floor(Math.random() * 300); let b;
// A morning, whatever the hour here.
const ZONE = `Etc/GMT${((h) => (h > 0 ? '-' : '+') + Math.abs(h))(((9 - new Date().getUTCHours() + 36) % 24) - 12)}`;
const SIZES = [['', 1440, 810], ['-v', 600, 960]], failed = [];
const tab = async (url, w, h, mode = 'light') => { const p = await b.newPage(); await (await p.createCDPSession()).send('Emulation.setScrollbarsHidden', { hidden: true }); await p.setViewport({ width: w, height: h, deviceScaleFactor: 2 }); await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: mode }, { name: 'prefers-reduced-motion', value: 'reduce' }]); await p.emulateTimezone(ZONE); await p.goto(url, { waitUntil: 'domcontentloaded' }); if (url.includes('#')) await p.reload(); await sleep(1500); return p; };
const shot = async (p, n) => { await p.screenshot({ path: path.join(OUT, n + '.png') }); console.log(n); };
const spot = async (p, name, sel) => { const e = typeof sel === 'string' ? await p.$(sel) : sel, r = e && await e.boundingBox(); if (!r) throw new Error('nothing at ' + sel); spots[name] = { x: r.x, y: r.y, w: r.width, h: r.height }; return e; };
const S = `http://books.example`;

const HOLD = `{ const send = chrome.runtime?.sendMessage?.bind(chrome.runtime); if (send) chrome.runtime.sendMessage = async (m, ...r) => (m?.type === 'native' && !/(-get|-list|ping|stats)$/.test(m.request?.type) ? { ok: true } : send(m, ...r)); }`; // setting changes stop here

const SECTIONS = {
  async more() { // the site panel's volume and background dial; a limit on a tab group
    const sw = await (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js')).worker();
    for (const u of ['/lecture', '/files', '/shop']) await tab(S + u, 1440, 810);
    const mail = await tab('http://mail.example/inbox', 1440, 810); await sw.evaluate(async () => { const t = await chrome.tabs.query({ url: 'http://books.example/*' }); const g = await chrome.tabs.group({ tabIds: t.map((x) => x.id) }); await chrome.tabGroups.update(g, { title: 'Coast trip', color: 'blue' }); }); const id = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'http://mail.example/*' }))[0].id); await mail.bringToFront();
    const p = await tab(X + 'popup.html?tab=' + id, 380, 640); await sleep(1500);
    const set = (el, v) => p.$eval(el, (e, x) => { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await p.click('#vSite'); await sleep(900); await spot(p, 'vol', '#vol'); await spot(p, 'temp', '#temp'); for (const v of [1, 1.2, 1.4, 1.6, 1.8]) { await set('#vol', v); await sleep(350); await shot(p, 'vol-' + Math.round(v * 100)); }
    for (let k = 0; k <= 14; k++) { await set('#temp', Math.round(k * 19.5)); await sleep(450); await spot(p, 'temp-' + k, '#temp'); await shot(p, 'temp-' + k); } await p.close();
    const d = await tab(X + 'ui/dashboard.html?raw', 1440, 810); await sleep(5000);
    const open = (await d.evaluateHandle(() => [...document.querySelectorAll('#groups button')].find((e) => e.textContent === 'Set'))).asElement(); await open.scrollIntoView(); await sleep(300); await spot(d, 'lim-open', open); await shot(d, 'limit-0'); await open.click(); await sleep(500);
    const box = await d.$('#limMb'); for (const [i, c] of ['', '5', '0', '0'].entries()) { if (c) await box.type(c); await sleep(120); await shot(d, 'limit-1-' + i); } const ok = (await d.evaluateHandle(() => document.querySelector('.limitform button[type=submit],.limitform button'))).asElement(); await spot(d, 'lim-ok', ok); await ok.click(); await sleep(1500);
  },
  async limit() { // a memory limit on a tab group, set for real, with the row it leaves (needs the fix of #103)
    const sw = await (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js')).worker(); for (const u of ['/lecture', '/files', '/shop']) await tab(S + u, 1440, 810);
    await sw.evaluate(async () => { const t = await chrome.tabs.query({ url: 'http://books.example/*' }); const g = await chrome.tabs.group({ tabIds: t.map((x) => x.id) }); await chrome.tabGroups.update(g, { title: 'Coast trip', color: 'blue' }); });
    const d = await tab(X + 'ui/dashboard.html?raw', 1440, 810); await sleep(5000); const btn = async (t) => (await d.evaluateHandle((x) => [...document.querySelectorAll('#groups button')].find((e) => e.textContent === x), t)).asElement();
    const open = await btn('Set'); await open.scrollIntoView(); await sleep(300); await spot(d, 'lim-open', open); await shot(d, 'limit-0'); await open.click(); await sleep(500); const box = await d.$('#limMb');
    for (const [i, c] of ['', '5', '0', '0'].entries()) { if (c) await box.type(c); await sleep(120); await shot(d, 'limit-1-' + i); } const ok = await btn('Save'); await spot(d, 'lim-ok', ok); await ok.click(); await sleep(2500); await spot(d, 'lim-set', await btn('500 MB')); await shot(d, 'limit-2'); console.log(await d.$eval('#groups', (e) => e.innerText)); await d.close();
  },
  async fixes() { // version 3's review: sharp sliders, a limit that is set, the saved PDF itself, compress, a schedule
    const sw = await (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js')).worker(), sharp = (p, w, h) => p.setViewport({ width: w, height: h, deviceScaleFactor: 5 });
    for (const u of ['/lecture', '/files', '/shop']) await tab(S + u, 1440, 810);
    const mail = await tab('http://mail.example/inbox', 1440, 810); await sw.evaluate(async () => { const t = await chrome.tabs.query({ url: 'http://books.example/*' }); const g = await chrome.tabs.group({ tabIds: t.map((x) => x.id) }); await chrome.tabGroups.update(g, { title: 'Coast trip', color: 'blue' }); }); const id = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'http://mail.example/*' }))[0].id); await mail.bringToFront();
    const p = await tab(X + 'popup.html?tab=' + id, 380, 640); await sharp(p, 380, 640); await sleep(1500);
    const set = (el, v) => p.$eval(el, (e, x) => { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v), part = async (n, y, h) => { await p.screenshot({ path: path.join(OUT, n + '.png'), clip: { x: 0, y, width: 380, height: h } }); console.log(n); };
    await p.click('#vSite'); await sleep(900); await spot(p, 'x-vol', '#vol'); for (const v of [1, 1.2, 1.4, 1.6, 1.8]) { await set('#vol', v); await sleep(350); await part('x-vol-' + Math.round(v * 100), 170, 60); }
    for (let k = 0; k <= 14; k++) { await set('#temp', Math.round(k * 19.5)); await sleep(450); if (!k) await spot(p, 'x-temp', '#temp'); await part('x-temp-' + k, 290, 100); } await p.close();
    const d = await tab(X + 'ui/dashboard.html?raw', 1440, 810); await sleep(5000);
    const open = (await d.evaluateHandle(() => [...document.querySelectorAll('#groups button')].find((e) => e.textContent === 'Set'))).asElement(); await open.scrollIntoView(); await sleep(300); await open.click(); await sleep(500); await (await d.$('#limMb')).type('500'); await d.evaluate(() => document.querySelector(".limitform").requestSubmit()); await sleep(2500); await shot(d, 'limit-2'); await d.close();
    // the PDF: the same page before the number is blacked out and from the file saved after, both opened afresh
    const src = await tab(S + '/booking.html', 900, 1200), file = path.join(root, 'booking2.pdf'); await src.pdf({ path: file, format: 'A5', printBackground: true }); await src.close();
    const v = await tab(X + 'pdf/viewer.html', 1440, 810); await (await v.$('#pickPdf')).uploadFile(file); await sleep(3500);
    const at = (w, page = v) => page.evaluate((word) => { const s = [...document.querySelectorAll('.page .textlayer span')].find((e) => e.textContent.includes(word)), t = s.firstChild, i = s.textContent.indexOf(word), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + word.length); const q = r.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; }, w);
    await v.click('[data-tool=edit]'); await sleep(1200); const w0 = await at('Friday'); await v.mouse.click(w0.x + w0.w / 2, w0.y + w0.h / 2, { count: 2 }); await sleep(900); await v.keyboard.type('Monday', { delay: 120 }); await sleep(900); await v.keyboard.press('Enter'); await sleep(1500);
    await v.evaluate(() => { const make = URL.createObjectURL; URL.createObjectURL = (x) => { x.arrayBuffer().then((a) => { window.savedPdf = btoa(Array.from(new Uint8Array(a), (c) => String.fromCharCode(c)).join('')); }); return make.call(URL, x); }; HTMLAnchorElement.prototype.click = () => {}; });
    const save = async (n) => { await v.click('#download'); await sleep(1500); const f = path.join(root, n + '.pdf'); fs.writeFileSync(f, Buffer.from(await v.evaluate(() => window.savedPdf), 'base64')); return f; };
    const f1 = await save('plain'); await v.click('[data-tool=redact]'); await sleep(600); const m = await at('555'), n = await at('0142'); await v.mouse.move(m.x - 3, m.y - 1); await v.mouse.down(); await v.mouse.move(m.x + 40, m.y + m.h, { steps: 4 }); await v.mouse.move(n.x + n.w + 3, m.y + m.h + 1, { steps: 3 }); await v.mouse.up(); await sleep(1500); const f2 = await save('gone');
    const text = (f) => execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); if (!/555 0142/.test(text(f1))) throw new Error('the check cannot see the number even before it is redacted'); if (/555|0142/.test(text(f2)) || fs.readFileSync(f2).includes('555 0142')) throw new Error('the redacted number is still in the file'); console.log('the number is in the first file and not in the saved one');
    for (const [k, f] of [['x-pdf-before', f1], ['x-pdf-saved', f2]]) { const q = await tab(X + 'pdf/viewer.html', 1440, 810); await q.setViewport({ width: 1440, height: 810, deviceScaleFactor: 4 }); await (await q.$('#pickPdf')).uploadFile(f); await sleep(9000); if (k === 'x-pdf-before') { spots['x-phone'] = await at('555', q); spots['x-phone-end'] = await at('0142', q); spots['x-line'] = await at('Passenger', q); } await q.screenshot({ path: path.join(OUT, k + '.png'), captureBeyondViewport: false, clip: { x: 420, y: 500, width: 540, height: 270 } }); console.log(k);
      if (k === 'x-pdf-saved') { await q.setViewport({ width: 1440, height: 810, deviceScaleFactor: 2 }); await sleep(2500); await q.click('[data-tool=sign]'); await sleep(700); await q.click('#signMode [data-m=type]'); await q.type('#signName', 'Asha Verma'); await sleep(1200); await q.click('#signOk'); await sleep(900); const g = await q.evaluate(() => { const r = document.querySelector('.page').getBoundingClientRect(); return { x: r.x + r.width * .34, y: Math.min(r.y + r.height * .74, innerHeight - 110) }; }); await q.mouse.click(g.x, g.y); await sleep(2500); await shot(q, 'x-pdf-signed'); } await q.close(); }
    await v.click('[data-act=compress]'); await sleep(1500); await shot(v, 'x-compress'); await v.close();
    const s = await tab(X + 'ui/macros.html?demo', 1440, 810); await sleep(1200); const press = (re) => s.evaluate((x) => { const e = [...document.querySelectorAll('button,summary')].find((q) => q.checkVisibility() && new RegExp(x).test(q.textContent.trim())); e?.click(); return !!e; }, re); console.log('more', await press('^(More|⋯)$')); await sleep(400); console.log('schedule', await press('^(Change s|S)chedule…$')); await sleep(700); await shot(s, 'x-schedule'); await s.close();
  },
  async named() { // the New Tab a minute after the welcome (9:19), greeting the same person
    const p = await tab('about:blank', 1440, 810); await p.evaluateOnNewDocument(HOLD + `; { const D = Date, by = (20 - new D().getMinutes()) * 60000; Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + by); } static now() { return D.now() + by; } }; }`);
    await p.goto(X + 'newtab/index.html', { waitUntil: 'domcontentloaded' }); await sleep(2000); await p.evaluate(() => { const n = document.getElementById('name'); n.value = 'Asha'; n.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(900);
    if (!(await p.evaluate(() => /Asha/.test(document.getElementById('hello').textContent)))) await p.reload(); await sleep(1500); if (!(await p.evaluate(() => /Good morning, Asha/.test(document.getElementById('hello').textContent)))) throw new Error('the greeting has no name'); await shot(p, 'newtab-light'); await p.close();
  },
  async sheets() { // pages with their own sample data
    for (const [k, w, h] of SIZES) for (const [n, u, mode] of [['phone', 'ui/phone.html?raw&demo'], ['permit', 'ui/permit.html?demo'], ['downloads', 'ui/downloads.html?raw&demo'], ['sessions', 'ui/sessions.html?raw&demo'], ['newtab', 'newtab/index.html', 'dark'], ['newtab-light', 'newtab/index.html'], ['imagetext', 'ui/imagetext.html?raw&demo'], ['security', 'ui/security.html?raw'], ['settings', 'ui/settings.html?raw#appearance'], ['pdf', 'pdf/viewer.html']]) {
      const p = await tab(X + u, w, h, mode); await sleep(1500); await shot(p, n + k); await p.close();
    }
    for (const [n, u, w, h] of [['save', 'ui/mediasave.html?demo=choices', 460, 560], ['save-done', 'ui/mediasave.html?demo=choices', 460, 560], ['commandbar', 'ui/commandbar.html', 680, 520]]) { const p = await tab(X + u, w, h); await sleep(1500); await p.evaluate(() => { const w = document.createTreeWalker(document.body, 4); let t; while ((t = w.nextNode())) { t.textContent = t.textContent.replace('Youtube', 'lectures.example').replace('How browsers freeze background tabs', 'Lecture 4: tides and the moon').replace('2:31:40', '48:20').replace(/^A long one.*/, 'It saves in the background; you can pause it on the Downloads page.').replace('2.2 GB', '690 MB').replace('1.0 GB', '320 MB').replace('496 MB', '150 MB').replace('134 MB', '45 MB'); } }); if (n === 'save') { await spot(p, 'save-720', 'input[name=q]:not(:checked)'); await spot(p, 'save-ok', '#save'); } await shot(p, n); await p.close(); }
  },
  async download() {
    for (const [k, w, h] of SIZES) {
      const p = await tab(`http://localhost:${site.address().port}/files`, w, h); /* the downloader finds sites itself, so a real address */ await spot(p, 'get' + k, '#get button'); await shot(p, 'file' + k);
      await p.click('#get button'); await sleep(1400); await shot(p, 'file-card' + k);
      const d = await tab(X + 'ui/downloads.html?raw', w, h); for (let i = 0; i < 9; i++) { await shot(d, `dl-${i}${k}`); await sleep(500); }
      for (let i = 0; i < 40 && !(await d.evaluate(() => /Done/.test(document.body.innerText))); i++) await sleep(700); await shot(d, 'dl-done' + k); await p.close(); await d.close();
    }
  },
  async login() { // a download only a signed-in member gets: stopped, continued, finished, for real
    for (const [k, w, h] of [SIZES[0], ...SIZES]) { // the first run only teaches the downloader how many connections this site likes
      gate.let = gate.refused = 0; const before = new Set(mine()), at = `http://localhost:${site.address().port}`; const out = await fetch(at + '/sea-charts.zip'); if (out.status !== 403) throw new Error('the file is open to everybody'); gate.refused = 0;
      const p = await tab(at + '/members', w, h); await shot(p, 'lg-site' + k); await p.click('#get button'); await sleep(600); const d = await tab(X + 'ui/downloads.html?raw', w, h);
      const btn = async (t) => (await d.evaluateHandle((x) => [...document.querySelectorAll('.job .jacts button')].find((e) => e.textContent.trim() === x), t)).asElement(), pct = () => d.evaluate(() => +(document.querySelector('.job .jbar')?.getAttribute('aria-valuenow') ?? document.querySelector('.job .jbar')?.ariaValueNow ?? 0));
      const row = async (n) => { await shot(d, n + k); console.log(n, await d.$eval('.job', (e) => e.innerText.replace(/\s+/g, ' '))); };
      let n = 0; while (n < 4) { await row('lg-run-' + n++); await sleep(850); } let b0; for (let i = 0; i < 20 && !(b0 = await btn('Pause')); i++) await sleep(200); await spot(d, 'lg-pause' + k, b0); await b0.click(); for (let i = 0; i < 30 && !(await btn('Resume')); i++) await sleep(250); const kept = await pct(); await row('lg-stop');
      const held = gate.let; await sleep(1500); if (gate.let !== held) throw new Error('it kept asking while it was stopped');
      const b1 = await btn('Resume'); await spot(d, 'lg-resume' + k, b1); await b1.click(); await sleep(900); n = 0; while (n < 9 && !(await d.evaluate(() => /Done/.test(document.querySelector('.job').innerText)))) { await row('lg-on-' + n++); await sleep(850); }
      for (let i = 0; i < 60 && !(await d.evaluate(() => /Done/.test(document.querySelector('.job').innerText))); i++) await sleep(500); await sleep(600); await row('lg-done');
      const f = mine().find((x) => !before.has(x) && x.endsWith('.zip')), size = f && fs.statSync(path.join(DL, f)).size; console.log('stopped at', kept, '%; file', f, size, 'of', SIZE, '; requests let in', gate.let, 'refused', gate.refused, '; first', held, 'before the stop'); if (size !== SIZE || gate.refused) throw new Error('not whole, or a request came without the login');
      fs.rmSync(path.join(DL, f)); await d.evaluate(async () => { for (const j of (await chrome.runtime.sendMessage({ type: 'native', request: { type: 'dl-list' } })).jobs) await chrome.runtime.sendMessage({ type: 'native', request: { type: 'dl-action', id: j.id, action: 'remove' } }); }); await sleep(800); await p.close(); await d.close();
    }
  },
  async dark() { // needs the dark look: run it alone. The same page, kept light by the site's own switch, then darkened by the browser
    const sw = await (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js')).worker(); const on = await sw.evaluate(async () => (await chrome.storage.local.get('forceDarkPages')).forceDarkPages); if (!on) throw new Error('this start does not darken pages');
    for (const [k, w, h] of SIZES) for (const [n, keep] of [['light', ['books.example']], ['dark', []]]) { await sw.evaluate(async (l) => { await chrome.storage.local.set({ lightSites: l }); }, keep); await sleep(1200); const p = await tab(S + '/guide', w, h); await sleep(1500); await shot(p, `dk-${n}${k}`); await p.close(); }
    const mail = await tab('http://mail.example/inbox', 1440, 810), id = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'http://mail.example/*' }))[0].id); const t = await tab('about:blank', 380, 640, 'dark'); await t.evaluateOnNewDocument(`{ const send = chrome.runtime?.sendMessage?.bind(chrome.runtime); if (send) chrome.runtime.sendMessage = async (m, ...r) => (m?.type === 'vpn-state' ? { ok: true, state: 'on', exit: { ip: '203.0.113.7', country: 'NL' } } : send(m, ...r)); }`); await t.goto(X + 'popup.html?tab=' + id); await sleep(1500); await t.click('#vSite'); await sleep(900); await spot(t, 'tor', '#vpn'); await shot(t, 'ti-tor'); console.log('tor:', await t.$eval('#vpnText', (e) => e.textContent)); await t.close(); await mail.close();
  },
  async shields() { const p = await tab('chrome://settings/shields', 1440, 810, 'dark'); await sleep(3000); await shot(p, 'ti-shields'); await p.close(); },
  async list() { // the real Downloads page with sample rows that move; a magnet link pasted into its own box joins them
    for (const [k, w, h] of SIZES) {
      const d = await tab('about:blank', w, h); await d.evaluateOnNewDocument(`{ window.film = JSON.parse(sessionStorage.getItem('film') || '[]'); const send = chrome.runtime?.sendMessage?.bind(chrome.runtime); if (send) chrome.runtime.sendMessage = async (m, ...r) => (m?.type === 'native' && m.request?.type === 'dl-list' ? { ok: true, jobs: window.film } : m?.type === 'native' && !/(-get|ping|stats)$/.test(m.request?.type) ? { ok: true } : m?.type === 'downloads-start' ? { ok: true } : send(m, ...r)); }`);
      await d.goto(X + 'ui/downloads.html?raw', { waitUntil: 'domcontentloaded' }); await sleep(900);
      const put = (q, magnet) => d.evaluate(async (q, magnet) => { const { dlFold } = await import(chrome.runtime.getURL('ui/pages-logic.js')), run = (b, ...e) => e.reduce(dlFold, b), G = 1e9, M = 1e6, P = 'C:\\Users\\you\\Downloads\\';
        const web = (id, name, size, a, z, speed, connections) => run({ id, url: 'https://files.example/' + name }, { event: 'start', path: P + name, size, split: true, sources: 1 }, { event: 'progress', done: size * (a + (z - a) * q), total: size, speed, connections }), tor = (id, name, size, a, z, speed, peers, seeds) => run({ id, kind: 'torrent' }, { event: 'start', path: P + name, size, sources: 1 }, { event: 'progress', done: size * (a + (z - a) * q), total: size, speed, peers, seeds, up: 620000, uploaded: 96 * M });
        window.film = [...(magnet === null ? [] : [tor('m', 'debian-13.2.0-amd64-netinst.iso', .78 * G, -.25, .62, 8.7 * M, 41, 17)]), web('a', 'coast-survey.zip', .94 * G, .38, .61, 6.2 * M, 8), web('b', 'video-course.zip', 2.3 * G, .22, .3, 4.1 * M, 4)]; sessionStorage.setItem('film', JSON.stringify(window.film)); }, q, magnet);
      const link = 'magnet:?xt=urn:btih:&dn=debian-13.2.0-amd64-netinst.iso'.replace('btih:', 'btih:' + 'c0a57d2e'.repeat(5));
      await put(0, null); await d.reload(); await sleep(2500); await shot(d, 'li-0' + k); await spot(d, 'li-box' + k, '#url'); await d.click('#url'); await d.evaluate((t) => { document.querySelector('#url').value = t; }, link); await put(.12, null); await sleep(1300); await shot(d, 'li-1' + k); await spot(d, 'li-go' + k, '#startForm button'); await d.click('#startForm button'); await sleep(300); await d.evaluate(() => { document.querySelector('#url').value = ''; document.activeElement?.blur(); });
      for (let i = 0; i < 9; i++) { await put(.3 + i * .0875); await sleep(1500); await shot(d, `li-${i + 2}${k}`); } console.log(await d.evaluate(() => document.querySelector('#fast').innerText.replace(/\s+/g, ' '))); await d.close();
    }
  },
  async extra() {
    for (const [k, w, h] of SIZES) {
      // Choosing a look here is answered on the spot: a setting change must never leave this page (it reaches the person's own look).
      const o = await tab('about:blank', w, h, 'dark'); await o.evaluateOnNewDocument(HOLD);
      await o.goto(X + 'ui/welcome.html?raw', { waitUntil: 'domcontentloaded' }); await sleep(1500);
      if (!(await o.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'native', request: { type: 'stub-check' } }))?.ok === true))) throw new Error('setting changes are not held back'); await o.evaluate(() => { const n = document.querySelector('input[type=text],input:not([type])'); if (n) { n.value = 'Asha'; n.dispatchEvent(new Event('input', { bubbles: true })); } }); await sleep(600); await shot(o, 'welcome-dark' + k); await spot(o, 'w-dark' + k, 'label[data-shows=dark] .mini'); await (await spot(o, 'w-light' + k, 'label[data-shows=light] .mini')).click(); await sleep(1200); await shot(o, 'welcome-light' + k); await o.close();
// The phone page's real code is not photographed: it holds this computer's address. The film draws a code of its own (shots/qr.png).
      const v = await tab(S + '/lecture', w, h); await v.evaluate(() => { const e = document.querySelector('video'); e.currentTime = 3; e.play(); }); await sleep(1500); await v.evaluate(() => document.querySelector('video').pause()); const e = await spot(v, 'video' + k, 'video'), a = await e.boundingBox(); await shot(v, 'video' + k);
      await v.mouse.click(a.x + a.width * .52, a.y + 60, { button: 'right' }); await sleep(900); await shot(v, 'video-menu' + k); spots['video-at' + k] = { x: a.x + a.width * .52, y: a.y + 60, w: 0, h: 0 }; await v.close();
    }
    for (const [n, u, w, h] of [['ask-login', 'ui/permit.html?demo&what=' + encodeURIComponent('logins:books.example|research'), 560, 420], ['t-history', 'ui/history.html?raw&demo', 1440, 810], ['t-shortcuts', 'ui/shortcuts.html?raw&demo', 1440, 810], ['t-look', 'ui/settings.html?raw#appearance', 1440, 810], ['t-scratch', 'ui/scratch.html', 380, 640], ['t-popup', 'popup.html', 380, 640]]) { const p = await tab(X + u, w, h); await sleep(1500); if (n === 'ask-login') { await p.evaluate(() => { document.getElementById('asks').hidden = true; }); /* the sample rows are about settings */ await spot(p, 'ask-1h', (await p.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === '1 hour'))).asElement()); } if (n === 't-look') { await p.evaluate(() => [...document.querySelectorAll('a')].find((e) => /Appearance/.test(e.textContent))?.click()); await sleep(900); } await shot(p, n); await p.close(); }
  },
  async tiles() { // pictures for the grid and the two accounts
    for (const who of ['asha', 'ravi']) { const p = await tab('http://mail.example/inbox?as=' + who, 760, 720); await shot(p, 'inbox-' + who); await p.close(); }
    const sw = await (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js')).worker();
    const l = await tab(`http://127.0.0.1:${site.address().port}/lecture`, 1440, 810); await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: 'http://127.0.0.1/lecture*' }); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content/shot.js'] }); }); await sleep(1500); await shot(l, 'shot-pick'); await l.reload(); await sleep(1500);
    const c = await l.createCDPSession(), src = fs.readFileSync(path.join(HERE, '../../extension/pipwin.js'), 'utf8').replace(/export function/g, 'function'), run = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    try { await run("document.querySelector('video').play().then(()=>true)"); await sleep(3500); const got = await run(`(() => { ${src}; return pipMain(); })()`); await sleep(1500); console.log('pop-out', got); let win = null; for (const t of await b.targets()) if (t.type() === 'page' && t.url() === 'about:blank') { const q = await t.page(); if (q && await q.evaluate(() => !!document.querySelector('video')).catch(() => false)) win = t; } const w = win && await win.page(); if (w) { await w.setViewport({ width: 640, height: 360, deviceScaleFactor: 2 }); await w.mouse.move(320, 200); await sleep(700); await shot(w, 'popout'); } else { console.log('no pop-out target', JSON.stringify(await fetch(`http://127.0.0.1:${port}/json/list`).then((q) => q.json()).then((l) => l.map((t) => [t.type, t.url.slice(0, 50), t.title]))));
      const markup = await run("(() => { const d = documentPictureInPicture.window.document, v = d.querySelector('video'); return JSON.stringify([d.documentElement.outerHTML, innerWidth, documentPictureInPicture.window.innerWidth, documentPictureInPicture.window.innerHeight, v.currentTime]); })()"); const [h, , w1, h1, at] = JSON.parse(markup); console.log('window', w1, h1); fs.writeFileSync(path.join(HERE, 'out', 'pip.html'), h); } } catch (e) { console.log('pop-out failed:', e.message.slice(0, 200)); }
  },
  async long() { // a long page as one picture
    const p = await tab(S + '/guide', 1440, 810), sw = await (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js')).worker(); await sleep(1500); await shot(p, 'guide');
    await p.screenshot({ path: path.join(OUT, 'guide-long.png'), fullPage: true }); await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: '*://books.example/guide*' }); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content/shot.js'] }); }); await sleep(1200); await shot(p, 'guide-pick');
    await p.keyboard.press('w'); await sleep(3500); await shot(p, 'guide-done');
  },
  async pdftiles() {
    const src = await tab(S + '/pages.html', 900, 1200), file = path.join(root, 'island.pdf'); await src.pdf({ path: file, format: 'A5', printBackground: true }); await src.close();
    const p = await tab(X + 'pdf/viewer.html', 1440, 810); await (await p.$('#pickPdf')).uploadFile(file); await sleep(3500); await p.click('[data-tool=organize]'); await sleep(2000); await shot(p, 't-organize'); await p.click('[data-tool=view]'); await p.evaluate(() => document.querySelector('#lockDlg').showModal()); await sleep(500); await shot(p, 't-lock');
  },
  async sent() { // the vertical's booking as it leaves: edited, signed, saved, and the saved file opened again
    const src = await tab(S + '/booking.html', 900, 1200), file = path.join(root, 'booking3.pdf'); await src.evaluate(() => [...document.querySelectorAll('p')].find((e) => /555/.test(e.textContent)).remove()); await src.pdf({ path: file, format: 'A5', printBackground: true }); await src.close();
    const p = await tab(X + 'pdf/viewer.html', 600, 960); await (await p.$('#pickPdf')).uploadFile(file); await sleep(3500); await p.click('[data-tool=edit]'); await sleep(1200);
    const w = await p.evaluate(() => { const s = [...document.querySelectorAll('.page .textlayer span')].find((e) => /Friday/.test(e.textContent)), t = s.firstChild, i = s.textContent.indexOf('Friday'), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 6); const q = r.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
    await p.mouse.click(w.x, w.y, { count: 2 }); await sleep(900); await p.keyboard.type('Monday', { delay: 120 }); await sleep(900); await p.keyboard.press('Enter'); await sleep(1500);
    await p.click('[data-tool=sign]'); await sleep(700); await p.click('#signMode [data-m=type]'); await p.type('#signName', 'Asha Verma'); await sleep(1200); await p.click('#signOk'); await sleep(900);
    const at = await p.evaluate(() => { const r = document.querySelector('.page').getBoundingClientRect(); return { x: r.x + r.width * .34, y: Math.min(r.y + r.height * .74, innerHeight - 110) }; }); await p.mouse.click(at.x, at.y); await sleep(2500);
    await p.evaluate(() => { window.saveAs0 = URL.createObjectURL; URL.createObjectURL = (b) => { const f = new FileReader(); f.onload = () => { window.savedPdf = f.result.split(',')[1]; }; f.readAsDataURL(b); return window.saveAs0.call(URL, b); }; });
    await p.evaluate(() => { HTMLAnchorElement.prototype.click = () => {}; document.querySelector('#download').click(); }); await sleep(2500); const out = path.join(root, 'sent.pdf'); fs.writeFileSync(out, Buffer.from(await p.evaluate(() => window.savedPdf), 'base64')); await p.close(); console.log(execFileSync('pdftotext', ['-layout', out, '-'], { encoding: 'utf8' }));
    const o = await tab(X + 'pdf/viewer.html', 600, 960); await (await o.$('#pickPdf')).uploadFile(out); await sleep(6000); await spot(o, 'pdf-sent-v', '.page'); await shot(o, 'pdf-sent-v'); await o.close();
  },
  async pdf() { // edit, redact (and check that the number has left the saved file), sign
    const src = await tab(S + '/booking.html', 900, 1200), file = path.join(root, 'booking.pdf'); await src.pdf({ path: file, format: 'A5', printBackground: true }); await src.close();
    for (const [k, w, h] of SIZES.slice(0, 1)) {
      const p = await tab(X + 'pdf/viewer.html', w, h); await (await p.$('#pickPdf')).uploadFile(file); await sleep(3500); await shot(p, 'pdf-open' + k);
      await spot(p, 'pdf-edit' + k, '[data-tool=edit]'); await p.click('[data-tool=edit]'); await sleep(1200); await shot(p, 'pdf-edit' + k);
      const w0 = await p.evaluate(() => { const s = [...document.querySelectorAll('.page .textlayer span')].find((e) => /Friday/.test(e.textContent)); if (!s) return null; const t = s.firstChild, i = s.textContent.indexOf('Friday'), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 6); const q = r.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; });
      if (!w0) throw new Error('no "Friday" on the page'); spots['pdf-word' + k] = w0;
      await p.mouse.click(w0.x + w0.w / 2, w0.y + w0.h / 2, { count: 2 }); await sleep(900); await shot(p, 'pdf-type-0' + k);
      for (const [i, c] of [...'Monday'].entries()) { await p.keyboard.type(c); await sleep(350); await shot(p, `pdf-type-${i + 1}${k}`); }
      await sleep(900); await p.keyboard.press('Enter'); await sleep(1500); await shot(p, 'pdf-edited' + k);
      if (!(await p.evaluate(() => /Leaving Monday/.test(document.querySelector('.page .textlayer').textContent)))) throw new Error('the edit was not kept');
      await p.evaluate(() => { const make = URL.createObjectURL; URL.createObjectURL = (x) => { x.arrayBuffer().then((a) => { window.savedPdf = btoa(Array.from(new Uint8Array(a), (c) => String.fromCharCode(c)).join('')); }); return make.call(URL, x); }; HTMLAnchorElement.prototype.click = () => {}; });
      const text = async (n) => { await p.click('#download'); await sleep(1500); const f = path.join(root, n + '.pdf'); fs.writeFileSync(f, Buffer.from(await p.evaluate(() => window.savedPdf), 'base64')); return [execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }), fs.readFileSync(f)]; };
      const [before] = await text('before'); if (!/555 0142/.test(before)) throw new Error('the check cannot see the number even before it is redacted');
      await p.click('[data-tool=redact]'); await sleep(600); const q = await p.evaluate(() => { const at = (word) => { const s = [...document.querySelectorAll('.page .textlayer span')].find((e) => e.textContent.includes(word)), t = s.firstChild, i = s.textContent.indexOf(word), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + word.length); return r.getBoundingClientRect(); }; const m = at('555'), n = at('0142'); return { x: m.x, y: m.y, w: n.right - m.x, h: m.height }; }); spots['pdf-phone' + k] = q;
      await p.mouse.move(q.x - 3, q.y - 1); await p.mouse.down(); await p.mouse.move(q.x + q.w * .6, q.y + q.h, { steps: 4 }); await p.mouse.move(q.x + q.w + 3, q.y + q.h + 1, { steps: 3 }); await shot(p, 'pdf-drag' + k); await p.mouse.up(); await sleep(1500); await shot(p, 'pdf-redacted' + k);
      await spot(p, 'pdf-sign' + k, '[data-tool=sign]'); await p.click('[data-tool=sign]'); await sleep(700); await p.click('#signMode [data-m=type]'); await p.type('#signName', 'Asha Verma'); await sleep(1200); await shot(p, 'pdf-sign' + k);
      await spot(p, 'pdf-ok' + k, '#signOk'); await p.click('#signOk'); await sleep(900);
      const at = await p.evaluate(() => { const r = document.querySelector('.page').getBoundingClientRect(); return { x: r.x + r.width * .34, y: Math.min(r.y + r.height * .74, innerHeight - 110), w: 0, h: 0 }; }); spots['pdf-place' + k] = at;
      await p.mouse.click(at.x, at.y); await sleep(2500); await shot(p, 'pdf-signed' + k); const [after, raw] = await text('after'); console.log('saved file, text:', JSON.stringify(after.replace(/\s+/g, ' ')), '| number readable:', /555|0142/.test(after), '| in the raw bytes:', raw.includes('555 0142')); if (/0142/.test(after)) throw new Error('the redacted number is still in the file'); await p.close();
    }
  },
  async macro() {
    for (const [k, w, h] of SIZES) {
      price = '₹2,499';
      const m = await tab(X + 'ui/macros.html?raw#steps', w, h); await m.type('#recUrl', S + '/shop'); await spot(m, 'rec' + k, '#recBtn'); await shot(m, 'macro-0' + k); await m.click('#recBtn');
      let s; for (let i = 0; i < 50 && !s; i++) { await sleep(200); s = (await b.pages()).find((x) => x.url() === S + '/shop'); } if (!s) throw new Error('the recorded page did not open');
      await s.setViewport({ width: w, height: h, deviceScaleFactor: 2 }); await s.waitForSelector('#q'); await sleep(900); await spot(s, 'm-q' + k, '#q'); await shot(s, 'macro-1' + k);
      await s.click('#q'); await s.type('#q', 'monsoon'); await spot(s, 'm-go' + k, 'form button'); await shot(s, 'macro-2' + k); await s.click('form button'); await sleep(900); await spot(s, 'm-link' + k, 'main a'); await shot(s, 'macro-3' + k);
      await s.click('main a'); await sleep(900); await spot(s, 'm-add' + k, 'main button'); await shot(s, 'macro-4' + k); await s.click('main button'); await sleep(500); await shot(s, 'macro-5' + k);
      const r = await (await s.$('gamblium-macro-bar')).boundingBox(); spots['m-stop' + k] = { x: r.x + r.width - 62, y: r.y, w: 60, h: r.height }; await s.mouse.click(r.x + r.width - 32, r.y + r.height / 2); await sleep(1800);
      const l = await tab(X + 'ui/macros.html?raw', w, h); await l.$eval('#draftName', (e) => { e.value = 'Atlas to basket'; e.dispatchEvent(new Event('input')); }); await l.click('#draftSave'); await sleep(900);
      const play = (await l.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.checkVisibility() && e.textContent.trim() === 'Replay'))).asElement(); await spot(l, 'm-replay' + k, play); await shot(l, 'macro-6' + k); await play.click(); await sleep(500); await shot(l, 'macro-7' + k); await sleep(6000); await shot(l, 'macro-8' + k);
      const say = await l.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'macro-list' })).macros[0].lastResult); if (!say?.ok) throw new Error('the replay did not work: ' + JSON.stringify(say));
      await l.goto(X + 'ui/macros.html?raw'); await sleep(900); await l.type('#addUrl', S + '/atlas' + (k ? '?tall' : '')); await l.click('#addBtn'); await sleep(1500); await shot(l, 'watch-0' + k); price = '₹1,899';
      const now = (await l.evaluateHandle(() => [...document.querySelectorAll('button')].find((e) => e.checkVisibility() && e.textContent.trim() === 'Check now'))).asElement(); if (now) { await spot(l, 'w-now' + k, now); await now.click(); } await sleep(1800); await shot(l, 'watch-1' + k);
      if (!(await l.$('.wchange'))) throw new Error('the watch saw no change');
      await l.evaluate(async () => { for (const x of (await chrome.runtime.sendMessage({ type: 'macro-list' })).macros) await chrome.runtime.sendMessage({ type: 'macro-delete', id: x.id }); }); for (const t of await b.pages()) if (/example|macros/.test(t.url())) await t.close().catch(() => {});
    }
  },
};
try {
  execFileSync(exe, ['launch', ...(want.includes('dark') ? ['--theme', 'moon-dark', '--force-dark'] : []), '--user-data-dir', prof, '--debug-port', String(port), '--', '--headless=new', '--mute-audio', `--host-resolver-rules=MAP *.example:80 127.0.0.1:${site.address().port}`, 'about:blank'], { env, stdio: 'pipe' });
  for (let i = 0; i < 60 && !b; i++) { await sleep(400); b = await pp.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); }
  await b.waitForTarget((t) => t.type() === 'service_worker' && t.url() === X + 'background.js', { timeout: 60000 }); await sleep(3000);
  for (const n of want.length ? want : Object.keys(SECTIONS)) await SECTIONS[n]().catch(async (e) => { failed.push(`${n}: ${e.message}`); console.log('FAILED', n, e.message); const p = (await b.pages()).pop(); await p?.screenshot({ path: path.join(OUT, `fault-${n}.png`) }).catch(() => {}); });
} finally {
  fs.writeFileSync(SPOTS, JSON.stringify(spots, null, 1));
  await b?.disconnect(); try { execFileSync(exe, ['close', '--user-data-dir', prof], { env, stdio: 'ignore', timeout: 20000 }); } catch {}
  site.closeAllConnections(); site.close(); await sleep(2500);
  for (const f of mine()) if (!had.has(f)) fs.rmSync(path.join(DL, f), { force: true });
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }); } catch { console.log('left behind', root); }
}
process.exit(failed.length ? 1 : 0);
