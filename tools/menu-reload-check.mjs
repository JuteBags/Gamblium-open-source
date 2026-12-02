// Gamblium's right-click menu survives an install (owner, Nov 24 2026: after a reinstall the
// browser's own menu showed instead of ours). As an install does it: the browser runs, is
// closed, the extension's files change (so the launcher's code-stamp start brings the new code
// in), and it is started again. Before and after, a right-click on a page must open
// <gamblium-menu>, once. Throwaway profile, and a copy of this checkout's extension and presets.
// Usage: node tools/menu-reload-check.mjs [gamblium.exe]
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, cpSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9387, SITE = 8787;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(url) {
  const ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d.result ?? d.error); waiting.delete(d.id); } };
  return { send: (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); }), close: () => ws.close() };
}
const ev = async (c, expression) => (await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;

async function menuOpens(path) {
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?http://127.0.0.1:${SITE}${path}`, { method: 'PUT' }).then((r) => r.json());
  const c = await connect(t.webSocketDebuggerUrl);

  await sleep(2500);
  let open = false;
  for (let n = 0; n < 4 && !open; n++) {

    await sleep(300);
    for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: 200, y: 150, button: 'right', clickCount: 1 });
    await sleep(1000);
    open = await ev(c, `!!document.querySelector('gamblium-menu')`);
  }
  const copies = await ev(c, `document.querySelectorAll('gamblium-menu').length`);
  c.close();
  return { open, copies };
}

const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<!doctype html><title>Page ${q.url}</title><body style="margin:0;height:100vh;font:16px system-ui"><p style="padding:40px">A page to right-click.</p>`); }).listen(SITE, '127.0.0.1');
const exe = process.argv[2] || join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const profile = mkdtempSync(join(tmpdir(), 'gamblium-menu-'));
const home = mkdtempSync(join(tmpdir(), 'gamblium-menu-home-'));
cpSync(join(repo, 'extension'), join(home, 'extension'), { recursive: true });
cpSync(join(repo, 'presets'), join(home, 'presets'), { recursive: true });
const env = { ...process.env, GAMBLIUM_HOME: home };
const start = async () => {
  const r = spawnSync(exe, ['launch', '--user-data-dir', profile, '--debug-port', String(PORT), '--', '--headless=new', '--window-size=1000,800'], { env, encoding: 'utf8' });
  const said = `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/).filter((l) => /extension code/.test(l));
  if (said.length) console.log('  launcher:', said.join(' | '));
  for (let i = 0; i < 80; i++) { await sleep(500); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then((x) => x.ok, () => false)) break; }
  await sleep(4000);
};
const problems = [];
try {
  await start();
  const before = await menuOpens('/one');
  console.log('first start:', before);
  if (!before.open) problems.push('the menu did not open at the first start');
  spawnSync(exe, ['close', '--user-data-dir', profile], { env });
  await sleep(2000);
  // An install: new extension code on disk.
  appendFileSync(join(home, 'extension', 'background.js'), `\n// installed again ${Date.now()}\n`);
  // MENU_NUDGE=1: the profile's "code ran" note removed, as on a profile from before 1.0.7, so the
  // launcher's hidden start reloads the extension from the extensions page.
  if (process.env.MENU_NUDGE) for (const f of [join(profile, 'gamblium-code-stamp'), join(profile, 'Default', 'gamblium-code-stamp')]) rmSync(f, { force: true });
  await start();
  const after = await menuOpens('/two');
  const ext = await fetch(`http://127.0.0.1:${PORT}/json/new?chrome://extensions/`, { method: 'PUT' }).then((x) => x.json());
  const ce = await connect(ext.webSocketDebuggerUrl);
  await sleep(1500);
  const state = await ev(ce, `new Promise((d) => chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true }, (l) => d(l.filter((x) => x.id === 'pbgbdlkcienglhbfadbjolphinilbpia').map((x) => x.state).join() || 'missing')))`);
  ce.close();
  console.log('  extension after the "install":', state);
  if (state !== 'ENABLED') problems.push(`the extension is ${state} after the "install"`);
  console.log('after the "install":', after);
  if (!after.open) problems.push('the menu did not open after the extension code changed');
  if (after.copies > 1 || before.copies > 1) problems.push('more than one menu opened');
} finally {
  spawnSync(exe, ['close', '--user-data-dir', profile], { env });
  server.close();
  await sleep(1500);
  for (const d of [profile, home]) try { rmSync(d, { recursive: true, force: true }); } catch { /* still closing */ }
}
console.log(problems.length ? 'FAIL\n- ' + problems.join('\n- ') : 'PASS');
process.exit(problems.length ? 1 : 0);
