// Per-tab CPU limit (procs::cap): a page spins; its process is limited to 20% of one core by one
// run of `gamblium cpu-cap`, then lifted by ANOTHER run (the job is found again by name, kept
// alive by the handle left in the page process). Usage: node tools/cpucap-check.mjs [gamblium.exe]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');

const built = path.resolve(process.argv[2] || 'target/release/gamblium.exe');
const installed = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };
const ps = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).trim();
const cpuMs = (pid) => Number(ps(`(Get-Process -Id ${pid}).TotalProcessorTime.TotalMilliseconds`));

const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-cpucap-'));
const port = 9400 + Math.floor(Math.random() * 400);
execFileSync(installed, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--no-extension', '--', '--headless=new', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 40 && !browser; i++) { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!browser) await new Promise((r) => setTimeout(r, 250)); }
try {
  const tab = await browser.newPage();
  await tab.goto('data:text/html,<title>spin</title>');
  // A page that spins in short slices, so it keeps answering while it burns CPU.
  await tab.evaluate(() => { const spin = () => { const e = performance.now() + 40; while (performance.now() < e); setTimeout(spin, 0); }; spin(); });
  await new Promise((r) => setTimeout(r, 1000));
  // The page's process: the renderer of this profile using the most CPU now.
  const pids = ps(`Get-CimInstance Win32_Process -Filter "name='brave.exe'" | ? { $_.CommandLine -like '*${path.basename(dir)}*' -and $_.CommandLine -like '*--type=renderer*' } | % { $_.ProcessId }`).split(/\s+/).map(Number);
  const a = Object.fromEntries(pids.map((p) => [p, cpuMs(p)]));
  await new Promise((r) => setTimeout(r, 1500));
  const pid = pids.map((p) => [p, cpuMs(p) - a[p]]).sort((x, y) => y[1] - x[1])[0][0];
  const measure = async (ms = 4000) => { const t = Date.now(), c = cpuMs(pid); await new Promise((r) => setTimeout(r, ms)); return (100 * (cpuMs(pid) - c)) / (Date.now() - t); };

  const free = await measure();
  check('page spins freely', free > 70, `${free.toFixed(1)}% of a core`);
  execFileSync(built, ['cpu-cap', String(pid), '20']);
  const capped = await measure();
  check('limited to about 20% of a core', capped < 30 && capped > 8, `${capped.toFixed(1)}%`);
  execFileSync(built, ['cpu-cap', String(pid), '50']);
  const changed = await measure();
  check('a second run changes the limit (job found by name)', changed > 38 && changed < 62, `${changed.toFixed(1)}%`);
  execFileSync(built, ['cpu-cap', String(pid), 'off']);
  const lifted = await measure();
  check('a third run lifts it', lifted > 70, `${lifted.toFixed(1)}%`);
  check('the page still answers', (await tab.evaluate(() => document.title)) === 'spin');
} finally {
  await browser?.disconnect();
  execFileSync(installed, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
