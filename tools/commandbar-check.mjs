// The command bar in a real browser: every feature can be found, acts on the page underneath, and
// says why when the page cannot do it (Dec 29 2026).
//
//   node tools/commandbar-check.mjs <new folder>
//
// No window; a fresh profile and the pictures inside the folder, left there. Uses
// target/release/gamblium.exe and GAMBLIUM_HOME or this checkout.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const folder = process.argv[2];
if (!folder || existsSync(folder)) { console.log('usage: commandbar-check.mjs <new folder>'); process.exit(2); }
const out = path.resolve(folder), prof = path.join(out, 'profile');
mkdirSync(prof, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const video = readFileSync(new URL('./fixtures/pip-test.mp4', import.meta.url));
const server = http.createServer((q, r) => {
  if (q.url.startsWith('/v.mp4')) { r.setHeader('Content-Type', 'video/mp4'); return r.end(video); }
  r.setHeader('Content-Type', 'text/html');
  const has = q.url.startsWith('/video');
  r.end(`<!doctype html><meta name=viewport content="width=device-width"><title>${has ? 'Harbour at dawn' : 'Tide tables'}</title><body style="font:18px/1.6 Georgia;margin:60px auto;max-width:700px"><h1>${has ? 'Harbour at dawn' : 'Tide tables for the week'}</h1>${has ? '<video src=/v.mp4 width=640 controls muted></video>' : '<p>High water comes about fifty minutes later each day. '.repeat(12)}`);
}).listen(0);
await new Promise((r) => server.on('listening', r));
const site = `http://127.0.0.1:${server.address().port}`, debug = 9500 + Math.floor(Math.random() * 150);
execFileSync(path.resolve('target/release/gamblium.exe'), ['launch', '--user-data-dir', prof, '--debug-port', String(debug), '--', '--headless=new', 'about:blank'], { stdio: 'ignore', env: { ...process.env, GAMBLIUM_HOME: process.env.GAMBLIUM_HOME || path.resolve('.') } });
let url, n = 1, failed = 0;
for (let i = 0; i < 60 && !url; i++) { await sleep(500); ({ webSocketDebuggerUrl: url } = await fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.json()).catch(() => ({}))); }
const ws = new WebSocket(url), waiting = new Map();
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = n++; waiting.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result))); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const check = (what, ok, more) => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok ? '' : '  ' + JSON.stringify(more))); if (!ok) failed++; };
const targets = async () => (await send('Target.getTargets')).targetInfos;
const attach = async (targetId) => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
const run = async (sessionId, expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const until = async (what, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await what(); if (v || Date.now() > end) return v; await sleep(150); } };
const frame = (part) => until(async () => (await targets()).find((t) => t.type === 'iframe' && t.url.includes(part)));
const shot = async (s, name) => writeFileSync(path.join(out, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, s)).data, 'base64'));
try {
  let worker;
  for (let i = 0; i < 40 && !worker; i++) { worker = (await targets()).find((x) => x.type === 'service_worker' && x.url.endsWith('/background.js')); if (!worker) await sleep(500); }
  const origin = worker.url.replace('/background.js', '');
  await sleep(1500);
  const open = async (address) => {
    const { targetId } = await send('Target.createTarget', { url: address });
    const s = await attach(targetId);
    await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 760, deviceScaleFactor: 1, mobile: false }, s);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }, s);
    await until(() => run(s, 'document.readyState === "complete"'));
    await sleep(600);
    return { s, targetId };
  };
  // The door: the toolbar menu's first row, in the popup opened as a page behind the tab in front.
  const door = async (id) => {
    const { targetId } = await send('Target.createTarget', { url: `${origin}/popup.html?tab=${id}`, background: true });
    const s = await attach(targetId);
    await until(() => run(s, `!!document.querySelector('[data-go="commandbar"]')`));
    await sleep(500);
    return { s, targetId };
  };
  const tabId = async (part) => { const s = await attach(worker.targetId); return run(s, `chrome.tabs.query({}).then((ts) => ts.find((t) => (t.url || '').includes(${JSON.stringify(part)}))?.id)`); };
  const barOver = async (page, part) => {
    const d = await door(await tabId(part));
    const first = await run(d.s, `document.querySelector('#menuRows .mrow').textContent`);
    await run(d.s, `document.querySelector('[data-go="commandbar"]').click()`).catch(() => {});
    const f = await frame('ui/commandbar.html');
    if (!f) return { first };
    const s = await attach(f.targetId);
    await until(() => run(s, `document.querySelectorAll('#list .row').length > 0`));
    await sleep(700); // the page's own state arrives
    return { s, first, id: f.targetId };
  };
  const type = async (s, text) => {
    await run(s, `(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input')); })()`);
    return run(s, `(() => { const r = document.querySelector('#list .row'); return { title: r.querySelector('b').textContent, note: r.querySelector('small')?.textContent || '', off: r.getAttribute('aria-disabled') === 'true' }; })()`);
  };
  const enter = (s) => run(s, `document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`).catch(() => {});
  const gone = () => until(async () => !(await targets()).some((t) => t.type === 'iframe' && t.url.includes('ui/commandbar.html')));

  // 1. A page without a video.
  const plain = await open(`${site}/plain?utm_source=x&id=7`);
  let bar = await barOver(plain, '/plain');
  check('the toolbar menu\'s first row opens the bar over the page', !!bar.s && bar.first.startsWith('Search actions and tabs'), bar.first);
  await shot(plain.s, '1-empty.png');
  let row = await type(bar.s, 'save video');
  check('no video: "save video" is greyed and says why', row.off && row.note === 'No video on this page', row);
  await shot(plain.s, '2-greyed.png');
  await enter(bar.s);
  await sleep(400);
  check('Enter on a greyed row does nothing', !!(await frame('ui/commandbar.html')));
  row = await type(bar.s, 'screenshot');
  check('"screenshot" offers Screenshot', row.title === 'Screenshot' && !row.off, row);
  await shot(plain.s, '3-screenshot.png');
  row = await type(bar.s, 'stay awake');
  await enter(bar.s);
  check('"stay awake" says it is done, and the bar closes', (await until(() => run(bar.s, `document.getElementById('said').textContent`).catch(() => ''), 900)) === 'This tab stays awake.' && await gone());
  bar = await barOver(plain, '/plain');
  row = await type(bar.s, 'stay awake');
  check('then the row offers the way back', row.title === 'Let this tab rest', row);
  row = await type(bar.s, 'clean link');
  const clean = await run(bar.s, `chrome.runtime.sendMessage({ type: 'bar-do', what: 'clean-link', windowId: Number(new URLSearchParams(location.search).get('w')) })`);
  check('the clean link has lost its tracking and nothing else', clean?.text === `${site}/plain?id=7`, clean);
  await type(bar.s, 'screenshot');
  await enter(bar.s);
  check('Screenshot closes the bar and starts on the page', (await gone()) && await until(() => run(plain.s, `[...document.documentElement.children].some((e) => !['HEAD', 'BODY'].includes(e.tagName)) || !!document.body.querySelector(':scope > :not(h1):not(p)')`)));
  await sleep(300);
  await shot(plain.s, '4-shot.png');

  // 2. A page with one.
  const film = await open(`${site}/video`);
  bar = await barOver(film, '/video');
  row = await type(bar.s, 'save video');
  check('a video: "save video" can run', row.title === 'Download video…' && !row.off, row);
  await shot(film.s, '5-video.png');
  await enter(bar.s);
  check('it opens the save sheet over the page', (await gone()) && !!(await frame('ui/mediasave.html')));

  // 3. Our own page, opened without a picture.
  const pic = await open(`${origin}/ui/imagetext.html`);
  check('Text from a picture asks for a picture when it has none', await run(pic.s, `!document.getElementById('pick').hidden && document.getElementById('err').hidden`));
  await shot(pic.s, '6-picture.png');
  const pop = await door(await tabId('/video'));
  await send('Emulation.setDeviceMetricsOverride', { width: 380, height: 700, deviceScaleFactor: 1, mobile: false }, pop.s);
  await shot(pop.s, '7-menu.png');
} catch (e) { failed++; console.log('FAIL', e.message); } finally {
  await send('Browser.close').catch(() => {});
  server.close();
}
process.exit(failed ? 1 : 0);
