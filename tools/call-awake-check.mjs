// A tab in a call stays awake behind other tabs (owner, Nov 24 2026: Google Meet, silent, sharing
// the screen from a tab in the background, dropped the call after 10-15 minutes). Headless,
// throwaway profile, this checkout's extension: a page with a live call connection (two
// RTCPeerConnections joined to each other) and a plain page go behind a third tab; after 80 s the
// plain page must be frozen and the call page not.
// Usage: node tools/call-awake-check.mjs [gamblium.exe]
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9389, SITE = 8789;
const ID = 'pbgbdlkcienglhbfadbjolphinilbpia';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(url) {
  const ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d.result ?? d.error); waiting.delete(d.id); } };
  return { send: (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); }), close: () => ws.close() };
}
const ev = async (c, expression) => (await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
const open = (path) => fetch(`http://127.0.0.1:${PORT}/json/new?${path.startsWith('chrome') ? path : `http://127.0.0.1:${SITE}${path}`}`, { method: 'PUT' }).then((r) => r.json());

const CALL = `<!doctype html><title>Call</title><p>In a call</p><script>
(async () => {
  const a = new RTCPeerConnection(), b = new RTCPeerConnection();
  a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate);
  b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate);
  const ch = a.createDataChannel('x');
  await a.setLocalDescription(await a.createOffer()); await b.setRemoteDescription(a.localDescription);
  await b.setLocalDescription(await b.createAnswer()); await a.setRemoteDescription(b.localDescription);
  window.callState = () => a.connectionState;
})();
</script>`;
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(q.url === '/call' ? CALL : `<!doctype html><title>Page ${q.url}</title><p>${q.url}</p>`); }).listen(SITE, '127.0.0.1');
const exe = process.argv[2] || join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const profile = mkdtempSync(join(tmpdir(), 'gamblium-call-'));
const env = { ...process.env, GAMBLIUM_HOME: repo };
const problems = [];
try {
  spawnSync(exe, ['launch', '--user-data-dir', profile, '--debug-port', String(PORT), '--', '--headless=new', '--window-size=1000,800'], { env });
  for (let i = 0; i < 80; i++) { await sleep(500); if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then((x) => x.ok, () => false)) break; }
  // Past the first 30 s of a browser run, when hidden tabs are put to sleep as they come back.
  await sleep(35000);
  const call = await open('/call');
  await sleep(3000);
  const cc = await connect(call.webSocketDebuggerUrl);
  console.log('call connection:', await ev(cc, 'window.callState && callState()'));
  cc.close();
  await open('/plain');
  await sleep(1000);
  await open('/front');
  console.log('waiting 80 s with both behind the front tab...');
  await sleep(80000);
  const ext = await open(`chrome-extension://${ID}/ui/settings.html`);
  const ce = await connect(ext.webSocketDebuggerUrl);
  await sleep(1500);
  const seen = await ev(ce, `(async () => { const { frozenTabs = {}, callTabs = {} } = await chrome.storage.session.get({ frozenTabs: {}, callTabs: {} });
    return (await chrome.tabs.query({})).filter((t) => /127\\.0\\.0\\.1/.test(t.url)).map((t) => ({ path: new URL(t.url).pathname, active: t.active, frozen: !!frozenTabs[t.id] || !!t.frozen, asleep: t.discarded, call: !!callTabs[t.id] })); })()`);
  ce.close();
  for (const t of seen || []) console.log(JSON.stringify(t));
  const by = (p) => (seen || []).find((t) => t.path === p) || {};
  if (!by('/call').call) problems.push('the call page was not noticed as in a call');
  if (by('/call').frozen || by('/call').asleep) problems.push('the call page was frozen or put to sleep');
  if (!by('/plain').frozen) problems.push('the plain page was not frozen (the check proves nothing)');
} finally {
  spawnSync(exe, ['close', '--user-data-dir', profile], { env });
  server.close();
  await sleep(1500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* still closing */ }
}
console.log(problems.length ? 'FAIL\n- ' + problems.join('\n- ') : 'PASS');
process.exit(problems.length ? 1 : 0);
