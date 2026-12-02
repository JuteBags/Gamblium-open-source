import test from "node:test";
import assert from "node:assert/strict";
import { encodeGif, indexPixels, lzw, palette, toBase64 } from "./gif.js";

// A plain GIF LZW decoder, to prove the encoder's stream reads back as the same indices.
function unlzw(data, count) {
  const MIN = 8, CLEAR = 256, END = 257;
  let size = MIN + 1, pos = 0, bit = 0;
  const read = () => {
    let v = 0;
    for (let i = 0; i < size; i++) {
      v |= ((data[pos] >> bit) & 1) << i;
      if (++bit === 8) { bit = 0; pos++; }
    }
    return v;
  };
  let dict = [];
  const reset = () => { dict = Array.from({ length: 258 }, (_, i) => [i]); size = MIN + 1; };
  reset();
  const out = [];
  let prev = null;
  for (;;) {
    const code = read();
    if (code === CLEAR) { reset(); prev = null; continue; }
    if (code === END) break;
    let entry;
    if (code < dict.length) entry = dict[code];
    else if (code === dict.length && prev) entry = [...prev, prev[0]];
    else throw new Error("bad code " + code);
    out.push(...entry);
    if (prev) {
      dict.push([...prev, entry[0]]);
      if (dict.length === 1 << size && size < 12) size++;
    }
    prev = entry;
    if (out.length > count) break;
  }
  return out;
}

test("LZW reads back as the same indices, short, long and past the 4096-code table", () => {
  for (const n of [1, 2, 7, 300, 5000, 70000]) {
    const idx = Uint8Array.from({ length: n }, (_, i) => ((i * 7919) ^ (i >> 3)) % 251);
    assert.deepEqual(unlzw(lzw(idx), n), [...idx], `length ${n}`);
  }
  const flat = new Uint8Array(20000).fill(42);
  assert.deepEqual(unlzw(lzw(flat), flat.length), [...flat]);
});

test("pure colours keep their palette entry; the palette has 252 colours from black to white", () => {
  const p = palette();
  assert.equal(p.length, 768);
  assert.deepEqual([...p.subarray(251 * 3, 252 * 3)], [255, 255, 255]);
  const rgba = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255]);
  const idx = indexPixels(rgba, 4, 1);
  assert.equal(idx[0], 0);
  assert.equal(idx[1], 251);
  assert.equal(idx[2], 5 * 42);
  assert.equal(idx[3], 5);
});

test("a GIF: header, size, loop block, one image per frame, trailer", () => {
  const frame = (v) => ({ rgba: new Uint8ClampedArray(3 * 2 * 4).fill(v), delayCs: 50 });
  const gif = encodeGif([frame(0), frame(255)], 3, 2);
  assert.equal(String.fromCharCode(...gif.subarray(0, 6)), "GIF89a");
  assert.equal(gif[6] | (gif[7] << 8), 3);
  assert.equal(gif[8] | (gif[9] << 8), 2);
  assert.ok(String.fromCharCode(...gif).includes("NETSCAPE2.0"));
  assert.equal([...gif].filter((b, i) => b === 0x2c && gif[i - 1] === 0 && gif[i - 7] === 0xf9).length, 2);
  assert.equal(gif[gif.length - 1], 0x3b);
  assert.equal(toBase64(Uint8Array.from([71, 73, 70])), "R0lG");
});
