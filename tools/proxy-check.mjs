// The downloader, yt-dlp's arguments aside, goes out through the browser's proxy: a SOCKS5 server
// that counts, a file server on a name only that proxy can resolve.
//   node tools/proxy-check.mjs [path to gamblium-dl.exe]
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exe = path.resolve(process.argv[2] || 'target/release/gamblium-dl.exe');
const body = crypto.randomBytes(20 << 20);
let failed = 0;
const say = (ok, what, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  (${more})` : ''}`); };

const files = http.createServer((req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const a = m ? Number(m[1]) : 0;
  const b = m && m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
  res.writeHead(m ? 206 : 200, { 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${a}-${b}/${body.length}` } : {}) });
  res.end(body.subarray(a, b + 1));
});
await new Promise((r) => files.listen(0, '127.0.0.1', r));

const names = [];
const socks = net.createServer((c) => {
  c.on('error', () => {});
  c.once('data', () => {
    c.write(Buffer.from([5, 0]));
    c.once('data', (d) => {
      const type = d[3];
      names.push(type === 3 ? d.subarray(5, 5 + d[4]).toString() : `address:${[...d.subarray(4, 8)].join('.')}`);
      const up = net.connect(files.address().port, '127.0.0.1', () => { c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])); c.pipe(up).pipe(c); });
      up.on('error', () => c.destroy());
    });
  });
});
await new Promise((r) => socks.listen(0, '127.0.0.1', r));

const dir = mkdtempSync(path.join(tmpdir(), 'gamblium-proxy-'));
const run = (...args) => new Promise((r) => { const p = spawn(exe, args, { cwd: dir }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('exit', (code) => r({ code, out })); });
const proxy = `socks5://127.0.0.1:${socks.address().port}`;

const ok = await run('http://only-the-proxy-knows.invalid/file.bin', '--proxy', proxy, '--out', path.join(dir, 'file.bin'));
const got = existsSync(path.join(dir, 'file.bin')) ? readFileSync(path.join(dir, 'file.bin')) : Buffer.alloc(0);
say(ok.code === 0 && got.equals(body), 'a file arrives whole through the proxy', `${got.length} bytes, ${names.length} connections`);
say(names.length > 0 && names.every((n) => n === 'only-the-proxy-knows.invalid'), 'the name is looked up by the proxy, not here', [...new Set(names)].join(', '));

const before = names.length;
const torrent = await run('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567', '--proxy', proxy);
say(torrent.code === 2 && names.length === before, 'a torrent is refused under a proxy', torrent.out.trim().slice(0, 80));
const bad = await run('http://only-the-proxy-knows.invalid/file.bin', '--proxy', 'nonsense://x', '--out', path.join(dir, 'b.bin'));
say(bad.code === 2 && !readdirSync(dir).some((f) => f.startsWith('b.bin')), 'an unreadable proxy ends the download instead of going out directly', bad.out.trim().slice(0, 80));

rmSync(dir, { recursive: true, force: true });
files.close(); socks.close(); files.closeAllConnections();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
