// ChaCha20-Poly1305 (RFC 8439) in plain JavaScript, for the phone page of the phone drop.
// A page served over plain http on the home network is not a "secure context", so the phone's
// browser offers no crypto.subtle there; crypto.getRandomValues still works. The laptop side is
// Rust's chacha20poly1305 crate; both are checked against the RFC's own test vectors.

const rotl = (v, n) => (v << n) | (v >>> (32 - n));

function quarter(s, a, b, c, d) {
  s[a] = (s[a] + s[b]) | 0; s[d] = rotl(s[d] ^ s[a], 16);
  s[c] = (s[c] + s[d]) | 0; s[b] = rotl(s[b] ^ s[c], 12);
  s[a] = (s[a] + s[b]) | 0; s[d] = rotl(s[d] ^ s[a], 8);
  s[c] = (s[c] + s[d]) | 0; s[b] = rotl(s[b] ^ s[c], 7);
}

const le32 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);

function block(key, counter, nonce, out) {
  const s = new Int32Array(16);
  s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
  for (let i = 0; i < 8; i++) s[4 + i] = le32(key, i * 4);
  s[12] = counter;
  for (let i = 0; i < 3; i++) s[13 + i] = le32(nonce, i * 4);
  const w = s.slice();
  for (let i = 0; i < 10; i++) {
    quarter(w, 0, 4, 8, 12); quarter(w, 1, 5, 9, 13); quarter(w, 2, 6, 10, 14); quarter(w, 3, 7, 11, 15);
    quarter(w, 0, 5, 10, 15); quarter(w, 1, 6, 11, 12); quarter(w, 2, 7, 8, 13); quarter(w, 3, 4, 9, 14);
  }
  for (let i = 0; i < 16; i++) {
    const v = (w[i] + s[i]) | 0;
    out[i * 4] = v; out[i * 4 + 1] = v >>> 8; out[i * 4 + 2] = v >>> 16; out[i * 4 + 3] = v >>> 24;
  }
}

/** XORs `data` with the ChaCha20 stream starting at block `counter`. */
export function chacha20(key, nonce, counter, data) {
  const out = new Uint8Array(data.length);
  const ks = new Uint8Array(64);
  for (let off = 0; off < data.length; off += 64, counter++) {
    block(key, counter, nonce, ks);
    const n = Math.min(64, data.length - off);
    for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ ks[i];
  }
  return out;
}

// Poly1305 with 26-bit limbs (the poly1305-donna layout), BigInt-free so phones run it fast.
export function poly1305(key, msg) {
  const r0 = le32(key, 0) & 0x3ffffff, r1 = (le32(key, 3) >>> 2) & 0x3ffff03;
  const r2 = (le32(key, 6) >>> 4) & 0x3ffc0ff, r3 = (le32(key, 9) >>> 6) & 0x3f03fff;
  const r4 = (le32(key, 12) >>> 8) & 0x00fffff;
  const s1 = r1 * 5, s2 = r2 * 5, s3 = r3 * 5, s4 = r4 * 5;
  let h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0;
  const buf = new Uint8Array(17);
  for (let off = 0; off < msg.length; off += 16) {
    const n = Math.min(16, msg.length - off);
    buf.fill(0); buf.set(msg.subarray(off, off + n)); buf[n] = 1;
    const t0 = le32(buf, 0) >>> 0, t1 = le32(buf, 4) >>> 0, t2 = le32(buf, 8) >>> 0, t3 = le32(buf, 12) >>> 0;
    h0 += t0 & 0x3ffffff;
    h1 += ((t0 >>> 26) | (t1 << 6)) & 0x3ffffff;
    h2 += ((t1 >>> 20) | (t2 << 12)) & 0x3ffffff;
    h3 += ((t2 >>> 14) | (t3 << 18)) & 0x3ffffff;
    h4 += (t3 >>> 8) | (buf[16] << 24);
    // A product reaches 2^55, past what a double holds exactly, so each multiplier is split
    // into 13-bit halves and the sums carried in exact pieces.
    const hs = [h0, h1, h2, h3, h4];
    const rows = [[r0, s4, s3, s2, s1], [r1, r0, s4, s3, s2], [r2, r1, r0, s4, s3], [r3, r2, r1, r0, s4], [r4, r3, r2, r1, r0]];
    const out = [0, 0, 0, 0, 0];
    let c = 0;
    for (let k = 0; k < 5; k++) {
      let lo = 0, hi = 0;
      for (let i = 0; i < 5; i++) {
        const m = rows[k][i];
        lo += hs[i] * (m & 0x1fff);
        hi += hs[i] * Math.floor(m / 0x2000);
      }
      const hiHigh = Math.floor(hi / 0x2000);
      const low = lo + (hi - hiHigh * 0x2000) * 0x2000 + c;
      const up = Math.floor(low / 0x4000000);
      out[k] = low - up * 0x4000000;
      c = up + hiHigh;
    }
    [h0, h1, h2, h3, h4] = out;
    h0 += c * 5; c = Math.floor(h0 / 0x4000000); h0 -= c * 0x4000000; h1 += c;
  }
  // Full carry, then h mod 2^130-5.
  let c = h1 >>> 26; h1 &= 0x3ffffff; h2 += c; c = h2 >>> 26; h2 &= 0x3ffffff;
  h3 += c; c = h3 >>> 26; h3 &= 0x3ffffff; h4 += c; c = h4 >>> 26; h4 &= 0x3ffffff;
  h0 += c * 5; c = h0 >>> 26; h0 &= 0x3ffffff; h1 += c;
  let g0 = h0 + 5; c = g0 >>> 26; g0 &= 0x3ffffff;
  let g1 = h1 + c; c = g1 >>> 26; g1 &= 0x3ffffff;
  let g2 = h2 + c; c = g2 >>> 26; g2 &= 0x3ffffff;
  let g3 = h3 + c; c = g3 >>> 26; g3 &= 0x3ffffff;
  const g4 = h4 + c - (1 << 26);
  if (g4 >= 0) { h0 = g0; h1 = g1; h2 = g2; h3 = g3; h4 = g4; }
  // h + s, as four 32-bit words.
  const w0 = (h0 | (h1 << 26)) >>> 0, w1 = ((h1 >>> 6) | (h2 << 20)) >>> 0;
  const w2 = ((h2 >>> 12) | (h3 << 14)) >>> 0, w3 = ((h3 >>> 18) | (h4 << 8)) >>> 0;
  const tag = new Uint8Array(16);
  let f = w0 + (le32(key, 16) >>> 0);
  const put = (i, v) => { tag[i] = v; tag[i + 1] = v >>> 8; tag[i + 2] = v >>> 16; tag[i + 3] = v >>> 24; };
  put(0, f >>> 0); f = w1 + (le32(key, 20) >>> 0) + Math.floor(f / 2 ** 32);
  put(4, f >>> 0); f = w2 + (le32(key, 24) >>> 0) + Math.floor(f / 2 ** 32);
  put(8, f >>> 0); f = w3 + (le32(key, 28) >>> 0) + Math.floor(f / 2 ** 32);
  put(12, f >>> 0);
  return tag;
}

function macData(aad, ct) {
  const pad = (n) => (16 - (n % 16)) % 16;
  const m = new Uint8Array(aad.length + pad(aad.length) + ct.length + pad(ct.length) + 16);
  m.set(aad, 0);
  m.set(ct, aad.length + pad(aad.length));
  const dv = new DataView(m.buffer);
  dv.setUint32(m.length - 16, aad.length, true);
  dv.setUint32(m.length - 8, ct.length, true);
  return m;
}

function otk(key, nonce) {
  return chacha20(key, nonce, 0, new Uint8Array(32));
}

/** Encrypts: returns ciphertext followed by the 16-byte tag. */
export function seal(key, nonce, plain, aad = new Uint8Array(0)) {
  const ct = chacha20(key, nonce, 1, plain);
  const out = new Uint8Array(ct.length + 16);
  out.set(ct);
  out.set(poly1305(otk(key, nonce), macData(aad, ct)), ct.length);
  return out;
}

/** Decrypts ciphertext+tag; null when anything was changed. */
export function open(key, nonce, sealed, aad = new Uint8Array(0)) {
  if (sealed.length < 16) return null;
  const ct = sealed.subarray(0, sealed.length - 16);
  const tag = poly1305(otk(key, nonce), macData(aad, ct));
  let diff = 0;
  for (let i = 0; i < 16; i++) diff |= tag[i] ^ sealed[ct.length + i];
  return diff ? null : chacha20(key, nonce, 1, ct);
}
