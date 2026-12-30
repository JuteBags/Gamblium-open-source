// The two short demos on the Macros and Watching pages, and their GIFs for the README: the real
// pages in a headless Gamblium, used with real input, with a drawn pointer and a caption line.
// Usage: GAMBLIUM_HOME=<checkout> node tools/make-demos.mjs [macro|watch]   (needs ffmpeg)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const only = process.argv[2];
const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const X = 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FPS = 12, W = 960, H = 600;
// A made-up shop, under a name the browser alone resolves.
let price = '₹2,499';
const css = '<meta name="viewport" content="width=device-width"><style>body{margin:0;font:16px/1.5 "Segoe UI",sans-serif;background:#f6f5f1;color:#1d2521}header{padding:16px 40px;background:#1f4d3a;color:#fff;font-weight:600;font-size:18px}main{padding:36px 40px;max-width:720px}h1{font-size:30px;margin:0 0 14px}input{width:300px;height:42px;padding:0 14px;border:1px solid #9aa79f;border-radius:8px;font:inherit}button{height:44px;padding:0 20px;border:0;border-radius:8px;background:#1f4d3a;color:#fff;font:600 16px "Segoe UI";margin-left:8px}a{display:inline-block;padding:16px 20px;background:#fff;border-radius:10px;color:#1f4d3a;font-weight:600;font-size:18px}.price{font-size:34px;font-weight:700;margin:6px 0 18px}main>button{margin:0}</style>';
const site = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  const page = (title, body) => r.end(`<!doctype html><title>${title}</title>${css}<header>Paper Lane Books</header><main>${body}</main>`);
  if (u.pathname === '/search') return page('Results', '<h1>1 result</h1><a href="/atlas">The Monsoon Atlas</a>');
  if (u.pathname === '/atlas') return page('The Monsoon Atlas', `<h1>The Monsoon Atlas</h1>Hardback, 312 pages<p class="price">${price}</p><button onclick="this.textContent='Added to basket'">Add to basket</button>`);
  if (u.pathname === '/') return page('Paper Lane Books', '<h1>Find a book</h1><form action="/search"><input id="q" name="q" placeholder="Title or author"><button>Search</button></form>');
  r.end('');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-demo-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', `--host-resolver-rules=MAP books.example:80 127.0.0.1:${site.address().port}`, 'about:blank'], { stdio: 'ignore' });
let b;
for (let i = 0; i < 60 && !b; i++) { b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!b) await sleep(250); }

/** One film: the page on screen, a pointer that moves to what is clicked, a caption, frames. */
function film(name) {
  const frames = mkdtempSync(path.join(tmpdir(), 'gamblium-frames-'));
  let n = 0, page = null, x = 700, y = 420, caption = '';
  const view = async (p) => {
    page = p;
    await p.bringToFront(); // headless: nothing comes up on this computer's screen
    await p.setViewport({ width: W, height: H });
  };
  // Drawn into a layer of its own just for the picture; the page's own handlers never see it.
  const draw = (down) => page.evaluate((x, y, text, down) => {
    let h = document.getElementById('demo-layer');
    if (!h) { h = document.createElement('gamblium-demo-layer'); h.id = 'demo-layer'; h.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'; document.documentElement.append(h); h.attachShadow({ mode: 'open' }); }
    h.shadowRoot.innerHTML = `<div style="position:absolute;left:0;right:0;top:0;height:46px;display:grid;place-items:center;background:#0b0c0e;color:#f2f3f5;font:600 17px 'Segoe UI',sans-serif"></div>${down ? `<i style="position:absolute;left:${x - 15}px;top:${y - 15}px;width:30px;height:30px;border-radius:50%;background:rgb(120 160 255/.45)"></i>` : ''}<svg style="position:absolute;left:${x - 2}px;top:${y - 2}px" width="22" height="28" viewBox="0 0 22 28"><path d="M2 2v20l5.200-4.700 3.300 7.700 3.700-1.600-3.300-7.500H18z" fill="#111" stroke="#fff" stroke-width="1.600"/></svg>`;
    h.shadowRoot.firstChild.textContent = text;
  }, x, y, caption, !!down).catch(() => {});
  const frame = async (down) => { await draw(down); writeFileSync(path.join(frames, `${String(n++).padStart(4, '0')}.png`), await page.screenshot()); };
  const hold = async (s) => { for (let i = 0; i < s * FPS; i++) await frame(); };
  const say = (t) => { caption = t; };
  const to = async (sel) => {
    const el = typeof sel === 'string' ? await page.waitForSelector(sel, { timeout: 5000 }) : sel;
    await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    const r = await el.boundingBox();
    const [tx, ty, fx, fy] = [r.x + Math.min(r.width / 2, 120), r.y + r.height / 2, x, y];
    for (let i = 1; i <= 7; i++) { const t = 1 - (1 - i / 7) ** 3; x = fx + (tx - fx) * t; y = fy + (ty - fy) * t; await frame(); }
  };
  const click = async (sel) => { await to(sel); await frame(true); await page.mouse.click(x, y); await frame(true); await frame(); };
  const type = async (sel, text) => { await click(sel); for (let i = 0; i < text.length; i += 2) { await page.keyboard.type(text.slice(i, i + 2)); await frame(); } };
  const save = () => {
    mkdirSync('extension/ui/demo', { recursive: true }); mkdirSync('docs/design', { recursive: true });
    const src = ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(frames, '%04d.png')];
    execFileSync('ffmpeg', [...src, '-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', '-pix_fmt', 'yuv420p', '-g', '48', `extension/ui/demo/${name}.webm`]);
    execFileSync('ffmpeg', [...src, '-vf', 'fps=8,scale=760:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', `docs/design/demo-${name}.gif`]);
    rmSync(frames, { recursive: true, force: true });
    for (const f of [`extension/ui/demo/${name}.webm`, `docs/design/demo-${name}.gif`]) console.log(f, Math.round(statSync(f).size / 1024), 'KB,', (n / FPS).toFixed(1), 's');
  };
  return { view, hold, say, to, click, type, save, page: () => page };
}
const pageAt = async (re) => { for (let i = 0; i < 50; i++) { for (const p of await b.pages()) if (re.test(p.url())) return p; await sleep(100); } throw new Error(`no page ${re}`); };
const button = (p, text, within = 'body') => p.evaluateHandle((t, w) => [...document.querySelectorAll(`${w} button`)].find((e) => e.checkVisibility() && e.textContent.trim() === t), text, within).then((h) => h.asElement());
const ours = async (file) => { const p = await b.newPage(); await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]); await p.setViewport({ width: W, height: H }); const [page, at = ''] = file.split('#'); await p.goto(`${X}ui/${page}?raw${at && '#' + at}`); await p.addStyleTag({ content: 'body{padding-top:46px} .howto{display:none!important}' }); await sleep(500); return p; };

try {
  await sleep(3000);
  if (only !== 'watch') {
    const f = film('macro');
    await f.view(await ours('macros.html#steps'));
    f.say('Type the page to start from and press Record');
    await f.hold(1);
    await f.type('#recUrl', 'http://books.example');
    await f.click('#recBtn');
    const shop = await pageAt(/books\.example/);
    await shop.waitForSelector('#q'); await sleep(500);
    await f.view(shop);
    f.say('Use the page as usual: every step is kept');
    await f.hold(0.7);
    await f.type('#q', 'monsoon');
    await f.click('form button'); await sleep(700);
    await f.click('a'); await sleep(700);
    await f.click('main > button');
    await f.hold(0.5);
    f.say('Press Stop when you are done');
    const bar = await shop.$('gamblium-macro-bar');
    const r = await bar.boundingBox();
    // The bar is closed to scripts: the pointer goes to where its Stop button is.
    await f.click({ evaluate: async () => {}, boundingBox: async () => ({ x: r.x + r.width - 62, y: r.y, width: 60, height: r.height }) });
    const m = await pageAt(/macros.*draft/);
    await m.setViewport({ width: W, height: H }); await sleep(900);
    const m2 = await ours('macros.html');
    await f.view(m2);
    f.say('Name it and save');
    await f.hold(0.8);
    await m2.$eval('#draftName', (e) => { e.value = ''; });
    await f.type('#draftName', 'Atlas to basket');
    await f.click('#draftSave'); await sleep(300);
    f.say('Replay does it all again, in a tab behind this one');
    await f.click(await button(m2, 'Replay'));
    await f.hold(3.2);
    f.say('Or let it run by itself: More, then Schedule');
    await f.click(await button(m2, 'More')); await sleep(150);
    await f.click(await button(m2, 'Schedule…')); await sleep(200);
    await f.click('.medit.sched input[value=every]');
    await f.click(await button(m2, 'Save schedule')); await sleep(300);
    await f.hold(2.5);
    if (await m2.$('.medit')) throw new Error('the schedule form stayed open');
    f.save();
    const ms = (await m2.evaluate(() => chrome.runtime.sendMessage({ type: 'macro-list' }))).macros;
    if (!ms[0]?.lastResult?.ok || ms[0].schedule?.every !== 15) throw new Error(`the filmed macro did not work: ${JSON.stringify(ms[0])}`);
  }
  if (only !== 'macro') {
    const f = film('watch');
    const p = await ours('macros.html');
    await f.view(p);
    f.say('Type the page to watch, and how often to check it');
    await f.hold(1);
    await f.type('#addUrl', 'http://books.example/atlas');
    await f.click('#addEvery'); await p.$eval('#addEvery', (e) => e.select());
    await f.type('#addEvery', '5').catch(() => {});
    await p.$eval('#addEvery', (e) => { e.value = '5'; });
    await f.click('#addBtn'); await sleep(900);
    f.say('Gamblium checks it in the background');
    await f.hold(1.8);
    price = '₹1,899';
    f.say('The price drops: you get a notification, and see what changed');
    await f.click(await button(p, 'Check now')); await sleep(900);
    await f.hold(3.5);
    f.save();
    if (!(await p.$('.wchange'))) throw new Error('the filmed watch saw no change');
  }
} finally {
  await b?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  site.close(); site.closeAllConnections();
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
