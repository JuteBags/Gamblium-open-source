import test from 'node:test';
import assert from 'node:assert/strict';
import { chacha20, poly1305, seal, open } from './aead.js';

const hex = (s) => Uint8Array.from(s.replace(/\s+/g, '').match(/../g).map((b) => parseInt(b, 16)));
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

test('poly1305: RFC 8439 2.5.2', () => {
  const key = hex('85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b');
  const msg = new TextEncoder().encode('Cryptographic Forum Research Group');
  assert.equal(toHex(poly1305(key, msg)), 'a8061dc1305136c6c22b8baf0c0127a9');
});

test('chacha20: RFC 8439 2.4.2', () => {
  const key = hex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
  const nonce = hex('000000000000004a00000000');
  const plain = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
  const ct = chacha20(key, nonce, 1, plain);
  assert.equal(toHex(ct.subarray(0, 16)), '6e2e359a2568f98041ba0728dd0d6981');
  assert.equal(toHex(ct.subarray(ct.length - 2)), '874d');
});

test('aead: RFC 8439 2.8.2', () => {
  const key = hex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
  const nonce = hex('070000004041424344454647');
  const aad = hex('50515253c0c1c2c3c4c5c6c7');
  const plain = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
  const out = seal(key, nonce, plain, aad);
  assert.equal(toHex(out.subarray(out.length - 16)), '1ae10b594f09e26a7e902ecbd0600691');
  assert.equal(toHex(out.subarray(0, 8)), 'd31a8d34648e60db');
  assert.deepEqual(open(key, nonce, out, aad), plain);
  const bad = out.slice(); bad[3] ^= 1;
  assert.equal(open(key, nonce, bad, aad), null);
});

test('poly1305: carries hold with all-ones input and big key (no float rounding)', () => {
  const key = new Uint8Array(32).fill(0xff);
  const msg = new Uint8Array(4096).fill(0xff);
  // Reference by BigInt.
  const le = (b) => b.reduceRight((a, x) => (a << 8n) | BigInt(x), 0n);
  const p = (1n << 130n) - 5n;
  const r = le(key.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn;
  const s = le(key.subarray(16));
  let h = 0n;
  for (let i = 0; i < msg.length; i += 16) h = ((h + le(msg.subarray(i, i + 16)) + (1n << 128n)) * r) % p;
  let t = (h + s) & ((1n << 128n) - 1n);
  const want = new Uint8Array(16);
  for (let i = 0; i < 16; i++) { want[i] = Number(t & 0xffn); t >>= 8n; }
  assert.deepEqual(poly1305(key, msg), want);
});
