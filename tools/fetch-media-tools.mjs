// Fetches the media saver's pinned tools (tools/media-tools.txt) into a folder and checks every
// file against its pinned SHA-256; any difference stops with an error and nothing is kept.
// Used by the release workflow (into the package's media\ folder) and by developers (into
// target\release\media, which `gamblium install` copies). Usage:
//   node tools/fetch-media-tools.mjs <folder>
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node tools/fetch-media-tools.mjs <folder>'); process.exit(2); }
const pins = Object.fromEntries(readFileSync(new URL('./media-tools.txt', import.meta.url), 'utf8').split(/\r?\n/)
  .map((l) => l.replace(/#.*/, '').trim()).filter(Boolean).map((l) => { const [k, ...v] = l.split(/\s+/); return [k, v]; }));
const files = [
  { name: 'yt-dlp.exe', url: `https://github.com/yt-dlp/yt-dlp/releases/download/${pins['yt-dlp'][0]}/yt-dlp.exe`, sha: pins['yt-dlp'][1] },
  { name: 'qjs.exe', url: `https://github.com/quickjs-ng/quickjs/releases/download/${pins.qjs[0]}/qjs-windows-x86_64.exe`, sha: pins.qjs[1] },
  { name: 'ffmpeg.exe', url: `https://raw.githubusercontent.com/JuteBags/Gamblium-open-source/${pins['media-tools-commit'][0]}/ffmpeg-${pins.ffmpeg[0]}/ffmpeg.exe`, sha: pins['ffmpeg.exe'][0] },
  { name: 'ffprobe.exe', url: `https://raw.githubusercontent.com/JuteBags/Gamblium-open-source/${pins['media-tools-commit'][0]}/ffmpeg-${pins.ffmpeg[0]}/ffprobe.exe`, sha: pins['ffprobe.exe'][0] },
];
mkdirSync(out, { recursive: true });
for (const f of files) {
  const dest = path.join(out, f.name);
  if (existsSync(dest) && createHash('sha256').update(readFileSync(dest)).digest('hex') === f.sha) { console.log(`${f.name}: already there`); continue; }
  const r = await fetch(f.url);
  if (!r.ok) throw new Error(`${f.name}: ${r.status} from ${f.url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== f.sha) { rmSync(dest, { force: true }); throw new Error(`${f.name}: SHA-256 ${got} is not the pinned ${f.sha}`); }
  writeFileSync(dest, buf);
  console.log(`${f.name}: ${buf.length} bytes, SHA-256 matches`);
}

// Licences beside the programs: ffmpeg is LGPL 2.1 (its text and where its source is from come
// from the media-tools branch), yt-dlp is under the Unlicense, QuickJS-NG under MIT.
const base = `https://raw.githubusercontent.com/JuteBags/Gamblium-open-source/${pins['media-tools-commit'][0]}/ffmpeg-${pins.ffmpeg[0]}`;
for (const [name, from] of [['ffmpeg-COPYING.LGPLv2.1.txt', 'COPYING.LGPLv2.1'], ['ffmpeg-SOURCE.txt', 'SOURCE.txt']]) {
  const r = await fetch(`${base}/${from}`);
  if (!r.ok) throw new Error(`${from}: ${r.status}`);
  writeFileSync(path.join(out, name), await r.text());
}
writeFileSync(path.join(out, 'NOTICE.txt'), [
  'Tools of Gamblium\'s media saver, at the versions pinned in tools/media-tools.txt:',
  `- yt-dlp ${pins['yt-dlp'][0]} (https://github.com/yt-dlp/yt-dlp), The Unlicense.`,
  `- FFmpeg ${pins.ffmpeg[0]}, a small build (no encoders) under the LGPL 2.1: see ffmpeg-COPYING.LGPLv2.1.txt and ffmpeg-SOURCE.txt.`,
  `- QuickJS-NG ${pins.qjs[0]} (https://github.com/quickjs-ng/quickjs), MIT licence.`,
  '',
].join('\r\n'));
console.log('licences written');
