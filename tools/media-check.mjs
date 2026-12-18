// Media saver end to end through the helper's own protocol (crates/gamblium/src/media.rs):
// a local site serves a video only with its sign-in cookie. Checked: refused without the login,
// read and saved with it (handed over the owner-only named pipe), the file whole, no readable
// copy of the login left on disk, "always" keeping the login sealed so a later save needs no
// cookies from the browser, and forgetting it. Usage: node tools/media-check.mjs [gamblium.exe]
// (with app\media or GAMBLIUM_MEDIA_TOOLS holding yt-dlp and ffmpeg).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

const exe = path.resolve(process.argv[2] || 'target/release/gamblium.exe');
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };

// One request to the helper, framed as the browser frames it (4-byte length, JSON).
function helper(req) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, ['native-host'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const body = Buffer.from(JSON.stringify({ id: 1, ...req }));
    const len = Buffer.alloc(4); len.writeUInt32LE(body.length);
    let out = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      out = Buffer.concat([out, d]);
      if (out.length >= 4 && out.length >= 4 + out.readUInt32LE(0)) { resolve(JSON.parse(out.subarray(4, 4 + out.readUInt32LE(0)))); p.stdin.end(); }
    });
    p.on('error', reject);
    p.stdin.write(Buffer.concat([len, body]));
  });
}

const SECRET = randomBytes(12).toString('hex');
let PAGE = '';
const video = randomBytes(700 * 1024);
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    const ok = (q.headers.cookie || '').includes(`session=${SECRET}`);
    // A stream the page played (stream capture): handed out only with the page as referer.
    if (q.url.startsWith('/media/played.mp4')) {
      if (q.headers.referer !== PAGE) { res.writeHead(403); return res.end('play it on the page'); }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length });
      return res.end(video);
    }
    if (q.url.startsWith('/media/clip.mp4')) {
      if (!ok) { res.writeHead(403); return res.end('sign in first'); }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length });
      return res.end(video);
    }
    res.writeHead(404); res.end();
  }).listen(0, '127.0.0.1', () => r(s));
});
const url = `http://127.0.0.1:${site.address().port}/media/clip.mp4`;
PAGE = `http://127.0.0.1:${site.address().port}/watch?v=1`;
const played = `http://127.0.0.1:${site.address().port}/media/played.mp4`;
const cookies = [{ domain: '127.0.0.1', hostOnly: true, name: 'session', value: SECRET, path: '/', secure: false, expirationDate: Date.now() / 1000 + 3600 }];
const LA = process.env.LOCALAPPDATA;
const dlDir = path.join(LA, 'Gamblium', 'downloads');
const noSecretUnder = (dir) => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  return !existsSync(dir) || walk(dir).every((f) => { try { return statSync(f).size > 50e6 || !readFileSync(f, 'latin1').includes(SECRET); } catch { return true; } });
};
async function waitDone(id) {
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { const s = JSON.parse(readFileSync(path.join(dlDir, `${id}.json`), 'utf8')); if (s.state === 'done' || s.state === 'error') return s; } catch {}
  }
  return { state: 'timeout' };
}
const same = (f) => f && existsSync(f) && createHash('sha256').update(readFileSync(f)).digest('hex') === createHash('sha256').update(video).digest('hex');
const saved = [];

try {
  let r = await helper({ type: 'media-info', url });
  check('without the login the site refuses', r.ok === false && /sign/i.test(r.error || ''), r.error);
  r = await helper({ type: 'media-info', url, cookies });
  check('with the login the page is read', r.ok !== false && r.title, JSON.stringify(r).slice(0, 120));

  r = await helper({ type: 'media-get', url, cookies, quality: 'best' });
  check('a save starts as a download', /^[0-9a-f]{16}$/.test(r.download || ''), JSON.stringify(r));
  let s = await waitDone(r.download);
  saved.push(s.path);
  check('it finishes whole', s.state === 'done' && same(s.path), JSON.stringify(s).slice(0, 200));
  check('the job left no login behind', !existsSync(path.join(dlDir, `${r.download}.cookie`)));
  const list = await helper({ type: 'dl-list' });
  check('the Downloads list shows it as media', (list.jobs || []).some((j) => j.id === r.download && j.kind === 'media' && j.state === 'done'));
  check('no readable copy of the login under Gamblium', noSecretUnder(path.join(LA, 'Gamblium', 'downloads')) && noSecretUnder(path.join(LA, 'Gamblium', 'media')));

  // "Always": kept sealed for the site, then used with no cookies from the browser.
  r = await helper({ type: 'media-get', url, cookies, quality: 'best', remember: true });
  s = await waitDone(r.download); saved.push(s.path);
  const logins = await helper({ type: 'media-logins' });
  check('"always" keeps the site\'s login (sealed)', (logins.sites || []).includes('127.0.0.1') && noSecretUnder(path.join(LA, 'Gamblium', 'media')));
  r = await helper({ type: 'media-get', url, quality: 'best' });
  s = await waitDone(r.download); saved.push(s.path);
  check('a later save works with no cookies sent', s.state === 'done' && same(s.path), s.error || '');
  // A captured stream: sent with its page as referer and named after the tab.
  r = await helper({ type: 'media-info', url: played });
  check('a played stream without its page is refused', r.ok === false, r.error);
  r = await helper({ type: 'media-info', url: played, referer: PAGE, title: 'My film: part 1/2' });
  check('with its page as referer it is read, titled after the tab', r.ok !== false && r.title === 'My film part 1 2', JSON.stringify(r).slice(0, 140));
  r = await helper({ type: 'media-get', url: played, referer: PAGE, title: 'My film: part 1/2', quality: 'best' });
  s = await waitDone(r.download); saved.push(s.path);
  check('saved whole under the tab\'s title', s.state === 'done' && same(s.path) && path.basename(s.path) === 'My film part 1 2.mp4', s.path ? path.basename(s.path) : s.error);
  const f = await helper({ type: 'media-login-forget', site: '127.0.0.1' });
  r = await helper({ type: 'media-info', url });
  check('forgotten: refused again', f.forgotten === true && r.ok === false, r.error);
} finally {
  for (const p of saved) if (p) rmSync(p, { force: true });
  await helper({ type: 'media-login-forget', site: '127.0.0.1' }).catch(() => {});
  site.close();
}
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
