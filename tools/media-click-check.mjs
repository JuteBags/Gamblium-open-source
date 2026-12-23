// The video right-clicked is the one saved, headless, against a freshly built helper: a post that
// quotes another, each with its video, laid out as X does (the quoted post's link comes first).
// The page is ours, answered in x.com's place; the sheet, the helper and what it reads from the
// site are real, so this needs the network. Saves one small video and checks its name.
// Usage: node tools/media-click-check.mjs <new folder>   (after cargo build --release -p gamblium;
// the native host com.gamblium.dev must point at target\release\gamblium.exe)
// Everything it makes (profile, copy of the extension, the saved video, pictures) goes into that
// folder and is left there.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
if (!process.argv[2] || existsSync(process.argv[2])) { console.log('give a folder that does not exist yet'); process.exit(2); }
const out = path.resolve(process.argv[2]);
const exe = path.resolve('target/release/gamblium.exe');
const EXT = 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia';
const home = path.join(out, 'home'), dir = path.join(out, 'profile'), downloads = path.join(out, 'downloads');
mkdirSync(path.join(dir, 'Default'), { recursive: true });
mkdirSync(downloads);
writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads } }));
for (const d of ['extension', 'presets']) cpSync(d, path.join(home, d), { recursive: true });
const bg = path.join(home, 'extension', 'background.js');
writeFileSync(bg, readFileSync(bg, 'utf8').replaceAll('"com.gamblium.host"', '"com.gamblium.dev"'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ` (${x})`}`); };

const POST = '/SarvamAI/status/2135613013038346664', QUOTED = '/SarvamForDevs/status/2135248449931198506';
const TOP = 'https://pbs.twimg.com/amplify_video_thumb/2135608698689245184/img/JzXQu5Kbs9mred-k.jpg';
const GIF = 'https://pbs.twimg.com/tweet_video_thumb/HaHsm3BbIAAof0m.jpg';
const video = (poster) => `<div style="position:relative"><video poster="${poster}" width="480" height="270" style="background:#234;display:block"></video><div style="position:absolute;inset:0"></div></div>`;
const html = (quoteLink) => `<!doctype html><title>Post</title><body style="margin:0;font:15px sans-serif"><article style="width:500px">
  <a href="/SarvamAI">Sarvam</a><p>Registrations are open</p>${video(TOP)}
  <div role="link" tabindex="0"><p>Sarvam for Developers</p>${quoteLink ? `<a href="${QUOTED}">Show more</a>` : ''}${video(GIF)}</div>
  <a href="${POST}"><time datetime="2026-12-23T05:46:34.000Z">11:16 AM</time></a></article>`;

const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', 'about:blank'], { stdio: 'ignore', env: { ...process.env, GAMBLIUM_HOME: home } });
let b;
for (let i = 0; i < 60 && !b; i++) { b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!b) await sleep(250); }
try {
  await sleep(3000);
  const p = await b.newPage();
  await p.setViewport({ width: 1000, height: 900 });
  let link = true;
  await p.setRequestInterception(true);
  p.on('request', (q) => {
    if (q.isNavigationRequest() && q.url().startsWith('https://x.com/')) return void q.respond({ status: 200, contentType: 'text/html', body: html(link) });
    q.continue();
  });
  // Right-click a video, choose "Download video…", and wait for what the sheet shows.
  const open = async (at, nth) => {
    await p.goto('https://x.com' + at); await sleep(800);
    const box = await (await p.$$('video'))[nth].boundingBox();
    await p.mouse.click(box.x + 60, box.y + 60, { button: 'right' }); await sleep(500);
    await p.screenshot({ path: path.join(out, 'menu.png') });
    // The menu is a closed shadow root: its entry is clicked where it stands, fitted to the screen.
    const height = 364, top = Math.min(box.y + 60, 900 - height - 8);
    await p.mouse.click(box.x + 150, top + 93);
    for (let i = 0; i < 120; i++) {
      await sleep(250);
      const f = p.frames().find((x) => x.url().startsWith(`${EXT}/ui/mediasave.html`));
      const v = f && await f.evaluate(() => { const o = [...document.querySelectorAll('.pane')].find((x) => !x.hidden); return { pane: o?.id, url: new URLSearchParams(location.search).get('url'), which: document.getElementById('which').selectedOptions[0]?.textContent, thumb: document.getElementById('thumb').src, text: o?.innerText }; }).catch(() => null);
      if (v && v.pane && v.pane !== 'reading') return { ...v, f };
    }
    return { pane: 'nothing opened', thumb: '' };
  };
  const say = ({ f, ...v }) => JSON.stringify(v);
  let v = await open(POST, 1);
  check('the quoted post\'s video: that one', v.pane === 'choose' && v.thumb.includes('HaHsm3BbIAAof0m'), say(v));
  v = await open('/home', 0);
  check('in a feed, the post\'s own video: that one', v.url === 'https://x.com' + POST && v.thumb.includes('2135608698689245184'), say(v));
  link = false;
  v = await open(POST, 1);
  check('the quoted video when the quote has no link of its own', v.url === 'https://x.com' + POST && v.thumb.includes('HaHsm3BbIAAof0m') && /^2 of 2/.test(v.which), say(v));
  link = true;
  v = await open(POST, 0);
  check('the post\'s own video, with a quoted one under it: that one', v.url === 'https://x.com' + POST && v.thumb.includes('2135608698689245184') && /^1 of 2/.test(v.which), say(v));
  await sleep(1000);
  await p.screenshot({ path: path.join(out, 'clicked.png') });
  await v.f?.evaluate(() => { const o = [...document.querySelectorAll('input[name=q]')].filter((x) => x.value !== 'audio').pop(); o.checked = true; document.getElementById('save').click(); });
  const ext = await b.newPage();
  await ext.setViewport({ width: 1180, height: 700 });
  await ext.goto(`${EXT}/ui/downloads.html`);
  let saved = null;
  for (let i = 0; i < 80 && !saved; i++) {
    await sleep(500);
    saved = readdirSync(downloads).find((n) => /\.(mp4|mkv)$/.test(n) && !/\.(f[^.]+|temp)\.\w+$/.test(n)) || null;
  }
  check('saved as <username>_<when it was posted>.mp4', /^SarvamAI_2026-12-23_\d\d-\d\d-34\.mp4$/.test(saved || ''), saved || readdirSync(downloads).join(', ') || 'no file');
  await sleep(2500);
  if (saved) {
    const s = execFileSync(path.join(process.env.LOCALAPPDATA, 'Gamblium/app/media/ffprobe.exe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(downloads, saved)]).toString();
    check('and it is the ten-second one', Math.abs(Number(s) - 10) < 0.5, s);
  }
  await ext.screenshot({ path: path.join(out, 'downloads.png') });
  // Nothing to tell the videos apart by: the person is asked, and nothing can be saved before.
  await ext.setViewport({ width: 420, height: 320 });
  await ext.goto(`${EXT}/ui/mediasave.html?demo=several`); await sleep(1200);
  const ask = () => ext.evaluate(() => ({ title: document.getElementById('title').textContent, save: document.getElementById('save').disabled, pick: document.getElementById('which').selectedOptions[0].textContent }));
  v = await ask();
  check('not told apart: it asks, with nothing chosen', v.save && v.pick === 'Choose one' && /2 videos/.test(v.title), JSON.stringify(v));
  await ext.screenshot({ path: path.join(out, 'ask.png') });
  await ext.select('#which', '1'); await sleep(200);
  v = await ask();
  check('chosen: it can be saved', !v.save && /^2 of 2/.test(v.pick), JSON.stringify(v));
} finally {
  await b?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
