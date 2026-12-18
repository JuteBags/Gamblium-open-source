// The phone's side of the phone drop (crates/gamblium/src/phone.rs). Served by the laptop over
// plain http on the home network; the key comes from the QR code's #fragment, which the browser
// never sends, and everything to and from the laptop is sealed with it (aead.js).
import { seal, open } from './aead.js';

const PIECE = 1 << 20;
const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const dec = new TextDecoder();

const keyHex = location.hash.slice(1);
const key = /^[0-9a-f]{64}$/.test(keyHex) ? Uint8Array.from(keyHex.match(/../g).map((b) => parseInt(b, 16))) : null;

function sealed(aad, bytes) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const box = seal(key, nonce, bytes, enc.encode(aad));
  const out = new Uint8Array(12 + box.length);
  out.set(nonce); out.set(box, 12);
  return out;
}

function opened(aad, bytes) {
  return open(key, bytes.subarray(0, 12), bytes.subarray(12), enc.encode(aad));
}

function size(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1 << 20) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1 << 30) return `${(n / (1 << 20)).toFixed(1)} MB`;
  return `${(n / (1 << 30)).toFixed(2)} GB`;
}

function say(msg) { $('error').textContent = msg; $('error').hidden = !msg; }

function online(ok, text) {
  $('dot').classList.toggle('off', !ok);
  $('state').textContent = text;
}

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.error || `error ${r.status}`);
  return v;
}

async function sendFile(file, row) {
  const { id } = await post('new', sealed('new', enc.encode(JSON.stringify({ kind: 'file', name: file.name, size: file.size }))));
  const pieces = Math.max(1, Math.ceil(file.size / PIECE));
  for (let n = 0; n < pieces && file.size > 0; n++) {
    const part = new Uint8Array(await file.slice(n * PIECE, (n + 1) * PIECE).arrayBuffer());
    await post(`up/${id}/${n}`, sealed(`${id}:${n}`, part));
    row.value = (n + 1) / pieces;
  }
}

async function sendText(text) {
  await post('new', sealed('new', enc.encode(JSON.stringify({ kind: 'text', text }))));
}

const shown = new Map(); // id -> object URL of a fetched file

async function fetchFile(item, btn) {
  if (shown.has(item.id)) return save(item, shown.get(item.id));
  btn.disabled = true;
  const parts = [];
  for (let n = 0; n < item.pieces; n++) {
    btn.textContent = `${Math.round((n / item.pieces) * 100)}%`;
    const r = await fetch(`get/${item.id}/${n}`);
    if (!r.ok) throw new Error('the laptop no longer has this file');
    const plain = opened(`${item.id}:${n}`, new Uint8Array(await r.arrayBuffer()));
    if (!plain) throw new Error('a piece did not open: wrong key?');
    parts.push(plain);
  }
  const url = URL.createObjectURL(new Blob(parts));
  shown.set(item.id, url);
  btn.disabled = false;
  btn.textContent = 'Save';
  save(item, url);
}

function save(item, url) {
  const a = document.createElement('a');
  a.href = url; a.download = item.name || 'file';
  document.body.append(a); a.click(); a.remove();
}

function copyText(text, btn) {
  // No navigator.clipboard on plain http: try the old copy command; if the phone refuses, show the
  // text selected under its row so the phone's own Copy appears (no dialog).
  const t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', '');
  t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.append(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  t.remove();
  btn.textContent = ok ? 'Copied' : 'Select';
  if (ok) return;
  const what = btn.parentElement.querySelector('.what');
  let box = what.querySelector('.copybox');
  if (!box) {
    box = document.createElement('textarea');
    box.className = 'copybox'; box.readOnly = true; box.rows = 3; box.value = text;
    box.setAttribute('aria-label', 'The text, selected: use your phone\'s Copy');
    what.append(box);
  }
  box.focus(); box.select();
}

let lastList = '';
function render(items) {
  const key = JSON.stringify(items.map((i) => [i.id, i.got]));
  if (key === lastList) return;
  lastList = key;
  const ul = $('list');
  ul.textContent = '';
  if (!items.length) {
    const li = document.createElement('li'); li.className = 'empty';
    li.textContent = 'Nothing yet. What you send from the laptop shows up here.';
    ul.append(li);
    return;
  }
  for (const it of items) {
    const li = document.createElement('li');
    const arrow = document.createElement('span'); arrow.className = 'arrow';
    arrow.textContent = it.dir === 'out' ? '↓' : '↑';
    arrow.title = it.dir === 'out' ? 'From the laptop' : 'Sent to the laptop';
    const what = document.createElement('div'); what.className = 'what';
    const name = document.createElement('div'); name.className = 'name';
    name.textContent = it.kind === 'text' ? it.text : it.name;
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = `${it.kind === 'text' ? 'Text' : size(it.size)} · ${new Date(it.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${it.done ? '' : ' · sending…'}`;
    what.append(name, meta);
    li.append(arrow, what);
    if (it.dir === 'out' && it.done) {
      const b = document.createElement('button');
      if (it.kind === 'text') {
        const isLink = /^https?:\/\/\S+$/.test(it.text.trim());
        b.textContent = isLink ? 'Open' : 'Copy';
        b.onclick = () => (isLink ? window.open(it.text.trim(), '_blank', 'noopener') : copyText(it.text, b));
      } else {
        b.textContent = 'Save';
        b.onclick = () => fetchFile(it, b).catch((e) => { b.disabled = false; b.textContent = 'Save'; say(e.message); });
      }
      li.append(b);
    }
    ul.append(li);
  }
}

async function poll() {
  try {
    const r = await fetch('list', { cache: 'no-store' });
    if (r.status === 404) { online(false, 'expired'); say('This code has expired. Scan the new one on your laptop.'); return; }
    const plain = opened('list', new Uint8Array(await r.arrayBuffer()));
    if (!plain) { online(false, 'wrong code'); say('This page could not unlock the link. Scan the code again.'); return; }
    const v = JSON.parse(dec.decode(plain));
    $('laptop').textContent = v.laptop || 'Gamblium';
    online(true, 'connected');
    render(v.items || []);
  } catch {
    online(false, 'not reachable');
  }
  setTimeout(poll, 2000);
}

if (!key) {
  online(false, 'no key');
  say('This page needs the whole address from the QR code. Scan it again on your laptop.');
} else {
  $('pick').onclick = () => $('files').click();
  $('files').onchange = async () => {
    say('');
    for (const f of $('files').files) {
      const bar = document.createElement('progress'); bar.max = 1; bar.value = 0;
      $('pick').after(bar);
      try { await sendFile(f, bar); } catch (e) { say(`${f.name}: ${e.message}`); }
      bar.remove();
    }
    $('files').value = '';
    lastList = '';
  };
  $('sendText').onclick = async () => {
    const t = $('text').value.trim();
    if (!t) return;
    say('');
    try { await sendText(t); $('text').value = ''; lastList = ''; } catch (e) { say(e.message); }
  };
  poll();
}
