// Stream capture for the media saver (extension/streams.js), in a real headless browser.
// A local page loads an HLS stream from its own script, so yt-dlp finds nothing at the page's
// address; the saver must then use the playlist the page played. A second page plays a stream
// marked as encrypted (FairPlay SAMPLE-AES): the saver must say it is protected, not save it.
// Needs an ffmpeg with encoders on PATH to make the test stream.
// Usage: GAMBLIUM_HOME=<checkout> node tools/stream-check.mjs [--picture <png>]
import { createRequire } from 'node:module';
import { execFile, execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const EXT = 'pbgbdlkcienglhbfadbjolphinilbpia';
const picture = process.argv.includes('--picture') ? process.argv[process.argv.indexOf('--picture') + 1] : null;
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The test stream: 6 s of a test picture with a tone, as HLS; a copy marked encrypted.
const media = fs.mkdtempSync(path.join(tmpdir(), 'gamblium-streams-'));
fs.mkdirSync(path.join(media, 'clear'));
fs.mkdirSync(path.join(media, 'locked'));
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '6',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod', '-master_pl_name', 'master.m3u8', 'stream.m3u8'], { cwd: path.join(media, 'clear') });
const KEY = '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key1",KEYFORMAT="com.apple.streamingkeydelivery",KEYFORMATVERSIONS="1"';
for (const f of fs.readdirSync(path.join(media, 'clear'))) {
  let t = fs.readFileSync(path.join(media, 'clear', f));
  if (f === 'stream.m3u8') t = String(t).replace('#EXT-X-TARGETDURATION', `${KEY}\n#EXT-X-TARGETDURATION`);
  if (f === 'master.m3u8') t = String(t).replace('#EXT-X-STREAM-INF', `${KEY.replace('EXT-X-KEY', 'EXT-X-SESSION-KEY')}\n#EXT-X-STREAM-INF`);
  fs.writeFileSync(path.join(media, 'locked', f), t);
}

const asked = [];
// The page builds the playlist's address in its script, so it is nowhere in the page's HTML.
const page = (kind) => `<!doctype html><title>Stream check ${kind} film</title><video width=320 height=180 controls></video>
<script>fetch('/hls/${kind}/mas' + 'ter.m3' + 'u8').then((r) => r.text()).then((t) => { document.title = document.title; });</script>`;
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    const u = new URL(q.url, 'http://x');
    const m = /^\/hls\/(clear|locked)\/([\w.]+)$/.exec(u.pathname);
    if (m) {
      asked.push(u.pathname);
      const f = path.join(media, m[1], m[2]);
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': m[2].endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t', 'Access-Control-Allow-Origin': '*' });
      return res.end(fs.readFileSync(f));
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page(u.pathname.includes('locked') ? 'locked' : 'clear'));
  }).listen(0, '127.0.0.1', () => r(s));
});
const base = `http://127.0.0.1:${site.address().port}`;
const dir = fs.mkdtempSync(path.join(tmpdir(), 'gamblium-stream-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!browser) await sleep(250); }

// The sheet for a page, with the ticket our menu would get; its frame then talks to the extension.
async function sheetFor(tab, url) {
  const cdp = await tab.createCDPSession();
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', (e) => worlds.push(e.context));
  await cdp.send('Runtime.enable');
  await sleep(500);
  const ours = worlds.find((c) => c.auxData?.type === 'isolated' && c.origin?.includes(EXT) || c.name?.toLowerCase().includes('gamblium'));
  const r = await cdp.send('Runtime.evaluate', { contextId: ours?.id, awaitPromise: true, returnByValue: true, expression: 'chrome.runtime.sendMessage({ type: "media-ticket", url: location.href })' });
  const ticket = r.result?.value?.ticket;
  await tab.evaluate((src) => { const f = document.createElement('iframe'); f.src = src; f.style.cssText = 'width:420px;height:420px;border:0'; document.body.append(f); },
    `chrome-extension://${EXT}/ui/mediasave.html?url=${encodeURIComponent(url)}&t=${ticket}`);
  let frame;
  for (let i = 0; i < 40 && !frame; i++) { await sleep(250); frame = tab.frames().find((f) => f.url().startsWith(`chrome-extension://${EXT}/ui/mediasave.html`)); }
  return { frame, ticket };
}
const sheetText = async (frame) => {
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    const t = await frame.evaluate(() => document.body.innerText).catch(() => '');
    if (t && !/Reading|Looking|Finding/i.test(t)) return t.replace(/\s+/g, ' ');
  }
  return '';
};

let saved = null;
try {
  // 1. A clear stream the page loads itself.
  const tab = await browser.newPage();
  const url = `${base}/watch/clear`;
  await tab.goto(url);
  for (let i = 0; i < 20 && !asked.includes('/hls/clear/master.m3u8'); i++) await sleep(250);
  check('the page fetched its playlist from its script', asked.includes('/hls/clear/master.m3u8'));
  const yt = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'media', 'yt-dlp.exe');
  // Asynchronously: a blocking call would stop this script's own server from answering.
  const direct = await new Promise((r) => execFile(yt, ['--simulate', '--no-warnings', url], (e, out, err) => r(String(err || ''))));
  check('yt-dlp alone finds nothing at the page\'s address', /Unsupported URL|No video formats|no video/i.test(direct), direct.split('\n').find((l) => /ERROR/.test(l))?.slice(0, 90));
  const { frame, ticket } = await sheetFor(tab, url);
  if (!frame) throw new Error('the sheet did not open (ticket ' + ticket + ')');
  const info = await frame.evaluate((u, t) => chrome.runtime.sendMessage({ type: 'media-info', url: u, ticket: t }), url, ticket);
  if (process.env.DEBUG) console.log('streams:', JSON.stringify(await frame.evaluate(() => chrome.storage.session.get('pageStreams'))), 'tab', await tab.evaluate(() => 0));
  check('the saver uses the stream the page played', info && info.ok !== false && info.fromStream === true && (info.qualities || []).some((q) => q.height === 180), JSON.stringify(info).slice(0, 160));
  const text = await sheetText(frame);
  check('the sheet offers it', /180p/.test(text), text.slice(0, 120));
  if (picture) await tab.screenshot({ path: picture, clip: { x: 0, y: 0, width: 760, height: 440 } });
  const got = await frame.evaluate((u, t) => chrome.runtime.sendMessage({ type: 'media-get', url: u, ticket: t, quality: 'best' }), url, ticket);
  check('a save starts', got && got.download, JSON.stringify(got));
  const state = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'downloads', `${got?.download}.json`);
  for (let i = 0; i < 120 && !saved; i++) {
    await sleep(500);
    try { const s = JSON.parse(fs.readFileSync(state, 'utf8')); if (s.state === 'done' || s.state === 'error') saved = s; } catch {}
  }
  check('the stream is saved whole', saved?.state === 'done' && saved.path && fs.existsSync(saved.path) && fs.statSync(saved.path).size > 50_000, saved ? `${saved.state} ${saved.path ? path.basename(saved.path) : saved.error}` : 'no answer');
  const probe = saved?.path ? execFileSync(path.join(path.dirname(yt), 'ffprobe.exe'), ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'csv=p=0', saved.path], { encoding: 'utf8' }) : '';
  check('with picture and sound, about 6 s', /video/.test(probe) && /audio/.test(probe) && Math.abs(parseFloat(probe.split('\n').find((l) => /^\d/.test(l))) - 6) < 0.7, probe.replace(/\s+/g, ' '));

  // 2. An encrypted stream: said to be protected, never saved.
  const tab2 = await browser.newPage();
  const url2 = `${base}/watch/locked`;
  await tab2.goto(url2);
  for (let i = 0; i < 20 && !asked.includes('/hls/locked/master.m3u8'); i++) await sleep(250);
  const s2 = await sheetFor(tab2, url2);
  const info2 = await s2.frame.evaluate((u, t) => chrome.runtime.sendMessage({ type: 'media-info', url: u, ticket: t }), url2, s2.ticket);
  check('an encrypted stream is said to be protected', info2 && info2.ok === false && /protected \(DRM\)/.test(info2.error || ''), JSON.stringify(info2).slice(0, 160));
  check('and no piece of it was fetched', !asked.some((a) => a.startsWith('/hls/locked/') && a.endsWith('.ts')));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(media, { recursive: true, force: true });
  if (saved?.path) fs.rmSync(saved.path, { force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
