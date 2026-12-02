// A link from another program reaches the place chosen for it (owner, Nov 24 2026: Gamblium as
// the default browser asks where to open a link). Headless and sandboxed: LOCALAPPDATA points at
// a throwaway folder (with the installed browser copy linked in), where a headless session runs
// (Personal may only start as a real window, so only its listing is checked). Checks: link-options lists both; gamblium-app.exe --link with
// GAMBLIUM_LINK_PICK (no question shown) hands the address to each as a new tab; a bad address
// opens nothing. Usage: node tools/link-open-check.mjs [folder with gamblium.exe and gamblium-app.exe]
import { spawnSync, execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = process.argv[2] || join(repo, 'target', 'release');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const box = mkdtempSync(join(tmpdir(), 'gamblium-link-'));
const G = join(box, 'Gamblium');
mkdirSync(join(G, 'sessions', 'lnktst'), { recursive: true });
// The installed browser copy, borrowed (a junction: nothing is copied, removing it leaves the original).
execFileSync('cmd', ['/c', 'mklink', '/J', join(G, 'browser'), join(process.env.LOCALAPPDATA, 'Gamblium', 'browser')], { stdio: 'ignore' });
// Started as an agent's session (a person's may only start as a real window, which the launcher
// enforces), then marked as a person's window: the hand-over is the same code Personal uses.
writeFileSync(join(G, 'sessions', 'lnktst', 'gamblium-session.json'), JSON.stringify({ id: 'lnktst', name: 'Link test', person: false, createdAt: Date.now() }));
const env = { ...process.env, LOCALAPPDATA: box, GAMBLIUM_HOME: repo };
const exe = join(bin, 'gamblium.exe');
const places = [{ name: 'session', dir: join(G, 'sessions', 'lnktst'), port: 9392, pick: 'session:lnktst' }];
const urlsOf = async (port) => (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => [])).filter((t) => t.type === 'page').map((t) => t.url);
const problems = [];
try {
  for (const p of places) {
    spawnSync(exe, ['launch', '--user-data-dir', p.dir, '--debug-port', String(p.port), '--', '--headless=new'], { env });
    for (let i = 0; i < 60; i++) { await sleep(500); if (await fetch(`http://127.0.0.1:${p.port}/json/version`).then((x) => x.ok, () => false)) break; }
  }
  await sleep(3000);
  // The test session's note says it has a window; the launcher may rewrite it, so it is said again.
  writeFileSync(join(G, 'sessions', 'lnktst', 'gamblium-session.json'), JSON.stringify({ id: 'lnktst', name: 'Link test', person: true, hidden: false, createdAt: Date.now() }));
  const opts = JSON.parse(spawnSync(exe, ['link-options'], { env, encoding: 'utf8' }).stdout || '{}');
  console.log('options:', JSON.stringify(opts.options));
  if (!opts.options?.some((o) => o.id === 'personal')) problems.push('Personal is not offered');
  if (!opts.options?.some((o) => o.id === 'session:lnktst')) problems.push('the open session is not offered');
  for (const p of places) {
    const url = `https://example.com/?to=${p.name}`;
    // The starter with the answer given (no question shown) must hand over and end at once.
    const app = spawnSync(join(bin, 'gamblium-app.exe'), ['--link', url], { env: { ...env, GAMBLIUM_LINK_PICK: p.pick }, timeout: 20000 });
    if (app.status !== 0) problems.push(`gamblium-app --link ended with ${app.status}`);
    // The choice reaches the right place. A running browser takes the address when started again
    // on its folder, which a headless browser ignores: the tab itself shows only in a real window
    // (the same hand-over the temporary window uses), so here the answer is what is checked.
    const r = spawnSync(exe, ['open-link', p.pick, url], { env, encoding: 'utf8' });
    const said = JSON.parse(r.stdout || '{}');
    console.log(`${p.name}: open-link ok=${said.ok} into=${said.opened?.id}`);
    if (said.ok !== true || said.opened?.id !== 'lnktst') problems.push(`open-link did not go to the session: ${r.stderr || r.stdout}`);
  }
  for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', '--headless https://x.com']) {
    const r = spawnSync(exe, ['open-link', 'session:lnktst', bad], { env, encoding: 'utf8' });
    if (r.status === 0) problems.push(`open-link accepted ${bad}`);
  }
} finally {
  for (const p of places) spawnSync(exe, ['close', '--user-data-dir', p.dir], { env });
  await sleep(2000);
  try { rmdirSync(join(G, 'browser')); } catch { /* the junction only */ }
  try { rmSync(box, { recursive: true, force: true }); } catch { /* still closing */ }
}
console.log(problems.length ? 'FAIL\n- ' + problems.join('\n- ') : 'PASS');
process.exit(problems.length ? 1 : 0);
