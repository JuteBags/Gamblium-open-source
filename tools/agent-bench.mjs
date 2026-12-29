// The same browser jobs done with gamblium-cli, Playwright CLI and agent-browser, each the way its
// own guide says: did it work, how many commands, how long, how much text a model reads and writes.
// Scripted, no model in the loop: it measures the tools, not how well a model picks commands.
//
//   node tools/agent-bench.mjs <new folder> <folder with the rivals> [runs=3] [only=<task,task>] [show=true]
//
// The rivals: npm i @playwright/cli agent-browser, in a folder of their own. They drive the Google
// Chrome installed here; Gamblium drives its own browser. All with no window. The native host
// com.gamblium.dev must point at target\release\gamblium.exe. What it makes stays in the folder,
// apart from two stopped sessions ("bench a ...", "bench b ...") each time.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const opt = Object.fromEntries(process.argv.slice(4).map((a) => a.split('=')));
if (!process.argv[3] || existsSync(process.argv[2])) { console.log('usage: agent-bench.mjs <new folder> <folder with the rivals>'); process.exit(2); }
const out = path.resolve(process.argv[2]), rivals = path.resolve(process.argv[3]);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const home = path.join(out, 'home');
mkdirSync(out, { recursive: true });
for (const d of ['extension', 'presets']) cpSync(d, path.join(home, d), { recursive: true });
const bg = path.join(home, 'extension', 'background.js');
writeFileSync(bg, readFileSync(bg, 'utf8').replaceAll('"com.gamblium.host"', '"com.gamblium.dev"'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const FILE = path.join(out, 'upload-me.txt');
writeFileSync(FILE, 'hello upload');

// A session keeps the extension it first started with: new ones for each run.
const NAMES = ['a', 'b'].map((x) => `bench ${x} ${Date.now().toString(36)}`);
// ---- The site
let last = {};
const words = 'the browser keeps each page in its own process so that one page cannot read another and a crash stays small '.split(' ');
const prose = (n) => Array.from({ length: n }, (_, i) => `<p>${Array.from({ length: 60 }, (_, k) => words[(i * 7 + k * 3) % words.length]).join(' ')}</p>`).join('');
const nav = `<nav>${Array.from({ length: 30 }, (_, i) => `<a href="/doc?p=${i}">Section ${i}</a> `).join('')}</nav>`;
const PAGES = {
  '/doc': () => `<title>Docs</title>${nav}<h1>Guide</h1>${prose(25)}<p>The release code is KESTREL-42.</p>`,
  '/form': () => `<title>Form</title><form method=post action=/sent><label>Full name <input name=name></label><label>Email <input name=email type=email></label><label>Plan <select name=plan><option value=f>Free</option><option value=t>Team</option></select></label><label><input type=checkbox name=terms> I agree</label><button>Send order</button></form>`,
  '/list': () => `<title>List</title>${nav}<p id=done></p><table>${Array.from({ length: 150 }, (_, i) => `<tr><td>Item ${i}</td><td>${(i * 37) % 100} left</td><td><button onclick="done.textContent='Archived item ${i}'">Archive item ${i}</button></td></tr>`).join('')}</table>`,
  '/app': () => '<title>App</title><h1>Team</h1><p id=out>loading</p><script>fetch("/api/team").then(async r=>{out.textContent=r.status+" "+(await r.text())}).catch(e=>{out.textContent="failed"})</script>',
  '/late': () => '<title>Late</title><p id=o>Working</p><script>setTimeout(()=>{o.innerHTML="Report ready: 7,310 rows"},1500)</script>',
  '/shadow': () => '<title>Shadow</title><x-box></x-box><p id=o></p><script>customElements.define("x-box",class extends HTMLElement{constructor(){super();const s=this.attachShadow({mode:"open"});s.innerHTML="<button>Accept offer</button>";s.querySelector("button").onclick=()=>{o.textContent="Offer accepted"}}})</script>',
  '/pay': () => `<title>Pay</title><h1>Checkout</h1><iframe id=card title="Card" width=500 height=200 src="http://localhost:${port}/card"></iframe><p id=o></p><script>onmessage=e=>{o.textContent=e.data}</script>`,
  '/card': () => '<title>Card</title><label>Voucher <input id=v></label><button onclick="parent.postMessage(\'Paid with \'+v.value,\'*\')">Pay now</button>',
  '/upload': () => '<title>Upload</title><input type=file id=f aria-label="Report file"><p id=o></p><script>f.onchange=async()=>{o.textContent=f.files[0].name+": "+await f.files[0].text()}</script>',
  '/long': () => `<title>Long</title><style>body{margin:0}</style>${Array.from({ length: 200 }, (_, i) => `<div style="height:100px;background:hsl(${i * 9} 60% 80%)">Row ${i}</div>`).join('')}`,
  '/signin': () => '<title>Signed in</title><script>localStorage.setItem("team","blue")</script>welcome',
  '/me': (q) => `<title>Me</title><p>${/sid=ok/.test(q.headers.cookie || '') ? 'Signed in' : 'Signed out'}, team <b id=t></b></p><script>t.textContent=localStorage.getItem("team")||"none"</script>`,
  '/busy': () => `<title>Busy</title><div id=c></div>${prose(60)}<script>const keep=new Array(2e6).fill(0).map((_,i)=>i);let n=0;setInterval(()=>{n++;c.textContent=n;for(const p of document.querySelectorAll("p"))p.style.opacity=.5+(n%5)/10},100);(function f(){requestAnimationFrame(f)})()</script>`,
};
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/api/team') { r.setHeader('Content-Type', 'application/json'); return r.end('{"team":["Asha","Ben"]}'); }
  if (u.pathname === '/sent') { let b = ''; q.on('data', (d) => { b += d; }).on('end', () => { last = Object.fromEntries(new URLSearchParams(b)); r.setHeader('Content-Type', 'text/html'); r.end(`<title>Sent</title><p>Order received for ${last.name}</p>`); }); return; }
  const p = PAGES[u.pathname];
  if (!p) { r.statusCode = 404; return r.end('not found'); }
  r.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (u.pathname === '/signin') r.setHeader('Set-Cookie', 'sid=ok; HttpOnly; Path=/; Max-Age=9999');
  r.end('<!doctype html>' + p(q));
}).listen(0);
await new Promise((r) => server.on('listening', r));
const port = server.address().port;
const site = `http://127.0.0.1:${port}`;

// ---- The tools
let log = [];
function runner(exe, before, env) {
  return (args, { fails = false } = {}) => new Promise((res) => {
    const t = Date.now();
    const p = spawn(exe, [...before, ...args], { cwd: out, env: { ...process.env, ...env }, windowsHide: true });
    let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    const stop = setTimeout(() => p.kill(), 60000);
    p.on('exit', (code) => setTimeout(() => {
      clearTimeout(stop);
      log.push({ args: args.join(' '), text, ms: Date.now() - t, code });
      if (opt.show) console.log(`$ ${args.join(' ')}\n${text.slice(0, 1500)}`);
      res(text);
      if (code && !fails) log.failed = `${args.join(' ').slice(0, 80)}: ${text.trim().slice(0, 160)}`;
    }, 0));
  });
}
const nativeAb = path.join(rivals, 'node_modules/@agent-browser/cli-win32-x64-msvc');
const abExe = [path.join(nativeAb, 'bin/agent-browser.exe'), path.join(nativeAb, 'agent-browser.exe'), path.join(nativeAb, 'bin/agent-browser-win32-x64.exe')].find(existsSync);
const g = (s) => runner(path.resolve('target/release/gamblium-cli.exe'), [s], { GAMBLIUM_HOME: home });
const p = (s) => runner(process.execPath, [path.join(rivals, 'node_modules/@playwright/cli/playwright-cli.js'), `-s=${s}`], {});
const a = (s) => (abExe ? runner(abExe, ['--session', s], { AGENT_BROWSER_EXECUTABLE_PATH: CHROME }) : runner(process.execPath, [path.join(rivals, 'node_modules/agent-browser/bin/agent-browser.js'), '--session', s], { AGENT_BROWSER_EXECUTABLE_PATH: CHROME }));

// The ref of the line that names something, as a model would pick it off the page's outline.
const refOf = (text, name) => { const l = text.replace(/\\n/g, '\n').replace(/\\"/g, '"').split('\n').find((x) => x.includes(name) && /ref[=_]/.test(x)); const m = l && (/\[((?:f\d+_)?ref_\d+)\]/.exec(l) || /\bref=([\w-]+)/.exec(l)); return m ? m[1] : `no-ref-for-${name}`; };
const TOOLS = {
  Gamblium: {
    start: async () => { for (const s of [NAMES[0], NAMES[1]]) { try { execFileSync(path.resolve('target/release/gamblium-cli.exe'), ['create', s, '--test'], { stdio: 'ignore', env: { ...process.env, GAMBLIUM_HOME: home } }); } catch { await g(s)(['info']); } } },
    stop: async () => { for (const s of [NAMES[0], NAMES[1]]) execFileSync(path.resolve('target/release/gamblium-cli.exe'), ['close', s], { stdio: 'ignore' }); },
    run: g(NAMES[0]), other: g(NAMES[1]),
    tasks: {
      read: async (r) => { await r(['open', site + '/doc', 'wait=true']); return r(['text']); },
      form: async (r) => {
        await r(['open', site + '/form', 'wait=true']);
        const t = await r(['tree', 'filter=interactive']);
        await r(['fill', `ref=${refOf(t, 'Full name')}`, 'value=Asha Rao', 'then', 'fill', `ref=${refOf(t, 'Email')}`, 'value=asha@example.com', 'then', 'fill', `ref=${refOf(t, 'Plan')}`, 'value=Team', 'then', 'fill', `ref=${refOf(t, 'I agree')}`, 'value=true', 'then', 'click', `ref=${refOf(t, 'Send order')}`]);
        return r(['wait', 'text=Order received', 'then', 'text']);
      },
      list: async (r) => { await r(['open', site + '/list', 'wait=true']); await r(['click', 'text=Archive item 117']); return r(['text', 'selector=#done']); },
      mock: async (r) => { await r(['route', 'url=/api/team', 'status=503', 'body={"error":"down"}']); await r(['open', site + '/app', 'wait=true']); const x = await r(['text']); await r(['route-remove']); return x; },
      body: async (r) => { await r(['capture-start', 'bodies=true']); await r(['open', site + '/app', 'wait=true']); const l = await r(['capture-list', 'q=/api/team', 'limit=1']); const x = await r(['capture-get', `id=${/"id": "?([^",]+)/.exec(l)?.[1]}`]); await r(['capture-stop']); return x; },
      late: async (r) => { await r(['open', site + '/late', 'wait=true']); await r(['wait', 'text=Report ready']); return r(['text']); },
      shadow: async (r) => { await r(['open', site + '/shadow', 'wait=true']); const t = await r(['tree', 'filter=interactive']); await r(['click', `ref=${refOf(t, 'Accept offer')}`]); return r(['text']); },
      frame: async (r) => { await r(['open', site + '/pay', 'wait=true']); const t = await r(['tree', 'filter=interactive']); await r(['fill', `ref=${refOf(t, 'Voucher')}`, 'value=SAVE10', 'then', 'click', `ref=${refOf(t, 'Pay now')}`]); return r(['text']); },
      upload: async (r) => { await r(['open', site + '/upload', 'wait=true']); const t = await r(['tree', 'filter=interactive']); await r(['upload', `ref=${refOf(t, 'Report file')}`, `files=${FILE}`]); return r(['text']); },
      picture: async (r) => { await r(['open', site + '/long', 'wait=true']); await r(['screenshot', 'full=true', `out=${path.join(out, 'Gamblium.png')}`]); return pngHeight('Gamblium.png'); },
      pdf: async (r) => { await r(['open', site + '/doc', 'wait=true']); await r(['pdf', `out=${path.join(out, 'Gamblium.pdf')}`]); return pdfOk('Gamblium.pdf'); },
      signin: async (r, o) => { const f = path.join(out, 'Gamblium-state.json'); await r(['open', site + '/signin', 'wait=true']); await r(['state-save', `out=${f}`]); await o(['state-load', `file=${f}`]); await o(['open', site + '/me', 'wait=true']); return o(['text']); },
    },
    tab: (r, url) => r(['open', url, 'wait=true']),
  },
  'Playwright CLI': {
    start: async () => { for (const s of ['bench-a', 'bench-b']) await p(s)(['open', '--browser=chrome', 'about:blank']); },
    stop: async () => { for (const s of ['bench-a', 'bench-b']) await p(s)(['close']); },
    run: p('bench-a'), other: p('bench-b'),
    tasks: {
      read: async (r) => { await r(['goto', site + '/doc']); return r(['eval', '() => document.body.innerText']); },
      form: async (r) => {
        await r(['goto', site + '/form']);
        const t = await r(['snapshot']);
        await r(['fill', refOf(t, 'textbox "Full name'), 'Asha Rao']); await r(['fill', refOf(t, 'textbox "Email'), 'asha@example.com']); await r(['select', refOf(t, 'combobox'), 'Team']); await r(['check', refOf(t, 'checkbox')]); await r(['click', refOf(t, 'button "Send order')]);
        return r(['snapshot']);
      },
      list: async (r) => { await r(['goto', site + '/list']); const t = await r(['find', 'Archive item 117']); await r(['click', refOf(t, 'button "Archive item 117"')]); return r(['eval', '() => document.querySelector("#done").innerText']); },
      mock: async (r) => { await r(['route', '**/api/team', '--status=503', '--body={"error":"down"}']); await r(['goto', site + '/app']); const x = await r(['snapshot']); await r(['unroute']); return x; },
      body: async (r) => { await r(['goto', site + '/app']); const l = await r(['requests']); const n = /(\d+)\W[^\n]*\/api\/team/.exec(l)?.[1] || '1'; return r(['response-body', n]); },
      late: async (r) => { await r(['goto', site + '/late']); return r(['run-code', 'async page => { await page.getByText("Report ready").waitFor(); return await page.innerText("body"); }']); },
      shadow: async (r) => { await r(['goto', site + '/shadow']); const t = await r(['snapshot']); await r(['click', refOf(t, 'Accept offer')]); return r(['snapshot']); },
      frame: async (r) => { await r(['goto', site + '/pay']); const t = await r(['snapshot']); await r(['fill', refOf(t, 'textbox "Voucher'), 'SAVE10']); await r(['click', refOf(t, 'Pay now')]); return r(['snapshot']); },
      upload: async (r) => { await r(['goto', site + '/upload']); const t = await r(['snapshot']); await r(['click', refOf(t, 'Report file')]); await r(['upload', FILE]); return r(['snapshot']); },
      picture: async (r) => { await r(['goto', site + '/long']); await r(['screenshot', '--full-page', '--filename=pw.png']); return pngHeight('pw.png'); },
      pdf: async (r) => { await r(['goto', site + '/doc']); await r(['pdf', '--filename=pw.pdf']); return pdfOk('pw.pdf'); },
      signin: async (r, o) => { await r(['goto', site + '/signin']); await r(['state-save', 'pw-state.json']); await o(['state-load', 'pw-state.json']); await o(['goto', site + '/me']); return o(['snapshot']); },
    },
    tab: (r, url) => r(['tab-new', url]),
  },
  'agent-browser': {
    start: async () => { for (const s of ['bench-a', 'bench-b']) await a(s)(['open', 'about:blank']); },
    stop: async () => { for (const s of ['bench-a', 'bench-b']) await a(s)(['close']); },
    run: a('bench-a'), other: a('bench-b'),
    tasks: {
      read: async (r) => { await r(['open', site + '/doc']); return r(['get', 'text', 'body']); },
      form: async (r) => {
        await r(['open', site + '/form']);
        const t = await r(['snapshot', '-i']);
        const f = (n) => '@' + refOf(t, n);
        await r(['batch', `fill ${f('textbox "Full name')} "Asha Rao"`, `fill ${f('textbox "Email')} asha@example.com`, `select ${f('combobox')} Team`, `check ${f('checkbox')}`, `click ${f('button "Send order')}`]);
        await r(['wait', '--text', 'Order received']);
        return r(['get', 'text', 'body']);
      },
      list: async (r) => { await r(['open', site + '/list']); await r(['find', 'role', 'button', 'click', '--name', 'Archive item 117']); return r(['get', 'text', '#done']); },
      mock: async (r) => { await r(['network', 'route', '**/api/team', '--body', '{"error":"down"}']); await r(['open', site + '/app']); const x = await r(['get', 'text', '#out']); await r(['network', 'unroute']); return x; },
      body: async (r) => { await r(['network', 'requests', '--clear']); await r(['open', site + '/app']); const l = await r(['network', 'requests', '--filter', '/api/team']); return r(['network', 'request', /\[?([\d.]+[\w.]*)\]?/.exec(l)?.[1] || '1']); },
      late: async (r) => { await r(['open', site + '/late']); await r(['wait', '--text', 'Report ready']); return r(['get', 'text', 'body']); },
      shadow: async (r) => { await r(['open', site + '/shadow']); const t = await r(['snapshot', '-i']); await r(['click', '@' + refOf(t, 'Accept offer')]); return r(['get', 'text', '#o']); },
      frame: async (r) => { await r(['open', site + '/pay']); const t = await r(['snapshot', '-i']); await r(['fill', '@' + refOf(t, 'textbox "Voucher'), 'SAVE10']); await r(['click', '@' + refOf(t, 'Pay now')]); return r(['get', 'text', '#o']); },
      upload: async (r) => { await r(['open', site + '/upload']); const t = await r(['snapshot', '-i']); await r(['upload', '@' + refOf(t, 'Report file'), FILE]); return r(['get', 'text', '#o']); },
      picture: async (r) => { await r(['open', site + '/long']); await r(['screenshot', '--full', path.join(out, 'ab.png')]); return pngHeight('ab.png'); },
      pdf: async (r) => { await r(['open', site + '/doc']); await r(['pdf', path.join(out, 'ab.pdf')]); return pdfOk('ab.pdf'); },
      signin: async (r, o) => { const f = path.join(out, 'ab-state.json'); await r(['open', site + '/signin']); await r(['state', 'save', f]); await o(['state', 'load', f]); await o(['open', site + '/me']); return o(['get', 'text', 'body']); },
    },
    tab: (r, url) => r(['tab', 'new', url]),
  },
};
const pngHeight = (f) => { try { const b = readFileSync(path.join(out, f)); return `height ${b.readUInt32BE(20)}`; } catch { return 'no picture'; } };
const pdfOk = (f) => { try { return `${readFileSync(path.join(out, f)).subarray(0, 5)} ${statSync(path.join(out, f)).size > 3000 ? 'full' : 'empty'}`; } catch { return 'no pdf'; } };
const TASKS = {
  read: ['Read a page of docs', (x) => x.includes('KESTREL-42')],
  form: ['Fill and send a form', (x) => /Order received for Asha Rao/.test(x) && last.email === 'asha@example.com' && last.plan === 't' && last.terms === 'on'],
  list: ['Click one of 150 buttons', (x) => /Archived item 117/.test(x)],
  mock: ['Answer an API call with test data', (x) => /\\?"error\\?"\s*:\s*\\?"down/.test(x)],
  body: ["Read an API call's answer", (x) => /Asha/.test(x)],
  late: ['Wait for late content', (x) => /7,310 rows/.test(x)],
  shadow: ['Click inside a web component', (x) => /Offer accepted/.test(x)],
  frame: ['Fill a form in a frame from another site', (x) => /Paid with SAVE10/.test(x)],
  upload: ['Upload a file', (x) => /upload-me\.txt: hello upload/.test(x)],
  picture: ['Picture of a 20,000 px page', (x) => x === 'height 20000'],
  pdf: ['Save a page as PDF', (x) => x === '%PDF- full'],
  signin: ['Carry a sign-in to another browser', (x) => /Signed in, team\s*\W*\s*.*blue/s.test(x)],
};

// ---- Memory and idle CPU of everything a tool runs
function processes() {
  const j = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,PrivatePageCount,@{n='Cpu';e={($_.KernelModeTime+$_.UserModeTime)/1e7}} | ConvertTo-Json -Compress"], { encoding: 'utf8', maxBuffer: 1e8 }));
  return new Map(j.map((x) => [x.ProcessId, x]));
}
function family(all, own) {
  const roots = [...all.values()].filter((x) => own(x));
  const mine = new Set(roots.map((x) => x.ProcessId));
  for (let grew = true; grew;) { grew = false; for (const x of all.values()) if (!mine.has(x.ProcessId) && mine.has(x.ParentProcessId)) { mine.add(x.ProcessId); grew = true; } }
  return [...mine].map((i) => all.get(i));
}

const runs = Number(opt.runs) || 3;
const only = opt.only ? opt.only.split(',') : Object.keys(TASKS);
const rows = {};
const names = Object.keys(TOOLS).filter((n) => !opt.tool || n === opt.tool);
for (const n of names) await TOOLS[n].start();
try {
  for (let i = 0; i < runs; i++) {
    for (const t of only) {
      for (const n of [...names.slice(i % names.length), ...names.slice(0, i % names.length)]) {
        log = []; last = {};
        const x = await TOOLS[n].tasks[t](TOOLS[n].run, TOOLS[n].other).catch((e) => String(e));
        const ok = TASKS[t][1](x);
        const chars = log.reduce((s, l) => s + l.args.length + l.text.length, 0);
        ((rows[t] ||= {})[n] ||= []).push({ ok, commands: log.length, ms: log.reduce((s, l) => s + l.ms, 0), tokens: Math.round(chars / 4), why: ok ? '' : log.failed || x.slice(0, 200) });
      }
    }
  }
  if (!opt.only || opt.memory) {
    // Eight pages, four of them working all the time; settled 20 s, then watched 20 s.
    const own = {
      Gamblium: (x) => x.Name === 'brave.exe' && !/--type=/.test(x.CommandLine || '') && gambliumPid === x.ProcessId,
      'Playwright CLI': (x) => x.Name === 'node.exe' && /playwright/.test(x.CommandLine || '') && /bench-a/.test(x.CommandLine || ''),
      'agent-browser': (x) => x.Name.startsWith('agent-browser') && abPids.has(x.ProcessId),
    };
    let gambliumPid = 0;
    const abPids = new Set();
    for (const n of names) {
      for (const m of names) await TOOLS[m].stop();
      const was = new Set(processes().keys());
      log = [];
      if (n === 'Gamblium') { const x = await g(NAMES[0])(['info']); gambliumPid = Number(/"browserPid": (\d+)/.exec(x)?.[1]); }
      else if (n === 'Playwright CLI') await p('bench-a')(['open', '--browser=chrome', 'about:blank']);
      else await a('bench-a')(['open', 'about:blank']);
      for (let i = 0; i < 8; i++) await TOOLS[n].tab(TOOLS[n].run, site + (i % 2 ? '/busy?' : '/doc?') + i);
      await sleep(20000);
      let all = processes();
      for (const x of all.values()) if (!was.has(x.ProcessId) && x.Name.startsWith('agent-browser')) abPids.add(x.ProcessId);
      const one = family(all, own[n]);
      const t = Date.now();
      await sleep(20000);
      all = processes();
      const secs = (Date.now() - t) / 1000;
      const two = family(all, own[n]);
      const cpu = two.reduce((s, x) => s + Math.max(0, x.Cpu - (one.find((y) => y.ProcessId === x.ProcessId)?.Cpu ?? x.Cpu)), 0);
      (rows.memory ||= {})[n] = { processes: two.length, mb: Math.round(two.reduce((s, x) => s + x.PrivatePageCount, 0) / 1048576), cpu: Math.round((cpu / secs) * 1000) / 10 };
      await TOOLS[n].stop();
      for (const m of names) await TOOLS[m].start();
    }
  }
} finally {
  for (const n of names) await TOOLS[n].stop();
  server.closeAllConnections();
  server.close();
}

writeFileSync(path.join(out, 'results.json'), JSON.stringify(rows, null, 1));
let md = `| Job | ${names.map((n) => `${n}: worked, commands, time, text`).join(' | ')} |\n|---|${names.map(() => '---').join('|')}|\n`;
const sum = Object.fromEntries(names.map((n) => [n, { ok: 0, of: 0, commands: 0, ms: 0, tokens: 0 }]));
for (const t of only) {
  md += `| ${TASKS[t][0]} | ${names.map((n) => {
    const r = rows[t][n], s = sum[n], [c, ms, tok] = ['commands', 'ms', 'tokens'].map((k) => median(r.map((x) => x[k])));
    const ok = r.filter((x) => x.ok).length;
    s.ok += ok; s.of += r.length; s.commands += c; s.ms += ms; s.tokens += tok;
    return `${ok}/${r.length}, ${c}, ${(ms / 1000).toFixed(1)} s, ${tok}`;
  }).join(' | ')} |\n`;
}
md += `| **All** | ${names.map((n) => `**${sum[n].ok}/${sum[n].of}, ${sum[n].commands}, ${(sum[n].ms / 1000).toFixed(1)} s, ${sum[n].tokens}**`).join(' | ')} |\n`;
if (rows.memory) md += `\nEight pages open: ${names.map((n) => `${n} ${rows.memory[n].mb} MB, ${rows.memory[n].cpu}% of a core, ${rows.memory[n].processes} processes`).join('; ')}\n`;
writeFileSync(path.join(out, 'results.md'), md);
console.log(md);
for (const t of only) for (const n of names) for (const r of rows[t][n]) if (!r.ok) console.log(`FAILED ${n} / ${t}: ${r.why}`);
