// Per-site CPU limit through the extension (cpulimit.js -> helper cpu-cap), headless on the
// installed build: a site's page keeps a worker spinning; hidden behind another tab with a limit
// of 10% of a core it is held near 10%; shown again it is freed. Measured within the first
// 25 s of hiding, before the freezer would stop the hidden tab anyway.
// Usage: node tools/cpulimit-ext-check.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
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
const ps = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<title>spin</title><script>new Worker(URL.createObjectURL(new Blob(['for(;;){}'],{type:'text/javascript'})))</script>`);
  }).listen(0, '127.0.0.1', () => r(s));
});
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-cpulimit-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!browser) await sleep(250); }
try {
  const ui = await browser.newPage();
  await ui.goto(`chrome-extension://${EXT}/ui/macros.html?raw`);
  const spin = await browser.newPage();
  await spin.goto(`http://127.0.0.1:${site.address().port}/`);
  await sleep(1500);
  // The spinning page's process: this profile's renderer using the most CPU.
  const pids = ps(`Get-CimInstance Win32_Process -Filter "name='brave.exe'" | ? { $_.CommandLine -like '*${path.basename(dir)}*' -and $_.CommandLine -like '*--type=renderer*' } | % { $_.ProcessId }`).split(/\s+/).map(Number);
  const cpu = (p) => Number(ps(`(Get-Process -Id ${p}).TotalProcessorTime.TotalMilliseconds`));
  const a = Object.fromEntries(pids.map((p) => [p, cpu(p)]));
  await sleep(1500);
  const pid = pids.map((p) => [p, cpu(p) - a[p]]).sort((x, y) => y[1] - x[1])[0][0];
  const measure = async (ms = 4000) => { const t = Date.now(), c = cpu(pid); await sleep(ms); return (100 * (cpu(pid) - c)) / (Date.now() - t); };
  const tabOf = (u) => ui.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u))?.id, u);
  const spinId = await tabOf('http://127.0.0.1');
  const uiId = await tabOf(`chrome-extension://${EXT}/ui/macros.html?raw`);

  const shown = await measure(3000);
  check('the page spins while shown', shown > 70, `${shown.toFixed(1)}% of a core`);
  const set = await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'cpu-limit-set', host: '127.0.0.1', percent: 10 }));
  check('the limit is saved', set.ok && set.limit === 10, JSON.stringify(set));
  await sleep(800);
  const stillShown = await measure(3000);
  check('no limit while the site is showing', stillShown > 70, `${stillShown.toFixed(1)}%`);
  await ui.evaluate((id) => chrome.tabs.update(id, { active: true }), uiId);
  await sleep(1500);
  const hidden = await measure(5000);
  const st = await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'cpu-limit-get' }));
  check('hidden: held near 10% of a core', hidden < 16 && hidden > 4, `${hidden.toFixed(1)}%, capped ${JSON.stringify(st.capped)}`);
  check('the extension says which process it holds', st.capped && st.capped[pid] === 10);
  await ui.evaluate((id) => chrome.tabs.update(id, { active: true }), spinId);
  await sleep(1500);
  const back = await measure(3000);
  check('shown again: freed at once', back > 70, `${back.toFixed(1)}%`);
  await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'cpu-limit-set', host: '127.0.0.1', percent: null }));
  const after = await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'cpu-limit-get' }));
  check('removing the limit leaves nothing held', !Object.keys(after.limits).length && !Object.keys(after.capped).length, JSON.stringify(after));
} finally {
  await browser?.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true });
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
