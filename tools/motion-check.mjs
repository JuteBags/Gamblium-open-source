// Motion of our own pages, headless: it plays when asked, ends, and an open page runs nothing.
// Usage: GAMBLIUM_HOME=<checkout> node tools/motion-check.mjs [shots dir]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const out = process.argv[2];
const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const X = 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ` (${x})`}`); };
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-motion-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', 'about:blank'], { stdio: 'ignore' });
let b;
for (let i = 0; i < 60 && !b; i++) { b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!b) await sleep(250); }
try {
  await sleep(3000);
  const p = await b.newPage();
  await p.setViewport({ width: 1180, height: 760 });
  const shot = (n) => out && p.screenshot({ path: path.join(out, `${n}.png`) });
  const running = (f = p) => f.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName || a.transitionProperty || a.constructor.name));
  // Each page, left open: nothing runs.
  for (const u of ['ui/dashboard.html', 'ui/sessions.html?demo', 'ui/downloads.html?demo', 'ui/history.html', 'ui/phone.html?demo', 'ui/macros.html?demo', 'ui/watching.html', 'ui/security.html', 'ui/settings.html', 'popup.html']) {
    await p.goto(X + u + (u.includes('?') ? '&raw' : '?raw'));
    await sleep(1500);
    const r = await running();
    check(`still when left open: ${u}`, r.length === 0, r.join());
    await shot(u.replace(/\W+/g, '-'));
  }
  // From page to page, inside the new tab's frame as people use it.
  await p.goto('chrome://newtab/#/downloads');
  await sleep(1500);
  const frame = () => p.frames().find((f) => /\/ui\//.test(f.url())) || p.mainFrame();
  await frame().evaluate(() => addEventListener('pageswap', (e) => sessionStorage.setItem('vt', String(!!e.viewTransition))));
  await frame().click('.bar nav a[href="macros.html"]');
  await sleep(900);
  const vt = await frame().evaluate(() => [location.pathname, sessionStorage.getItem('vt')]);
  check('page to page: the side menu stays, the page fades', /macros/.test(vt[0]) && vt[1] === 'true', vt.join());
  check('and it is over', (await running(frame())).length === 0);
  // Every page in turn by its link, and one opened by its plain address: nothing is reported as an error.
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  for (const h of ['dashboard', 'sessions', 'downloads', 'history', 'phone', 'watching', 'security', 'settings']) {
    await frame().click(`.bar nav a[href="${h}.html"]`);
    await sleep(700);
  }
  const clicks = errors.length;
  await p.goto(X + 'ui/history.html');
  await sleep(2000);
  check('no errors from page to page', !clicks && !errors.length, `clicks: ${clicks}; ${errors.join(' | ')}`);
  // A filter's marker slides.
  await p.goto(X + 'ui/history.html?raw');
  await sleep(1200);
  const seg = await p.evaluate(async () => {
    const s = document.querySelector('#whens'); const x = () => getComputedStyle(s, '::before').left;
    const a = x(); [...s.querySelectorAll('button')].pop().click(); await new Promise((r) => setTimeout(r, 60)); const mid = x(); await new Promise((r) => setTimeout(r, 500)); return [a, mid, x()].map(parseFloat);
  });
  check('a filter slides to its place', seg[0] < seg[1] && seg[1] < seg[2], seg.join());
  // A fold opens at its own height.
  await p.goto(X + 'ui/security.html?raw');
  await sleep(1200);
  const fold = await p.evaluate(async () => {
    const d = [...document.querySelectorAll('details')].find((x) => x.checkVisibility()); const h = () => d.offsetHeight;
    const a = h(); d.open = true; await new Promise((r) => setTimeout(r, 50)); const mid = h(); await new Promise((r) => setTimeout(r, 500)); return [a, mid, h()];
  });
  check('a fold opens smoothly', fold[0] < fold[1] && fold[1] < fold[2], fold.join());
  await shot('security-open');
  // The menu's inner panel.
  await p.setViewport({ width: 400, height: 720 });
  await p.goto(X + 'popup.html');
  await sleep(1200);
  const menu = await p.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.trim() === 'Menu').click(); await wait(300);
    [...document.querySelectorAll('#menuRows .mrow')].find((x) => x.textContent.startsWith('Macros')).click(); await wait(40);
    const f = document.getElementById('flyout'); const a = getComputedStyle(f).animationName; await wait(400);
    document.querySelector('.subback').click(); await wait(40); const c = getComputedStyle(document.getElementById('menuRows')).animationName; await wait(400);
    return [a, c, document.getAnimations().length];
  });
  check('the menu goes in and back', menu.join() === 'deeper,backout,0', menu.join());
  // Less motion asked for: none.
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await p.goto(X + 'ui/history.html?raw');
  await sleep(1000);
  const calm = await p.evaluate(async () => { [...document.querySelectorAll('#whens button')].pop().click(); await new Promise((r) => setTimeout(r, 30)); return document.getAnimations().length; });
  check('less motion asked for: none', calm === 0, String(calm));
} finally {
  await b?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
