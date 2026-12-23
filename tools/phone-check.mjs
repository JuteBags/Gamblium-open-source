// Phone drop end to end without a phone (crates/gamblium/src/phone.rs): this script plays the
// phone over the LAN address with the phone page's own sealing (extension/phone/aead.js) and the
// laptop page over 127.0.0.1. Usage: node tools/phone-check.mjs [gamblium.exe]
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { seal, open } from '../extension/phone/aead.js';

const exe = process.argv[2] || 'target/release/gamblium.exe';
const link = JSON.parse(execFileSync(exe, ['phone', 'start'], { encoding: 'utf8' }));
const [phoneBase, keyHex] = link.phoneUrl.split('#');
const key = Uint8Array.from(keyHex.match(/../g).map((b) => parseInt(b, 16)));
const enc = new TextEncoder();
const PIECE = 1 << 20;
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); };

const sealed = (aad, bytes) => {
  const nonce = randomBytes(12);
  const box = seal(key, nonce, bytes, enc.encode(aad));
  return Buffer.concat([nonce, box]);
};
const opened = (aad, b) => open(key, b.subarray(0, 12), b.subarray(12), enc.encode(aad));
const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body }); return { status: r.status, v: await r.json().catch(() => ({})) }; };

// The page and its scripts are served.
const page = await fetch(phoneBase);
check('phone page served', page.ok && (await page.text()).includes('phone.js'));
check('wrong token refused', (await fetch(phoneBase.replace(/\/p\/[0-9a-f]+\//, '/p/00000000000000000000000000000000/'))).status === 404);

// Laptop paths answer this computer only: from the LAN address they are refused.
const lanLaptop = link.laptopUrl.replace('127.0.0.1', link.address);
check('laptop paths refused from the network', (await fetch(`${lanLaptop}status`)).status === 403);

// This laptop's own Wi-Fi: only its state is read here. Switching it on is for a person, with a phone.
const spot = await (await fetch(`${link.laptopUrl}hotspot`)).json();
check('the hotspot state can be read', spot.on === false || (typeof spot.ssid === 'string' && /<svg/.test(spot.wifiSvg) && /<svg/.test(spot.pageSvg)), JSON.stringify({ on: spot.on }));
check('and is refused from the network', (await fetch(`${lanLaptop}hotspot`)).status === 403 && (await fetch(`${lanLaptop}hotspot/on`, { method: 'POST' })).status === 403);

// Phone -> laptop: a 2.5 MiB file in three sealed pieces.
const data = randomBytes(2.5 * PIECE);
const name = `phone-check ${Date.now()}.bin`;
const t0 = Date.now();
const made = await post(`${phoneBase}new`, sealed('new', enc.encode(JSON.stringify({ kind: 'file', name, size: data.length }))));
check('phone file announced', made.status === 200 && made.v.id, JSON.stringify(made.v));
const id = made.v.id;
// A piece sealed for another place is refused.
check('piece in the wrong place refused', (await post(`${phoneBase}up/${id}/0`, sealed(`${id}:1`, data.subarray(0, PIECE)))).status === 400);
for (let n = 0; n * PIECE < data.length; n++) await post(`${phoneBase}up/${id}/${n}`, sealed(`${id}:${n}`, data.subarray(n * PIECE, (n + 1) * PIECE)));
const st = await (await fetch(`${link.laptopUrl}status`)).json();
const got = st.items.find((i) => i.id === id);
check('laptop sees it whole', got?.done, `${Date.now() - t0} ms`);
const saved = readFileSync(got.path);
check('file on disk is identical', createHash('sha256').update(saved).digest('hex') === createHash('sha256').update(data).digest('hex'), got.path);
rmSync(got.path);

// Laptop -> phone: text and a file.
await post(`${link.laptopUrl}new`, JSON.stringify({ kind: 'text', text: 'https://example.com/from-laptop' }));
const out = randomBytes(PIECE + 1234);
const o = await post(`${link.laptopUrl}new`, JSON.stringify({ kind: 'file', name: 'to phone.bin', size: out.length }));
await post(`${link.laptopUrl}put/${o.v.id}/0`, out.subarray(0, PIECE));
await post(`${link.laptopUrl}put/${o.v.id}/1`, out.subarray(PIECE));
const listRaw = Buffer.from(await (await fetch(`${phoneBase}list`)).arrayBuffer());
check('list is sealed (no plain names on the wire)', !listRaw.toString('latin1').includes('to phone.bin'));
const list = JSON.parse(new TextDecoder().decode(opened('list', listRaw)));
check('phone sees the text', list.items.some((i) => i.kind === 'text' && i.text === 'https://example.com/from-laptop'));
const item = list.items.find((i) => i.id === o.v.id);
const parts = [];
for (let n = 0; n < item.pieces; n++) parts.push(opened(`${item.id}:${n}`, Buffer.from(await (await fetch(`${phoneBase}get/${item.id}/${n}`)).arrayBuffer())));
check('phone gets the file intact', Buffer.compare(Buffer.concat(parts), out) === 0);
check('phone side holds no paths', !JSON.stringify(list).includes('path'));

execFileSync(exe, ['phone', 'stop']);
await new Promise((r) => setTimeout(r, 300));
check('stopped', JSON.parse(execFileSync(exe, ['phone', 'status'], { encoding: 'utf8' })).state === 'off');
console.log(`${pass} of ${pass + fail}`);
process.exit(fail ? 1 : 0);
