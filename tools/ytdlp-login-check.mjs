// Do logins reach yt-dlp? A local site serves a video only with its sign-in cookie (and redirects
// like real sites do). yt-dlp is run three ways: without the login (must be refused), with a
// cookies.txt file (the usual way), and with the cookies handed over a Windows named pipe so no
// copy of the login is ever written to disk (Gamblium's way). The pipe answers once with the
// cookies; yt-dlp's attempt to write the jar back at exit goes to a second connection we discard.
// Usage: node tools/ytdlp-login-check.mjs <path to yt-dlp.exe>
import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

const ytdlp = path.resolve(process.argv[2] || '');
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ` (${x})` : ''}`); };

const SECRET = randomBytes(12).toString('hex');
const video = randomBytes(300 * 1024);
const seen = [];
const site = await new Promise((r) => {
  const s = http.createServer((q, res) => {
    const ok = (q.headers.cookie || '').includes(`session=${SECRET}`);
    seen.push({ url: q.url, ok });
    if (q.url === '/watch/1') { res.writeHead(302, { Location: '/media/clip.mp4' }); return res.end(); }
    if (q.url === '/media/clip.mp4') {
      if (!ok) { res.writeHead(403); return res.end('sign in first'); }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': video.length });
      return res.end(video);
    }
    res.writeHead(404); res.end();
  }).listen(0, '127.0.0.1', () => r(s));
});
const base = `http://127.0.0.1:${site.address().port}`;
// Netscape cookie file, as yt-dlp reads it.
const jar = `# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t${Math.floor(Date.now() / 1000) + 3600}\tsession\t${SECRET}\n`;

const run = (args, cwd) => new Promise((r) => execFile(ytdlp, [...args, '--no-progress', '--no-playlist', '--fixup', 'never', '-o', 'out.%(ext)s', `${base}/watch/1`], { cwd, timeout: 60000 }, (e, so, se) => r({ code: e ? e.code ?? 1 : 0, out: so + se })));
const got = (dir) => { const f = readdirSync(dir).find((n) => n.startsWith('out.')); return f ? readFileSync(path.join(dir, f)) : null; };
const same = (b) => b && createHash('sha256').update(b).digest('hex') === createHash('sha256').update(video).digest('hex');

// 1. No login.
let d = mkdtempSync(path.join(tmpdir(), 'ytdlp-a-'));
let r = await run([], d);
check('without the login the site refuses', r.code !== 0 && !got(d), r.out.split('\n').filter((l) => /ERROR/.test(l))[0] || '');
rmSync(d, { recursive: true, force: true });

// 2. cookies.txt on disk.
d = mkdtempSync(path.join(tmpdir(), 'ytdlp-b-'));
writeFileSync(path.join(d, 'c.txt'), jar);
r = await run(['--cookies', 'c.txt'], d);
check('with a cookies.txt file the video arrives whole', r.code === 0 && same(got(d)), r.code ? r.out.slice(-300) : (same(got(d)) ? '' : 'file differs: ' + readdirSync(d).join(',')));
rmSync(d, { recursive: true, force: true });

// 3. The same over a named pipe: nothing on disk.
d = mkdtempSync(path.join(tmpdir(), 'ytdlp-c-'));
const pipe = `\\\\.\\pipe\\gamblium-ytdlp-${process.pid}-${randomBytes(4).toString('hex')}`;
let served = 0;
// Every connection may read the jar (yt-dlp may open it more than once); what yt-dlp writes back
// at exit is read and dropped. A peer that hangs up early is not an error here.
const srv = net.createServer((c) => {
  served++;
  c.on('error', () => {});
  c.on('data', () => {});
  c.end(jar);
}).listen(pipe);
await new Promise((res) => srv.on('listening', res));
r = await run(['--cookies', pipe], d);
check('over a named pipe the video arrives whole', r.code === 0 && same(got(d)), r.code ? r.out.slice(-400) : `pipe connections: ${served}`);
check('no file holds the login afterwards', !readdirSync(d).some((n) => { try { return readFileSync(path.join(d, n), 'latin1').includes(SECRET); } catch { return false; } }));
check('the cookie went only with the requests to the site', seen.filter((s) => s.url === '/media/clip.mp4' && s.ok).length >= 2);
srv.close();
rmSync(d, { recursive: true, force: true });
site.close();
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
