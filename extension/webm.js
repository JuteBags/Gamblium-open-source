// A WebM file (VP8 video, no sound) from encoded frames: the least a player needs, with an index so
// it can jump. Pure, tested with node; watch/video.js encodes the frames.

const num = (n, size) => { const b = new Uint8Array(size); for (let i = size - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } return b; };
const uint = (n) => { let size = 1; while (n >= 256 ** size) size++; return num(n, size); };
// A size, always as 8 bytes: the first byte marks the length.
const sizeBytes = (n) => { const b = num(n, 8); b[0] = 1; return b; };
const float = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return b; };
const text = (s) => new TextEncoder().encode(s);

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const el = (id, ...body) => { const b = join(body); return join([uint(id), sizeBytes(b.length), b]); };

/** frames: [{ data: Uint8Array, ms, key }], the first one a key frame. `ms` is the whole length. */
export function webm({ width, height, frames, ms }) {
  if (!frames.length || !frames[0].key) throw new Error("a video starts with a key frame");
  const head = el(0x1a45dfa3, el(0x4286, uint(1)), el(0x42f7, uint(1)), el(0x42f2, uint(4)), el(0x42f3, uint(8)), el(0x4282, text("webm")), el(0x4287, uint(2)), el(0x4285, uint(2)));
  const info = el(0x1549a966, el(0x2ad7b1, uint(1000000)), el(0x4489, float(ms)), el(0x4d80, text("Gamblium")), el(0x5741, text("Gamblium")));
  const tracks = el(0x1654ae6b, el(0xae, el(0xd7, uint(1)), el(0x73c5, uint(1)), el(0x9c, uint(0)), el(0x83, uint(1)), el(0x86, text("V_VP8")), el(0xe0, el(0xb0, uint(width)), el(0xba, uint(height)))));
  // A cluster starts at each key frame, and before a block's 16-bit time runs out.
  const groups = [];
  for (const f of frames) {
    const g = groups[groups.length - 1];
    if (!g || f.key || f.ms - g.ms > 30000) groups.push({ ms: f.ms, key: f.key, frames: [f] });
    else g.frames.push(f);
  }
  const clusters = groups.map((g) => el(0x1f43b675, el(0xe7, uint(g.ms)), ...g.frames.map((f) => el(0xa3, new Uint8Array([0x81]), num(f.ms - g.ms, 2), new Uint8Array([f.key ? 0x80 : 0]), f.data))));
  // The index sits before the clusters; its positions are 4 bytes each, so its size is known first.
  const cues = (start) => {
    let at = start;
    const points = [];
    groups.forEach((g, i) => {
      if (g.key) points.push(el(0xbb, el(0xb3, num(g.ms, 4)), el(0xb7, el(0xf7, uint(1)), el(0xf1, num(at, 4)))));
      at += clusters[i].length;
    });
    return el(0x1c53bb6b, ...points);
  };
  const index = cues(info.length + tracks.length + cues(0).length);
  return join([head, el(0x18538067, info, tracks, index, ...clusters)]);
}
