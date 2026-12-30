// Per-tab volume in a real (headless) browser (extension/volume.js): our share of the page's own
// volume, the page's own slider still working, the boost through Web Audio, and media from
// another site left un-routed. Usage: node tools/volume-check.mjs
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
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

// A 2 s 440 Hz WAV.
function wav() {
  const rate = 8000, n = rate * 2, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return b;
}
const tone = wav();
const serve = (handler) => new Promise((r) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => r(s)); });
const other = await serve((q, s) => { s.writeHead(200, { 'Content-Type': 'audio/wav' }); s.end(tone); });
const site = await serve((q, s) => {
  if (q.url === '/tone.wav') { s.writeHead(200, { 'Content-Type': 'audio/wav' }); return s.end(tone); }
  s.writeHead(200, { 'Content-Type': 'text/html' });
  s.end(`<audio id=a src="/tone.wav" loop></audio><audio id=b src="http://localhost:${other.address().port}/x.wav" loop></audio>`);
});
const page = `http://127.0.0.1:${site.address().port}/`;

const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-volume-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { env: { ...process.env, GAMBLIUM_HOME: path.resolve('.') }, stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!browser) await new Promise((r) => setTimeout(r, 250)); }
try {
  const tab = await browser.newPage();
  await tab.goto(page);
  await tab.evaluate(() => Promise.all([a.play(), b.play()]));
  const ui = await browser.newPage();
  await ui.goto(`chrome-extension://${EXT}/ui/macros.html?raw`);
  const tabId = await ui.evaluate(async (u) => (await chrome.tabs.query({ url: u + '*' }))[0].id, page);
  const set = (level) => ui.evaluate((tabId, level) => chrome.runtime.sendMessage({ type: 'volume-set', tabId, level }), tabId, level);
  const real = () => tab.evaluate(() => {
    const g = window.__gambliumVolume, d = g.desc;
    return { aPage: a.volume, aReal: d.get.call(a), bReal: d.get.call(b), aRouted: g.routed.has(a), bRouted: g.routed.has(b), gain: g.routed.get(a)?.gain.gain.value, ctx: g.ctx?.state, playing: !a.paused && !b.paused };
  });

  let r = await set(0.5);
  let v = await real();
  check('50%: the page still reads its own volume', v.aPage === 1, JSON.stringify(v));
  check('50%: the element really plays at half', Math.abs(v.aReal - 0.5) < 1e-6 && Math.abs(v.bReal - 0.5) < 1e-6);
  check('answer says there is sound', r.audible === true, JSON.stringify(r));
  await tab.evaluate(() => { a.volume = 0.8; });
  v = await real();
  check("the page's own slider still works on top", Math.abs(v.aReal - 0.4) < 1e-6 && Math.abs(v.aPage - 0.8) < 1e-6, JSON.stringify(v));
  r = await set(2);
  v = await real();
  check('200%: same-site audio goes through Web Audio at gain 2', v.aRouted && v.gain === 2 && v.ctx === 'running', JSON.stringify(v));
  check('200%: the page volume is restored under the boost', Math.abs(v.aReal - 0.8) < 1e-6);
  check('200%: audio from another site is not routed (it would go silent)', !v.bRouted && Math.abs(v.bReal - 1) < 1e-6);
  check('answer says one element could not be boosted', r.capped === true && r.boosted === true, JSON.stringify(r));
  await set(1);
  v = await real();
  check('back to 100%: gain 1, still playing', v.gain === 1 && v.playing, JSON.stringify(v));
  await tab.reload();
  await tab.evaluate(() => Promise.all([a.play(), b.play()]));
  await set(1.5);
  await tab.reload();
  await new Promise((res) => setTimeout(res, 1000));
  await tab.evaluate(() => a.play());
  await new Promise((res) => setTimeout(res, 300));
  v = await tab.evaluate(() => ({ gain: window.__gambliumVolume?.routed.get(a)?.gain.gain.value }));
  check('the level comes back after a reload', v.gain === 1.5, JSON.stringify(v));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  rmSync(dir, { recursive: true, force: true });
  site.close(); other.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
