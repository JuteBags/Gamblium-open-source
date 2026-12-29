// An agent's network rules, kept bodies, HAR, trace, video, PDF, sign-in files and the MCP server,
// in a real browser with no window, against a small site of our own.
// Usage: node tools/agentnet-check.mjs <new folder>   (after cargo build --release -p gamblium;
// the native host com.gamblium.dev must point at target\release\gamblium.exe)
// Everything it makes goes into that folder and is left there, apart from one stopped session
// called "agentnet check" (kept for the next run, not shown to the owner).
import { execFile, execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createInterface } from 'node:readline';
if (!process.argv[2] || existsSync(process.argv[2])) { console.log('give a folder that does not exist yet'); process.exit(2); }
const out = path.resolve(process.argv[2]);
const exe = path.resolve('target/release/gamblium.exe');
const cli = path.resolve('target/release/gamblium-cli.exe');
const home = path.join(out, 'home');
mkdirSync(out, { recursive: true });
for (const d of ['extension', 'presets']) cpSync(d, path.join(home, d), { recursive: true });
const bg = path.join(home, 'extension', 'background.js');
writeFileSync(bg, readFileSync(bg, 'utf8').replaceAll('"com.gamblium.host"', '"com.gamblium.dev"'));
const env = { ...process.env, GAMBLIUM_HOME: home };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ` (${typeof x === 'string' ? x : JSON.stringify(x)?.slice(0, 700)})`}`); };

// ---- The site
const seen = [];
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  seen.push(`${q.method} ${u.pathname}`);
  const send = (type, body, more = {}) => { r.writeHead(200, { 'Content-Type': type === 'text/html' ? 'text/html; charset=utf-8' : type, 'Cache-Control': 'max-age=600', ...more }); r.end(body); };
  if (u.pathname === '/api/users') return send('application/json', JSON.stringify([{ name: 'Real user' }]), { 'Access-Control-Allow-Origin': '*' });
  if (u.pathname === '/api/other') return send('application/json', '{"from":"other"}');
  if (u.pathname === '/api/echo') return send('application/json', JSON.stringify({ test: q.headers['x-test'] || null }));
  if (u.pathname === '/bytes') return send('application/octet-stream', Buffer.from([0, 1, 2, 250, 251, 252]));
  if (u.pathname === '/login') return send('text/html', '<title>In</title><script>localStorage.setItem("token","tök-1")</script>signed in', { 'Set-Cookie': ['sid=abc123; HttpOnly; Path=/', 'seen=1; Max-Age=86400; Path=/'] });
  if (u.pathname === '/me') return send('text/html', `<title>Me</title><p id=c>${/sid=abc123/.test(q.headers.cookie || '') ? 'signed in' : 'signed out'}</p><p id=l></p><script>l.textContent=localStorage.getItem("token")</script>`, { 'Cache-Control': 'no-store' });
  if (u.pathname === '/frame') return send('text/html', '<title>f</title><p id=o></p><script>fetch("/api/users").then(r=>r.json()).then(j=>{o.textContent=j[0].name;parent.postMessage(j[0].name,"*")})</script>');
  if (u.pathname === '/outer') return send('text/html', `<title>Outer</title><p id=o>-</p><script>onmessage=(e)=>{o.textContent=e.data}</script><iframe src="http://localhost:${port}/frame"></iframe>`);
  if (u.pathname === '/pay') return send('text/html', `<title>Pay</title><x-box></x-box><iframe src="http://localhost:${port}/card"></iframe><p id=o></p><p id=s></p><script>onmessage=(e)=>{o.textContent=e.data};customElements.define("x-box",class extends HTMLElement{constructor(){super();const h=this.attachShadow({mode:"open"});h.innerHTML="<button>Accept offer</button>";h.querySelector("button").onclick=()=>{s.textContent="Offer accepted"}}})</script>`);
  if (u.pathname === '/card') return send('text/html', '<title>Card</title><label>Voucher <input id=v></label><button onclick="parent.postMessage(`Paid with ${v.value}`,`*`)">Pay now</button>');
  if (u.pathname === '/moving') return send('text/html', '<title>Moving</title><style>body{margin:0;background:#fff}#b{position:absolute;top:100px;width:80px;height:80px;background:#c33}</style><div id=b></div><script>let n=0;(function f(){n++;b.style.left=(n*4%600)+"px";requestAnimationFrame(f)})()</script>');
  if (u.pathname === '/') return send('text/html', '<title>Home</title><h1>Users</h1><p id=out>-</p><button onclick="load()">Load</button><button onclick="console.log(\'hello from page\');throw new Error(\'broken on purpose\')">Break</button><script>async function load(){try{const r=await fetch("/api/users");out.textContent=r.status+" "+JSON.stringify(await r.json())}catch(e){out.textContent="failed "+e.message}}</script>');
  r.writeHead(404, { 'Content-Type': 'text/html' }); r.end('nothing here');
}).listen(0);
await new Promise((r) => server.on('listening', r));
const port = server.address().port;
const site = `http://127.0.0.1:${port}`;

const start = async (name) => {
  const dir = path.join(out, name);
  execFileSync(exe, ['launch', '--agent', '--hidden', '--user-data-dir', dir, '--', 'about:blank'], { stdio: 'ignore', env });
  const ctl = (...args) => new Promise((res) => execFile(exe, ['ctl', ...args, '--profile', `${path.basename(out)}\\${name}`], { encoding: 'utf8', env, maxBuffer: 1e8 }, (e, so) => { try { res(JSON.parse(so)); } catch { res({ ok: false, error: `not JSON: ${so} ${e?.message}` }); } }));
  let info;
  for (let i = 0; i < 60; i++) { await sleep(500); info = await ctl('info'); if (info.ok) break; }
  check(`${name}: the browser answers`, info.ok && info.agentProfile, info);
  return { dir, ctl };
};
const stop = (b) => execFileSync(exe, ['close', '--user-data-dir', b.dir], { stdio: 'ignore' });
const at = (f) => path.join(out, f);

const a = await start('one');
let b = null;
try {
  const ctl = a.ctl;
  // ---- Rules
  let r = await ctl('open', `url=${site}/`, 'wait=true');
  const T = `tab=${r.tab?.id}`;
  const load = async (t = T) => { await ctl('eval', t, 'code=out.textContent="-"'); await ctl('click', t, 'text=Load'); await sleep(400); return (await ctl('text', t, 'selector=#out')).text; };
  check('no rule: the real answer', /Real user/.test(await load()));
  r = await ctl('route', 'url=/api/users', 'body=[{"name":"Test user é"}]');
  check('a rule is made', r.ok && !r.notCovered && r.route.does === 'answer 200', r);
  let v = await load();
  check('an answer of our own, though the real one is in the cache', /^200 .*Test user é/.test(v), v);
  await ctl('route', 'url=/api/users', 'status=503', 'body={"error":"busy"}', 'times=1');
  v = await load();
  check('the newer rule wins', /^503/.test(v), v);
  v = await load();
  check('used once, the one before it is back', /Test user/.test(v), v);
  await ctl('route', 'url=/api/users', 'block=true');
  v = await load();
  check('blocked: the page sees a failed request', /^failed/.test(v), v);
  r = await ctl('route-list');
  check('the rules are listed with how often each was used', r.routes?.map((x) => x.hits).join() === '2,1,1', r);
  r = await ctl('route-remove', 'id=r3');
  check('one rule is taken away', r.ok && r.rules === 2 && /Test user/.test(await load()), r);
  await ctl('route-remove');
  v = await load();
  check('all taken away: the real answer again', /Real user/.test(v), v);
  const before = seen.length;
  await ctl('route', 'url=/missing', 'status=200', 'body=<!doctype html><title>Made up</title>');
  r = await ctl('open', `url=${site}/missing`, 'wait=true');
  check('a new tab: the rule holds from its first request', r.tab?.title === 'Made up' && !seen.slice(before).includes('GET /missing'), r);
  await ctl('route-remove');
  await ctl('route', 'url=/api/users', `to=${site}/api/other`);
  v = await load();
  check('sent to another address', /from.*other/.test(v), v);
  await ctl('route-remove');
  await ctl('route', 'url=/api/echo', 'headers=X-Test: yes | X-Two: 2', 'delay=600');
  r = await ctl('eval', T, 'code=(async()=>{const t=performance.now();const j=await(await fetch("/api/echo")).json();return {...j,ms:performance.now()-t}})()');
  check('a header added and the request slowed', r.value?.test === 'yes' && r.value.ms > 550, r);
  await ctl('route-remove');
  writeFileSync(at('users.json'), '[{"name":"From a file"}]');
  await ctl('route', 'url=/api/users', `file=${at('users.json')}`);
  r = await ctl('open', `url=${site}/outer`, 'wait=true');
  await sleep(700);
  v = (await ctl('text', `tab=${r.tab.id}`, 'selector=#o')).text;
  check('a frame from another site is covered, with a file as the answer', v === 'From a file', v);
  await ctl('route-remove');
  // ---- Frames and web components
  r = await ctl('open', `url=${site}/pay`, 'wait=true');
  const P = `tab=${r.tab.id}`;
  r = await ctl('tree', P, 'filter=interactive');
  const refTo = (name) => new RegExp(`"${name}" \\[(\\w+)\\]`).exec(r.tree || '')?.[1];
  const [voucher, pay, offer] = [refTo("Voucher"), refTo("Pay now"), refTo("Accept offer")];
  check('tree: refs inside a frame of another site and inside a web component', /^f\d+_ref_/.test(voucher || '') && !!pay && /^ref_/.test(offer || ''), r);
  await ctl('fill', P, `ref=${voucher}`, 'value=SAVE10');
  await ctl('click', P, `ref=${pay}`);
  r = await ctl('click', P, `ref=${offer}`);
  await sleep(200);
  v = (await ctl('text', P)).text;
  check('they are filled and clicked by ref', r.ok && /Paid with SAVE10/.test(v) && /Offer accepted/.test(v), v);
  check('text has a web component\'s words and no script', /Accept offer/.test(v) && !/attachShadow/.test(v), v);
  r = await ctl('click', P, `ref=${voucher}`, 'real=true');
  check('real input inside a frame is refused, not misplaced', r.ok === false && /inside a frame/.test(r.error), r);
  r = await ctl('text', P, 'frame=/card');
  check('frame= takes a part of its address', r.ok && /Voucher/.test(r.text), r);
  r = await ctl('text', P, 'frame=/nope');
  check('an unknown frame: the ones there are named', r.ok === false && /localhost/.test(r.error), r);
  r = await ctl('route', 'url=/x', 'block=true', 'status=200');
  check('two actions in one rule are refused', r.ok === false && /pick one/.test(r.error), r);

  // ---- Clicks and pictures while a rule holds the tab
  await ctl('route', 'url=/nothing-asks-for-this', 'block=true');
  r = await ctl('click', T, 'text=Load', 'real=true');
  const shot = await ctl('screenshot', T, `out=${at('held.png')}`);
  check('real input and pictures work on a tab that is held', r.ok && r.real && shot.ok && shot.bytes > 1000, { r, shot });
  await ctl('route-remove');
  const tabs = async () => (await ctl('tabs')).tabs.find((t) => t.id === r.tab || `tab=${t.id}` === T);
  await sleep(4500);
  check('with nothing on, the tab rests again', (await tabs())?.state === 'frozen', await tabs());

  // ---- Bodies, HAR
  r = await ctl('capture-start', 'bodies=true');
  check('capture with bodies starts', r.ok && r.bodies, r);
  await load();
  await ctl('eval', T, 'code=fetch("/bytes").then(r=>r.arrayBuffer()).then(b=>b.byteLength)');
  await ctl('eval', T, 'code=fetch("/api/users",{method:"POST",headers:{Authorization:"Bearer s3cret"}}).then(r=>r.status)');
  await sleep(500);
  const list = (await ctl('capture-list')).requests;
  const one = (m, p) => list.find((x) => x.method === m && x.url.endsWith(p));
  r = await ctl('capture-get', `id=${one('GET', '/api/users')?.id}`);
  check('capture-get has the body', r.body === '[{"name":"Real user"}]' && r.bodyBytes === 22, r);
  r = await ctl('capture-get', `id=${one('GET', '/bytes')?.id}`);
  check('a body that is not text says so', !r.body && /not text/.test(r.bodyNote), r);
  r = await ctl('capture-get', `id=${one('GET', '/bytes')?.id}`, `out=${at('bytes.bin')}`);
  check('and is saved byte for byte', r.ok && readFileSync(at('bytes.bin')).equals(Buffer.from([0, 1, 2, 250, 251, 252])), r);
  r = await ctl('capture-save', `out=${at('run.har')}`);
  const harText = readFileSync(at('run.har'), 'utf8');
  const har = JSON.parse(harText);
  check('HAR: requests with bodies, no sign-in header', r.ok && r.bodies >= 3 && har.log.version === '1.2' && har.log.entries.some((e) => /Real user/.test(e.response.content.text || '')) && !harText.includes('s3cret'), r);
  await ctl('capture-stop');
  r = await ctl('capture-get', `id=${one('GET', '/api/users')?.id}`);
  check('bodies stay after capture-stop', /Real user/.test(r.body || ''), r);
  await ctl('capture-clear');

  // ---- PDF
  r = await ctl('pdf', T, `out=${at('page.pdf')}`, 'format=Letter', 'landscape=true');
  const pdf = r.ok ? readFileSync(at('page.pdf'), 'latin1') : '';
  check('a PDF of the page, in the size asked for', pdf.startsWith('%PDF-') && /MediaBox\s*\[\s*0 0 792 612/.test(pdf), { r, box: /MediaBox[^\]]*\]/.exec(pdf)?.[0] });

  // ---- Trace
  await ctl('trace-start');
  await ctl('navigate', T, `url=${site}/`, 'wait=true');
  await load();
  await ctl('click', T, 'text=Break');
  await ctl('fill', T, 'selector=#not-there', 'value=hunter2');
  r = await ctl('trace-stop', `out=${at('trace.html')}`);
  const page = r.ok ? readFileSync(at('trace.html'), 'utf8') : '';
  const data = page ? JSON.parse(/id="data">([\s\S]*?)<\/script>/.exec(page)[1]) : { steps: [], console: [], requests: [] };
  check('trace: every step, the failed one marked', r.ok && r.failed === 1 && data.steps[0].label.startsWith('navigate') && data.steps.at(-1).ok === false, r);
  check('trace: pictures, requests, console and the uncaught error', data.steps.filter((s) => s.shot).length >= 4 && data.requests.some((q) => q.url.endsWith('/api/users') && q.status === 200) && data.console.some((c) => c.text === 'hello from page') && data.console.some((c) => c.kind === 'error' && /broken on purpose/.test(c.text)), { console: data.console, requests: data.requests });
  check('trace: what was typed is not in it', !page.includes('hunter2'));

  // ---- Video
  r = await ctl('open', `url=${site}/moving`, 'wait=true');
  const M = `tab=${r.tab.id}`;
  r = await ctl('video-start', M);
  check('video starts', r.ok && r.size === '1280x720', r);
  await sleep(3000);
  await ctl('screenshot', M);
  await sleep(1500);
  r = await ctl('video-stop', `out=${at('film.webm')}`, '--timeout', '60');
  check('video: a page with no window is filmed as it moves', r.ok && r.frames > 20 && r.ms > 4000, r);
  if (r.ok) {
    const probe = JSON.parse(execFileSync(path.join(process.env.LOCALAPPDATA, 'Gamblium/app/media/ffprobe.exe'), ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', at('film.webm')]).toString());
    check('video: a player reads it', probe.streams[0].codec_name === 'vp8' && probe.streams[0].width === 1280 && Math.abs(Number(probe.format.duration) * 1000 - r.ms) < 500, probe);
  }

  // ---- Sign-in files
  await ctl('open', `url=${site}/login`, 'wait=true');
  r = await ctl('state-save', `out=${at('state.json')}`);
  const state = r.ok ? JSON.parse(readFileSync(at('state.json'), 'utf8')) : {};
  check('state-save: cookies and localStorage, and none of it in the answer', r.cookies === 2 && state.cookies?.some((c) => c.name === 'sid' && c.httpOnly && c.expires === -1) && state.origins?.[0]?.localStorage?.[0]?.value === 'tök-1' && !JSON.stringify(r).includes('abc123'), { r, state });
  check('state-save leaves no tab behind', !(await ctl('tabs')).tabs.some((t) => t.url === 'about:blank' && t.id > r.tab), await ctl('tabs'));
  b = await start('two');
  const other = await b.ctl('open', `url=${site}/me`, 'wait=true');
  const who = async () => [(await b.ctl('text', `tab=${other.tab.id}`, 'selector=#c')).text, (await b.ctl('text', `tab=${other.tab.id}`, 'selector=#l')).text].join(' / ');
  check('another browser is signed out', /^signed out/.test(await who()), await who());
  const asked = seen.length;
  r = await b.ctl('state-load', `file=${at('state.json')}`);
  check('state-load takes them in, asking the site nothing', r.ok && r.cookies === 2 && r.origins === 1 && seen.length === asked, { r, seen: seen.slice(asked) });
  await b.ctl('reload', `tab=${other.tab.id}`, 'wait=true');
  check('and it is signed in', (await who()) === 'signed in / tök-1', await who());
  r = await b.ctl('state-load', `file=${at('users.json')}`);
  check('a file that is not a sign-in file is refused', r.ok === false && /not a sign-in file/.test(r.error), r);

  // ---- MCP
  const name = 'agentnet check';
  const listed = JSON.parse(execFileSync(cli, ['list'], { encoding: 'utf8', env }));
  if (!JSON.stringify(listed).includes(name)) execFileSync(cli, ['create', name, '--test'], { stdio: 'ignore', env });
  const mcp = spawn(cli, ['mcp', name], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let junk = 0;
  createInterface({ input: mcp.stdout }).on('line', (l) => { try { const m = JSON.parse(l); waiting.get(m.id)?.(m); } catch { junk++; } });
  let n = 0;
  const ask = (method, params) => new Promise((res) => { const id = ++n; waiting.set(id, res); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const tool = async (t, args) => (await ask('tools/call', { name: t, arguments: args })).result;
  r = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } });
  check('MCP: hello', r.result?.serverInfo?.name === 'gamblium', r);
  r = await tool('browser_open', { url: site + '/' });
  const ref = /button "Load".*?(ref_\d+)|(ref_\d+)[^\n]*Load/.exec(r.content[0].text);
  check('MCP: open lists what can be clicked, with refs', !!ref, r);
  r = await tool('browser_act', { action: 'click', ref: ref?.[1] || ref?.[2] });
  await sleep(400);
  const read = await tool('browser_read', { what: 'text' });
  check('MCP: click by ref, then read', !r.isError && /200 .*Real user/.test(read.content[0].text), { r, read });
  r = await tool('browser_screenshot', {});
  check('MCP: a picture comes as a picture', r.content[0]?.type === 'image' && r.content[0].data.length > 1000, r);
  r = await tool('browser_command', { command: 'route', args: { url: '/api/users', body: '[]', headers: { 'X-A': '1' } } });
  check('MCP: any command', !r.isError && /answer 200/.test(r.content[0].text), r);
  await tool('browser_command', { command: 'route-remove' });
  r = await tool('browser_help', { command: 'route' });
  check('MCP: help for one command', /block=true/.test(r.content[0].text), r);
  r = await tool('browser_act', { action: 'click', ref: 'ref_99999' });
  check('MCP: an error is an error', r.isError === true, r);
  mcp.stdin.end();
  const code = await new Promise((res) => { mcp.on('exit', res); setTimeout(() => res('still running'), 5000); });
  check('MCP: it ends with its input, and wrote nothing but answers', code === 0 && junk === 0, { code, junk });
  execFileSync(cli, ['close', name], { stdio: 'ignore', env });
} finally {
  stop(a);
  if (b) stop(b);
  server.closeAllConnections();
  server.close();
}
if (existsSync(at('film.webm'))) console.log(`film ${statSync(at('film.webm')).size} bytes, trace ${statSync(at('trace.html')).size} bytes in ${out}`);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
