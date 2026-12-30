// Copy text from a picture, in a real headless browser (extension 'ocr-region' -> helper 'ocr').
// A page shows a picture of text, scrolled so the clip must account for scrolling; the text that
// comes back is compared. Usage: node tools/ocr-check.mjs
// Needs the helper with 'ocr' installed (gamblium install); with an older helper the capture is
// still checked and the recognition step is reported as skipped.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const EXT = 'pbgbdlkcienglhbfadbjolphinilbpia';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };

// The "picture" is a canvas drawn as an <img> from another origin, so a canvas read would be refused.
// A real PNG (a few lines of text drawn by Windows), for the picture-file path.
function pngOfText() {
  const out = path.join(tmpdir(), `gamblium-ocr-${process.pid}.png`);
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing; $b=New-Object System.Drawing.Bitmap 640,120; $g=[System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::White); $f=New-Object System.Drawing.Font('Segoe UI',20); $g.DrawString('Invoice 7741 paid in full',$f,[System.Drawing.Brushes]::Black,12,20); $g.DrawString('Thank you for your order',$f,[System.Drawing.Brushes]::Black,12,66); $b.Save('${out}'); $g.Dispose(); $b.Dispose()`]);
  return out;
}
const pngFile = pngOfText();
const img = (q, s) => {
  if (q.url === '/p.png') { s.writeHead(200, { 'Content-Type': 'image/png' }); return s.end(readFileSync(pngFile)); }
  s.writeHead(200, { 'Content-Type': 'image/svg+xml' });
  s.end(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="120"><rect width="640" height="120" fill="#fff"/><text x="16" y="50" font-family="Segoe UI" font-size="28">Order shipped on Friday</text><text x="16" y="96" font-family="Segoe UI" font-size="28">Tracking number 48213</text></svg>`);
};
const serve = (h) => new Promise((r) => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s)); });
const other = await serve(img);
const site = await serve((q, s) => { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end(`<body style="margin:0;height:3000px"><div style="height:900px"></div><img id=p src="http://localhost:${other.address().port}/p.svg"></body>`); });

const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-ocr-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { env: { ...process.env, GAMBLIUM_HOME: path.resolve('.') }, stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: { width: 1000, height: 700 } }).catch(() => null); if (!browser) await new Promise((r) => setTimeout(r, 250)); }
try {
  const tab = await browser.newPage();
  await tab.goto(`http://127.0.0.1:${site.address().port}/`);
  await tab.evaluate(() => new Promise((r) => (p.complete ? r() : (p.onload = r))));
  await tab.evaluate(() => scrollTo(0, 700));
  const rect = await tab.evaluate(() => { const b = p.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  const ui = await browser.newPage();
  await ui.goto(`chrome-extension://${EXT}/ui/macros.html?raw`);
  const tabId = await ui.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0]?.id ?? (await chrome.tabs.query({})).find((t) => t.url.startsWith('http://127.0.0.1'))?.id);
  await tab.bringToFront().catch(() => {}); // headless: no window comes forward
  const r = await ui.evaluate((tabId, rect) => chrome.runtime.sendMessage({ type: 'ocr-region', tabId, rect }), tabId, rect);
  check('no permission error from the capture', !/activeTab|all_urls|Could not take/.test(r.error || ''), JSON.stringify(r));
  if (r.ok) {
    check('the text comes back, in order', /Order shipped on Friday\s*\n\s*Tracking number 48213/.test(r.text), JSON.stringify(r.text));
  } else if (/unknown/i.test(r.error || '')) {
    console.log('SKIP recognition: the installed helper has no "ocr" yet (gamblium install)');
  } else {
    check('recognition', false, r.error);
  }
  // The picture's own file (any format), not what is on screen.
  const src = `http://localhost:${other.address().port}/p.png`;
  const f = await ui.evaluate((url) => chrome.runtime.sendMessage({ type: 'ocr-image', url }), src);
  check('the picture file is fetched and redrawn', f.ok || /unknown request type 'ocr'/.test(f.error || ''), JSON.stringify(f));
  if (f.ok) check('its text comes back', /Invoice 7741 paid in full\s*\n\s*Thank you for your order/.test(f.text), JSON.stringify(f.text));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  rmSync(dir, { recursive: true, force: true });
  site.close(); other.close();
  rmSync(pngFile, { force: true });
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
