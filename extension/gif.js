// An animated GIF from RGBA frames, for `record-save` (owner, Nov 29 2026: everything Claude in
// Chrome can do, gamblium-cli does, its GIF recorder included). No library: one fixed palette of
// 6 x 7 x 6 colours (252, the rest black) with a 4 x 4 ordered dither, and the usual LZW.
// Pure functions: tested in gif.test.mjs.

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The palette: 768 bytes, index = r*42 + g*6 + b with r, b in 0..5 and g in 0..6. */
export function palette() {
  const p = new Uint8Array(768);
  for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++) {
    const i = (r * 42 + g * 6 + b) * 3;
    p[i] = Math.round((r * 255) / 5);
    p[i + 1] = Math.round((g * 255) / 6);
    p[i + 2] = Math.round((b * 255) / 5);
  }
  return p;
}

/** RGBA pixels -> palette indices, dithered. */
export function indexPixels(rgba, width, height) {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const t = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5; // -0.5 .. 0.5 of one step
      const q = (v, steps) => Math.max(0, Math.min(steps, Math.round((v * steps) / 255 + t)));
      out[p] = q(rgba[p * 4], 5) * 42 + q(rgba[p * 4 + 1], 6) * 6 + q(rgba[p * 4 + 2], 5);
    }
  }
  return out;
}

/** GIF LZW of 8-bit indices -> the data sub-blocks' content (without the min code size byte). */
export function lzw(indices) {
  const MIN = 8;
  const CLEAR = 1 << MIN;
  const END = CLEAR + 1;
  const bytes = [];
  let cur = 0;
  let nbits = 0;
  let size = MIN + 1;
  const put = (code) => {
    cur |= code << nbits;
    nbits += size;
    while (nbits >= 8) {
      bytes.push(cur & 0xff);
      cur >>>= 8;
      nbits -= 8;
    }
  };
  let dict = new Map();
  let next = END + 1;
  put(CLEAR);
  if (!indices.length) {
    put(END);
    if (nbits > 0) bytes.push(cur & 0xff);
    return Uint8Array.from(bytes);
  }
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    put(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      // The decoder widens one code later than the encoder adds the entry.
      if (next > 1 << size && size < 12) size++;
    } else {
      put(CLEAR);
      dict = new Map();
      next = END + 1;
      size = MIN + 1;
    }
    prefix = k;
  }
  put(prefix);
  put(END);
  if (nbits > 0) bytes.push(cur & 0xff);
  return Uint8Array.from(bytes);
}

/**
 * frames: [{ rgba: Uint8ClampedArray, delayCs }], all width x height. -> Uint8Array of a GIF89a
 * that loops for ever.
 */
export function encodeGif(frames, width, height) {
  const parts = [];
  const u16 = (n) => [n & 0xff, (n >> 8) & 0xff];
  parts.push(Uint8Array.from([...[..."GIF89a"].map((c) => c.charCodeAt(0)), ...u16(width), ...u16(height), 0xf7, 0, 0]));
  parts.push(palette());
  // Loop for ever (NETSCAPE2.0).
  parts.push(Uint8Array.from([0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0]));
  for (const f of frames) {
    parts.push(Uint8Array.from([0x21, 0xf9, 4, 0, ...u16(Math.max(2, Math.round(f.delayCs || 100))), 0, 0]));
    parts.push(Uint8Array.from([0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0, 8]));
    const data = lzw(indexPixels(f.rgba, width, height));
    const blocks = [];
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      blocks.push(n, ...data.subarray(i, i + n));
    }
    blocks.push(0);
    parts.push(Uint8Array.from(blocks));
  }
  parts.push(Uint8Array.from([0x3b]));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Bytes -> base64, in slices (a spread of a few MB overflows the call stack). */
export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
