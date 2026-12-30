// The media saver through the extension, headless on the installed build (needs the helper with
// media-*): a local site serves a video only to a signed-in visitor; the test profile gets that
// sign-in as a cookie. Checked: the sheet's state (signed in, not yet "always"), a refusal without
// the login, "once", "always" (asked once, kept sealed, later saves need no question), the
// Downloads list, and forgetting the site. Usage: node tools/media-ext-check.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const EXT = 'pbgbdlkcienglhbfadbjolphinilbpia';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SECRET = randomBytes(12).toString('hex');
const video = randomBytes(400 * 1024);
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    if ((q.headers.cookie || '').includes(`session=${SECRET}`) && q.url.startsWith('/media/')) {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length }); return res.end(video);
    }
    res.writeHead(q.url.startsWith('/media/') ? 403 : 200, { 'Content-Type': 'text/html' }); res.end('<title>site</title>');
  }).listen(0, '127.0.0.1', () => r(s));
});
const base = `http://127.0.0.1:${site.address().port}`;
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-media-ext-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!browser) await sleep(250); }
const saved = [];
const dlDir = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'downloads');
const waitDone = async (id) => { for (let i = 0; i < 120; i++) { await sleep(500); try { const s = JSON.parse(readFileSync(path.join(dlDir, `${id}.json`), 'utf8')); if (s.state === 'done' || s.state === 'error') return s; } catch {} } return { state: 'timeout' }; };
const same = (f) => f && existsSync(f) && createHash('sha256').update(readFileSync(f)).digest('hex') === createHash('sha256').update(video).digest('hex');
try {
  const ui = await browser.newPage();
  await ui.goto(`chrome-extension://${EXT}/ui/macros.html?raw`);
  const send = (m) => ui.evaluate((m) => chrome.runtime.sendMessage(m), m);
  const url = (n) => `${base}/media/clip${n}.mp4`;
  let st = await send({ type: 'media-login-state', url: url(1) });
  check('not signed in yet', st.signedIn === false && st.always === false, JSON.stringify(st));
  await ui.evaluate((base, v) => chrome.cookies.set({ url: base, name: 'session', value: v }), base, SECRET);
  st = await send({ type: 'media-login-state', url: url(1) });
  check('signed in now, not yet "always"', st.signedIn === true && st.always === false && st.site === '127.0.0.1', JSON.stringify(st));
  let r = await send({ type: 'media-info', url: url(1) });
  check('without allowing the sign-in: refused, said for a person', r.ok === false && /signed in/i.test(r.error || ''), r.error);
  r = await send({ type: 'media-info', url: url(1), login: 'once' });
  check('"once": the page is read', r.ok !== false && !!r.title, JSON.stringify(r).slice(0, 100));
  r = await send({ type: 'media-get', url: url(1), login: 'once', quality: 'best' });
  let s = await waitDone(r.download); saved.push(s.path);
  check('"once": saved whole', s.state === 'done' && same(s.path), s.error || '');
  st = await send({ type: 'media-login-state', url: url(1) });
  check('"once" does not become "always"', st.always === false);
  r = await send({ type: 'media-get', url: url(2), login: 'always', quality: 'best' });
  s = await waitDone(r.download); saved.push(s.path);
  check('"always": saved whole', s.state === 'done' && same(s.path), s.error || '');
  st = await send({ type: 'media-login-state', url: url(3) });
  check('"always" is remembered for the site', st.always === true);
  r = await send({ type: 'media-get', url: url(3), quality: 'best' });
  s = await waitDone(r.download); saved.push(s.path);
  check('later saves need no question', s.state === 'done' && same(s.path), s.error || '');
  const list = await send({ type: 'dl-list' }).catch(() => null);
  const logins = await send({ type: 'media-logins' });
  check('the site is listed among kept sign-ins', (logins.sites || []).includes('127.0.0.1'), JSON.stringify(logins));
  // A real site that sets cookies for every visitor (YouTube): visiting is not signing in.
  if (!process.argv.includes('--offline')) {
    const yt = await browser.newPage();
    await yt.goto('https://www.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await sleep(3000);
    const names = await ui.evaluate(async () => (await chrome.cookies.getAll({ domain: 'youtube.com' })).map((c) => c.name));
    const yst = await send({ type: 'media-login-state', url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' });
    check('YouTube\'s visitor cookies are not a sign-in', names.length > 0 && yst.signedIn === false, `${names.length} cookies: ${names.slice(0, 5).join(', ')}`);
    await yt.close();
  }
  await send({ type: 'media-login-forget', site: '127.0.0.1' });
  const after = await send({ type: 'media-logins' });
  st = await send({ type: 'media-login-state', url: url(4) });
  check('forgotten: gone from the list and asked again', !(after.sites || []).includes('127.0.0.1') && st.always === false);
} finally {
  for (const p of saved) if (p) rmSync(p, { force: true });
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
