// 45 real sites in 3 windows, 6 of them in use: what Gamblium and plain Brave keep in memory.
//
//   node tools/memory-45.mjs <new folder> gamblium|brave [minutes=2,5,8]
//
// One run of one browser, about 10 minutes. No window; a fresh profile inside the folder, left there.
// Every tab is opened in front, as a person would, then two tabs of each window are shown in turn.
// Pages are not touched by a debugger until the last reading, so freezing works as it does for a
// person. Both figures are of all the browser's processes and helpers: "ram" is private memory in
// RAM (Task Manager's memory column), "commit" is private memory wherever Windows keeps it.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [folder, which] = process.argv.slice(2);
if (!folder || existsSync(folder) || !['gamblium', 'brave'].includes(which)) { console.log('usage: memory-45.mjs <new folder> gamblium|brave [minutes=2,5,8]'); process.exit(2); }
const minutes = (process.argv.find((a) => a.startsWith('minutes=')) || 'minutes=2,5,8').slice(8).split(',').map(Number);
const out = path.resolve(folder), prof = path.join(out, 'profile');
mkdirSync(prof, { recursive: true });
const SITES = `https://en.wikipedia.org/wiki/Web_browser https://en.wikipedia.org/wiki/India https://github.com/brave/brave-browser https://github.com/microsoft/vscode https://stackoverflow.com/questions https://developer.mozilla.org/en-US/docs/Web/JavaScript https://react.dev/learn https://nodejs.org/en/about https://doc.rust-lang.org/book/ https://docs.python.org/3/tutorial/ https://www.typescriptlang.org/docs/ https://tailwindcss.com/docs https://news.ycombinator.com/ https://www.bbc.com/news https://www.theguardian.com/international
https://edition.cnn.com/ https://www.aljazeera.com/ https://www.thehindu.com/ https://indianexpress.com/ https://www.ndtv.com/ https://timesofindia.indiatimes.com/ https://www.espncricinfo.com/ https://www.theverge.com/ https://arstechnica.com/ https://techcrunch.com/ https://www.wired.com/ https://www.nationalgeographic.com/ https://www.nasa.gov/ https://www.imdb.com/ https://www.youtube.com/
https://www.youtube.com/watch?v=aqz-KE-bpKQ https://www.amazon.in/ https://www.flipkart.com/ https://www.ikea.com/in/en/ https://www.apple.com/ https://www.microsoft.com/ https://www.figma.com/ https://www.notion.com/ https://slack.com/ https://stripe.com/ https://vercel.com/ https://www.cloudflare.com/ https://medium.com/ https://dev.to/ https://www.reddit.com/r/programming/`.split(/\s+/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const debug = 9500 + Math.floor(Math.random() * 300);

if (which === 'gamblium') {
  execFileSync(path.resolve('target/release/gamblium.exe'), ['launch', '--user-data-dir', prof, '--debug-port', String(debug), '--', '--headless=new', '--mute-audio', 'about:blank'], { stdio: 'ignore', env: { ...process.env, GAMBLIUM_HOME: process.env.GAMBLIUM_HOME || path.resolve('.') } });
} else {
  spawn('C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe', [`--user-data-dir=${prof}`, `--remote-debugging-port=${debug}`, '--no-first-run', '--headless=new', '--mute-audio', 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
}
let ws, n = 1;
const waiting = new Map();
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = n++;
  const t = setTimeout(() => { waiting.delete(id); rej(new Error(method + ': no answer')); }, 20000);
  waiting.set(id, (m) => { clearTimeout(t); m.error ? rej(new Error(m.error.message)) : res(m.result); });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
let url, version;
for (let i = 0; i < 60 && !url; i++) { await sleep(500); ({ webSocketDebuggerUrl: url, Browser: version } = await fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.json()).catch(() => ({}))); }
ws = new WebSocket(url);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };

const PS = `$w=@{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { $w[[int]$_.IDProcess]=$_.WorkingSetPrivate }
$p=Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{id=$_.ProcessId;pp=$_.ParentProcessId;c=$_.CommandLine;ram=$w[[int]$_.ProcessId];commit=$_.PrivatePageCount;cpu=($_.KernelModeTime+$_.UserModeTime)/1e7} }
@{free=(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory;p=$p} | ConvertTo-Json -Depth 3 -Compress`;
function look() {
  const j = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', PS], { encoding: 'utf8', maxBuffer: 1e8 }));
  const root = j.p.filter((x) => x.c && x.c.toLowerCase().includes(prof.toLowerCase()) && /brave\.exe/i.test(x.c) && !/--type=/.test(x.c));
  const mine = new Set(root.map((x) => x.id));
  for (let grew = true; grew;) { grew = false; for (const x of j.p) if (!mine.has(x.id) && mine.has(x.pp)) { mine.add(x.id); grew = true; } }
  const all = j.p.filter((x) => mine.has(x.id)), sum = (k) => all.reduce((s, x) => s + (x[k] || 0), 0);
  return { ram: Math.round(sum('ram') / 1048576), commit: Math.round(sum('commit') / 1048576), cpu: sum('cpu'), processes: all.length, freeGb: Math.round(j.free / 104857.6) / 10 };
}
async function states() {
  if (which !== 'gamblium') return null;
  const t = (await send('Target.getTargets')).targetInfos.find((x) => x.type === 'service_worker' && x.url.endsWith('/background.js') && x.url.includes('pbgbdlkcienglhbfadbjolphinilbpia'));
  if (!t) return null;
  const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const r = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async()=>{const t=await chrome.tabs.query({});const s=await chrome.storage.session.get(null);const {freezeLog:f}=await chrome.storage.local.get('freezeLog');const web=t.filter(x=>/^http/.test(x.url));return {tabs:web.length,asleep:web.filter(x=>x.discarded).length,frozen:web.filter(x=>x.frozen&&!x.discarded).length,running:web.filter(x=>!x.frozen&&!x.discarded).length,trimmed:Object.keys(s.trimmedTabs||{}).length,...(f&&f.ran?{}:{notFreezing:f?f.why:'no check yet'})}})()` }, sessionId).catch(() => null);
  await send('Target.detachFromTarget', { sessionId }).catch(() => {});
  return r?.result?.value ?? null;
}

const result = { which, version, started: new Date().toISOString(), readings: [] };
try {
  const start = look();
  result.freeAtStartGb = start.freeGb;
  const used = [], hidden = [];
  for (let i = 0; i < SITES.length; i++) {
    const { targetId } = await send('Target.createTarget', { url: SITES[i], newWindow: i % 15 === 0, background: false });
    (i % 15 < 2 ? used : hidden).push(targetId);
    await sleep(1300);
  }
  const began = Date.now(), loaded = look();
  result.load = { cpuSeconds: Math.round(loaded.cpu), ram: loaded.ram, commit: loaded.commit };
  let k = 0, before = loaded, at = Date.now();
  for (const m of minutes) {
    while (Date.now() < began + m * 60000) { await send('Target.activateTarget', { targetId: used[k++ % used.length] }).catch(() => {}); await sleep(Math.min(12000, Math.max(200, began + m * 60000 - Date.now()))); }
    const now = look(), t = Date.now();
    const row = { minute: m, ram: now.ram, commit: now.commit, processes: now.processes, freeGb: now.freeGb, cpuPercentOfACore: Math.round(((now.cpu - before.cpu) / ((t - at) / 1000)) * 1000) / 10, states: await states() };
    before = now; at = t;
    result.readings.push(row);
    console.log(which, JSON.stringify(row));
  }
  // Six hidden tabs shown one after another: from the switch to the second frame the page draws.
  result.backMs = [];
  for (const targetId of hidden.filter((_, i) => i % 6 === 3)) {
    const t = performance.now();
    try {
      await send('Target.activateTarget', { targetId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Runtime.evaluate', { awaitPromise: true, expression: 'new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))' }, sessionId);
      result.backMs.push(Math.round(performance.now() - t));
      await send('Target.detachFromTarget', { sessionId });
    } catch (e) { result.backMs.push(String(e.message).slice(0, 60)); }
  }
} finally {
  writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
  await send('Browser.close').catch(() => {});
}
console.log(JSON.stringify({ ...result, readings: undefined }));
process.exit(0);
