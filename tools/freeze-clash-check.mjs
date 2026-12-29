// Two of our own checks wanting the same tab at once must not look like another program driving the
// browser (then nothing is frozen for 10 minutes; Dec 29 2026).
//
//   node tools/freeze-clash-check.mjs <new folder>
//
// No window; a fresh profile inside the folder, left there. Uses target/release/gamblium.exe and
// GAMBLIUM_HOME or this checkout. About 1 minute.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const folder = process.argv[2];
if (!folder || existsSync(folder)) { console.log('usage: freeze-clash-check.mjs <new folder>'); process.exit(2); }
const prof = path.join(path.resolve(folder), 'profile');
mkdirSync(prof, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end(`<title>${q.url}</title><p>page`); }).listen(0);
await new Promise((r) => server.on('listening', r));
const site = `http://127.0.0.1:${server.address().port}`, debug = 9800 + Math.floor(Math.random() * 150);
execFileSync(path.resolve('target/release/gamblium.exe'), ['launch', '--user-data-dir', prof, '--debug-port', String(debug), '--', '--headless=new', 'about:blank'], { stdio: 'ignore', env: { ...process.env, GAMBLIUM_HOME: process.env.GAMBLIUM_HOME || path.resolve('.') } });
let url, n = 1, failed = 0;
for (let i = 0; i < 60 && !url; i++) { await sleep(500); ({ webSocketDebuggerUrl: url } = await fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.json()).catch(() => ({}))); }
const ws = new WebSocket(url), waiting = new Map();
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = n++; waiting.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const check = (what, ok, more) => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (ok ? '' : '  ' + JSON.stringify(more))); if (!ok) failed++; };
try {
  for (const p of ['a', 'b', 'c']) await send('Target.createTarget', { url: `${site}/${p}` });
  await sleep(4000);
  let w;
  for (let i = 0; i < 40 && !w; i++) { w = (await send('Target.getTargets')).targetInfos.find((x) => x.type === 'service_worker' && x.url.endsWith('/background.js')); if (!w) await sleep(500); }
  const { sessionId } = await send('Target.attachToTarget', { targetId: w.targetId, flatten: true });
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
  // The clash, through the same chrome.debugger the freezer uses, held long enough for a check
  // (a tab event plans one within a second, so tabs are made meanwhile).
  const clash = await run(`(async () => {
    const t = (await chrome.tabs.query({})).find((x) => x.url.endsWith('/a'));
    await chrome.storage.session.remove('automationAt');
    const target = { tabId: t.id };
    await chrome.debugger.attach(target, '1.3');
    const second = chrome.debugger.attach(target, '1.3').then(() => 'attached', (e) => String(e.message));
    for (let i = 0; i < 4; i++) { await chrome.tabs.create({ url: '${site}/x' + i, active: false }); await new Promise((r) => setTimeout(r, 1200)); }
    const { automationAt = null } = await chrome.storage.session.get('automationAt');
    await chrome.debugger.detach(target);
    const said = await second;
    if (said === 'attached') await chrome.debugger.detach(target);
    return { second: said, automationAt };
  })()`);
  check('our own two attachments are not taken for another program', clash.automationAt === null, clash);
  await sleep(40000);
  const after = await run(`(async () => ({ log: (await chrome.storage.local.get('freezeLog')).freezeLog, frozen: (await chrome.tabs.query({})).filter((t) => t.frozen).length }))()`);
  check('hidden tabs are frozen afterwards', after.log?.ran === true && after.frozen >= 4, { ran: after.log?.ran, why: after.log?.why, frozen: after.frozen });
} finally {
  await send('Browser.close').catch(() => {});
  server.close();
}
process.exit(failed ? 1 : 0);
