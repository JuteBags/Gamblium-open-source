// The Phone page with this laptop's own Wi-Fi, headless, against a freshly built helper.
// Only Windows' switching the hotspot on is stood in for (it changes this computer's network):
// everything before and after it is the real page, helper and phone link.
// Usage: node tools/phone-page-check.mjs [shots dir]   (after cargo build --release -p gamblium;
// the native host com.gamblium.dev must point at target\release\gamblium.exe)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const out = process.argv[2];
const exe = path.resolve('target/release/gamblium.exe');
const home = mkdtempSync(path.join(tmpdir(), 'gamblium-phome-'));
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-phone-'));
for (const d of ['extension', 'presets']) cpSync(d, path.join(home, d), { recursive: true });
const bg = path.join(home, 'extension', 'background.js');
writeFileSync(bg, readFileSync(bg, 'utf8').replaceAll('"com.gamblium.host"', '"com.gamblium.dev"'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ` (${x})`}`); };
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['phone', 'stop'], { stdio: 'ignore' }); // one left by another build would answer
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', 'about:blank'], { stdio: 'ignore', env: { ...process.env, GAMBLIUM_HOME: home } });
let b;
for (let i = 0; i < 60 && !b; i++) { b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!b) await sleep(250); }
try {
  await sleep(3000);
  const p = await b.newPage();
  await p.setViewport({ width: 1180, height: 860 });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const svg = (t) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220"><rect width="220" height="220" fill="#fff"/><path d="${t}" fill="#111"/></svg>`;
  let on = false, phones = 0, refuse = false;
  const asked = [];
  const view = () => (on ? { on: true, ours: true, ssid: 'LAPTOP 4821', password: '7h2K9p4m', phones, address: '192.168.137.1', port: 5000, wifiSvg: svg('M20 20h60v60h-60z'), pageSvg: svg('M120 120h60v60h-60z') } : { on: false });
  await p.setRequestInterception(true);
  p.on('request', (q) => {
    const m = q.url().match(/^http:\/\/127\.0\.0\.1:\d+\/l\/[0-9a-f]+\/hotspot(\/on|\/off)?$/);
    if (!m) return void q.continue();
    asked.push(q.method() + (m[1] || ''));
    if (m[1] === '/on' && refuse) return void q.respond({ status: 400, contentType: 'application/json', body: '{"error":"Wi-Fi is switched off on this laptop. Switch it on and try again."}' });
    if (m[1]) on = m[1] === '/on';
    q.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(view()) });
  });
  const shot = (n) => out && p.screenshot({ path: path.join(out, `phone-${n}.png`) });
  const read = () => p.evaluate(() => ({ title: document.getElementById('joinTitle').textContent, btn: document.getElementById('spotBtn').textContent, code: document.querySelector('#qr path')?.getAttribute('d').slice(0, 7), join: document.getElementById('spotJoin').checkVisibility() && document.getElementById('spotJoin').textContent, err: document.getElementById('spotErr').checkVisibility() && document.getElementById('spotErr').textContent, addr: document.getElementById('addr').textContent, word: document.getElementById('pword').textContent }));
  await p.goto('chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/ui/phone.html?raw');
  await sleep(3500);
  let v = await read();
  check('the page starts the real link and shows its code', v.word === 'Waiting for your phone' && /^\d+\.\d+\.\d+\.\d+:\d+$/.test(v.addr) && v.btn === 'No shared Wi-Fi?', JSON.stringify(v));
  await shot('1-same-wifi');
  refuse = true;
  await p.click('#spotBtn'); await sleep(500);
  v = await read();
  check('a refusal is said, and the usual code stays', /switched off/.test(v.err) && v.title === 'Connect your phone' && v.btn === 'No shared Wi-Fi?', JSON.stringify(v));
  refuse = false;
  await p.click('#spotBtn'); await sleep(500);
  v = await read();
  check('its own Wi-Fi: the code to join it first, with name and password', /^1 of 2/.test(v.title) && v.code === 'M20 20h' && /LAPTOP 4821.*7h2K9p4m/.test(v.join) && !v.err, JSON.stringify(v));
  await shot('2-join');
  phones = 1; await sleep(2600);
  v = await read();
  check('a phone joins: the link code comes by itself', /^2 of 2/.test(v.title) && v.code === 'M120 12' && v.addr === '192.168.137.1:5000', JSON.stringify(v));
  await shot('3-open');
  await p.click('#nextCode'); await sleep(200);
  check('and the Wi-Fi code can be shown again', /^1 of 2/.test((await read()).title));
  await sleep(2600);
  check('and stays until asked', /^1 of 2/.test((await read()).title));
  await p.click('#spotBtn'); await sleep(600);
  v = await read();
  check('turned off, the usual code is back', v.title === 'Connect your phone' && v.btn === 'No shared Wi-Fi?' && asked.includes('POST/off'), JSON.stringify(v));
  check('no errors on the page', !errors.length, errors.join(' | '));
  await p.goto('chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/ui/phone.html?raw&demo=stuck'); await sleep(600);
  check('no phone after a while: one button for the firewall', await p.$eval('#fixFirewall', (x) => x.checkVisibility()));
  await shot('4-stuck');
} finally {
  await b?.disconnect();
  execFileSync(exe, ['phone', 'stop'], { stdio: 'ignore' });
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  for (const d of [dir, home]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
