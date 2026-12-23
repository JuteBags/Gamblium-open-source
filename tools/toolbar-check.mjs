// The toolbar shows only Gamblium's button (owner, Dec 23 2026). Headless, on a throwaway profile
// with another extension pinned: a start takes it off, the switch in Settings brings it back at the
// next start, and switching it off takes it away again.
// Usage: node tools/toolbar-check.mjs   (GAMBLIUM_EXE: another gamblium.exe than the installed one)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const exe = process.env.GAMBLIUM_EXE || path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const EXT = 'pbgbdlkcienglhbfadbjolphinilbpia', OTHER = 'aaaabbbbccccddddeeeeffffgggghhhh';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok ? '' : ` (${x})`}`); };
const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-toolbar-'));
const prefs = path.join(dir, 'Default', 'Preferences');
const kept = path.join(dir, 'Default', 'gamblium-hidden-pins.json'); // what was taken off
mkdirSync(path.dirname(prefs), { recursive: true });
writeFileSync(prefs, JSON.stringify({ extensions: { pinned_extensions: [OTHER, EXT] } }));
const port = 9400 + Math.floor(Math.random() * 400);
async function run(act) {
  execFileSync(exe, ['launch', '--user-data-dir', dir, '--debug-port', String(port), '--', '--headless=new', 'about:blank'], { stdio: 'ignore' });
  let b;
  for (let i = 0; i < 60 && !b; i++) { b = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); if (!b) await sleep(250); }
  await sleep(3000);
  const p = await b.newPage();
  await p.goto(`chrome-extension://${EXT}/ui/settings.html?raw#look`);
  await sleep(1500);
  await p.waitForFunction(() => !document.getElementById('toolbarField').hidden, { timeout: 20000 });
  const out = await p.evaluate(act);
  await sleep(500);
  await b.disconnect();
  execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' });
  await sleep(2500);
  return { out, pins: JSON.stringify(JSON.parse(readFileSync(prefs, 'utf8')).extensions.pinned_extensions), hidden: existsSync(kept) ? readFileSync(kept, 'utf8') : '' };
}
const state = () => ({ shown: !document.getElementById('toolbarField').hidden, on: document.getElementById('toolbarIcons').checked });
const toggle = () => { document.getElementById('toolbarIcons').click(); return document.getElementById('toolbarIcons').checked; };
try {
  await run(state); // a new profile's first start is a double one; the other is pinned after it
  const v = JSON.parse(readFileSync(prefs, 'utf8'));
  v.extensions.pinned_extensions = [OTHER, EXT];
  writeFileSync(prefs, JSON.stringify(v));
  let r = await run(state);
  check('the switch is in Settings, off', r.out.shown && !r.out.on, JSON.stringify(r));
  check('only our button is pinned, the other is remembered', r.pins === JSON.stringify([EXT]) && r.hidden.includes(OTHER), JSON.stringify(r));
  r = await run(toggle);
  check('switched on', r.out === true, JSON.stringify(r));
  r = await run(toggle);
  // (The made-up extension is not installed, so the browser drops its pin itself; launch.rs tests the order.)
  check('at the next start the remembered one is put back', r.hidden === '', JSON.stringify(r));
  r = await run(state);
  check('switched off: gone again', r.pins === JSON.stringify([EXT]) && !r.out.on, JSON.stringify(r));
} finally {
  try { execFileSync(exe, ['close', '--user-data-dir', dir], { stdio: 'ignore' }); } catch { /* closed */ }
  await sleep(1500);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
