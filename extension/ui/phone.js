// Phone: files, text and links between this laptop and a phone on the same Wi-Fi.
// The helper serves a page for the phone (crates/gamblium/src/phone.rs) and a plain local one for
// this page: GET status, POST new, POST put/<id>/<n>. This page starts the link when it opens and
// reads status every 2 s while it is showing.
// phone.html?demo shows made-up data; ?demo=off, ?demo=nonet show the link off or unreachable.
import { $, send, el, button, say, sayFault } from './page.js';
import { faultLine } from './fault.js';

const PIECE = 1 << 20;
const SEEN_MS = 6000; // the phone asks every 2 s: seen within 6 s is connected
const q = new URLSearchParams(location.search);
const demo = q.has('demo');
const DEMO = q.get('demo') || '';

let link = null; // { laptopUrl, phoneUrl, address, port, since, qrSvg }
let items = [];
let phoneSeen = 0;
let phoneAgent = '';
let folder = '';
let timer = null;
let spot = null; // this laptop's own Wi-Fi while on: { ssid, password, phones, wifiSvg, pageSvg, address, port }
let spotPage = false; // the second code (the link) is showing, not the first (the Wi-Fi)
let showCode = false; // the code is shown again while a phone is connected
const sending = new Map(); // local id -> { name, size, sent } while a file goes up

const size = (n) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / (1 << 30)).toFixed(2)} GB`);
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const isLink = (t) => /^https?:\/\/\S+$/.test(String(t || '').trim());
const remembered = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const remember = (k) => { try { localStorage.setItem(k, '1'); } catch {} };

/** "Android · Chrome" from a User-Agent; "Your phone" when it says nothing useful. */
export function phoneName(ua) {
  const s = String(ua || '');
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : '';
  const br = /EdgA?\//.test(s) ? 'Edge' : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Firefox|FxiOS/.test(s) ? 'Firefox' : /CriOS|Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || 'Your phone';
}

// ---- The link -----------------------------------------------------------------------------

async function start() {
  setState('starting');
  const r = demo ? DEMO_START() : await send({ type: 'native', request: { type: 'phone-start' } });
  if (!r || r.ok === false || !r.laptopUrl) {
    link = null;
    return setState('error', r?.error || 'The phone link could not start.');
  }
  link = r;
  spot = null;
  if (!demo) await readSpot(); // on already, from before this page was opened again
  drawJoin();
  await poll();
}

// ---- This laptop's own Wi-Fi ----------------------------------------------------------------
const spotUrl = (what = '') => `${link.laptopUrl}hotspot${what}`;
async function readSpot() {
  const v = demo ? spot : await fetch(spotUrl(), { cache: 'no-store' }).then((r) => r.json(), () => null);
  const was = spot;
  spot = v?.on && (v.ours || spot) ? v : null; // a hotspot the person runs for something else is left out of it
  if (!spot) spotPage = false;
  else if (spot.phones > 0 && !(was?.phones > 0)) spotPage = true; // joined: on to the link by itself
  if (!!was !== !!spot || (spot && !was?.phones !== !spot.phones)) drawJoin();
}
$('spotBtn').addEventListener('click', async () => {
  const on = !spot;
  $('spotErr').hidden = true;
  $('spotBtn').disabled = true;
  $('spotBtn').textContent = on ? 'Making a Wi-Fi…' : 'Turning it off…';
  try {
    if (demo) spot = on ? DEMO_SPOT() : null;
    else {
      const r = await fetch(spotUrl(on ? '/on' : '/off'), { method: 'POST' });
      const v = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(v.error || 'Windows could not start the hotspot.');
      spot = v.on ? v : null;
    }
    spotPage = !!spot && spot.phones > 0;
  } catch (e) {
    $('spotErr').textContent = faultLine(e, 'The phone link could not start.');
    $('spotErr').hidden = false;
  }
  $('spotBtn').disabled = false;
  drawJoin();
  setState(state);
});
$('nextCode').addEventListener('click', () => { spotPage = !spotPage; drawJoin(); });

/** The join card: the link's code; with our own Wi-Fi on, first the code to join it. */
function drawJoin() {
  const first = spot && !spotPage;
  $('joinTitle').textContent = !spot ? 'Connect your phone' : first ? "1 of 2: join this laptop's Wi-Fi" : '2 of 2: open the link';
  $('stepTwo').textContent = first ? 'Tap Join. If the phone says there is no internet, stay connected.' : 'Open the link it shows. No app is needed.';
  if (!spot && !link.qrSvg) $('qr').replaceChildren(el('p', { className: 'hint', textContent: 'This laptop is on no network a phone can join. Make one with the button below.' }));
  else drawCode(!spot ? link.qrSvg : first ? spot.wifiSvg : spot.pageSvg);
  const at = spot || link;
  $('addr').textContent = first || !at.address ? '' : `${at.address}:${at.port}`;
  $('ssid').textContent = spot?.ssid || '';
  $('spotPw').textContent = spot?.password || '';
  $('nextCode').textContent = first ? 'Next code' : 'Wi-Fi code';
  $('spotBtn').textContent = spot ? "Turn off this laptop's Wi-Fi" : 'No shared Wi-Fi?';
  $('spotHint').textContent = spot ? 'It also turns off by itself when the phone link ends.' : 'This laptop can make its own. Files go straight between the two.';
}

// Windows' own question comes up; its answer is the person's.
$('fixFirewall').addEventListener('click', async () => {
  const b = $('fixFirewall');
  b.disabled = true;
  const r = demo ? { allowed: true } : await send({ type: 'native', request: { type: 'phone-firewall' } });
  b.disabled = false;
  $('fixSaid').hidden = false;
  $('fixSaid').textContent = r?.allowed ? 'Phones can reach this laptop now. Scan the code again.' : faultLine(r, 'Windows Firewall could not be changed.');
});

// The helper draws the code; it is read as an SVG document and only its drawing is kept.
function drawCode(svgText) {
  const box = $('qr');
  box.replaceChildren();
  const doc = new DOMParser().parseFromString(String(svgText || ''), 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName !== 'svg' || doc.querySelector('parsererror')) return box.append(el('p', { className: 'hint', textContent: 'The code could not be drawn. Use New code.' }));
  for (const bad of svg.querySelectorAll('script, foreignObject, a, use, image')) bad.remove();
  for (const n of [svg, ...svg.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /href$/i.test(a.name)) n.removeAttribute(a.name);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code: scan it with your phone');
  box.append(document.importNode(svg, true));
}

async function poll() {
  clearTimeout(timer);
  if (!link) return;
  let v = null;
  try {
    v = demo ? DEMO_STATUS() : await (await fetch(`${link.laptopUrl}status`, { cache: 'no-store' })).json();
  } catch {
    v = null;
  }
  if (!v || !Array.isArray(v.items)) {
    // The helper ends the link after 30 minutes with no requests.
    link = null;
    return setState('off');
  }
  items = v.items;
  phoneSeen = v.phoneSeen || 0;
  phoneAgent = v.phoneAgent || '';
  folder = v.folder || '';
  if (phoneSeen) remember('gamblium.phone.seen');
  if (spot) await readSpot();
  setState(Date.now() - phoneSeen < SEEN_MS ? 'connected' : 'waiting');
  render();
  if (!document.hidden) timer = setTimeout(poll, 2000);
}

let waitingSince = 0;
let state = 'starting';
function setState(now, error = '') {
  state = now;
  if (state !== 'waiting') waitingSince = 0;
  else waitingSince ||= Date.now();
  $('stuck').hidden = !(state === 'waiting' && (Date.now() - waitingSince > 30000 || DEMO === 'stuck'));
  const word = { starting: 'Starting…', waiting: 'Waiting for your phone', connected: `${phoneName(phoneAgent)} connected`, off: 'The phone link is off', error: 'Not connected' }[state];
  $('pword').textContent = word;
  $('pstate').querySelector('.status').dataset.state = state === 'connected' ? 'on' : state === 'waiting' || state === 'starting' ? 'wait' : 'off';
  const connected = state === 'connected';
  $('join').hidden = connected && !showCode;
  $('joined').hidden = !connected;
  $('agent').textContent = phoneName(phoneAgent);
  $('seen').textContent = connected ? `Seen ${clock(phoneSeen)}. Leave this page open while you send; the link turns off by itself after 30 minutes unused.` : '';
  $('showCode').textContent = showCode ? 'Hide the code' : 'Show the code again';
  $('stopBtn').hidden = !(state === 'connected' || state === 'waiting');
  const live = state === 'connected' || state === 'waiting';
  $('qr').hidden = !live;
  $('qr').parentElement.querySelector('.steps').hidden = !live;
  $('addr').parentElement.hidden = !live;
  $('wifi').hidden = !live || !!spot;
  $('spot').hidden = !live;
  $('spotJoin').hidden = !live || !spot || spotPage;
  $('nextCode').hidden = !live || !spot;
  $('newCode').hidden = !live || !!spot;
  $('firewall').hidden = !live || !!spot || !$('stuck').hidden || remembered('gamblium.phone.seen');
  $('joinErr').hidden = live || state === 'starting';
  $('joinErrText').textContent = state === 'off' ? 'The phone link is off.' : error;
  $('startBtn').textContent = state === 'off' ? 'Turn it on' : 'Try again';
  for (const b of [$('sendBtn'), $('pickBtn'), $('clipBtn')]) b.disabled = !live;
}

// ---- The list -----------------------------------------------------------------------------

function render() {
  const local = [...sending.entries()].map(([id, s]) => ({ id, dir: 'out', kind: 'file', name: s.name, size: s.size, got: s.sent, done: false, at: s.at, local: true }));
  const all = [...local, ...items.filter((i) => !local.some((l) => l.serverId === i.id))];
  $('none').hidden = all.length > 0;
  $('count').textContent = all.length ? String(all.length) : '';
  $('folder').hidden = !folder || !items.some((i) => i.dir === 'in' && i.kind === 'file');
  $('folder').textContent = folder ? `Files from your phone are saved in ${folder}` : '';
  $('list').replaceChildren(...all.map(row));
}

function row(it) {
  const toPhone = it.dir === 'out';
  const text = it.kind === 'text';
  const pct = it.size ? Math.min(100, Math.round(((it.got || 0) / it.size) * 100)) : 0;
  const meta = [toPhone ? 'To phone' : 'From phone', text ? (isLink(it.text) ? 'Link' : 'Text') : size(it.size || 0), clock(it.at || Date.now())];
  if (!it.done) meta.push(toPhone ? (it.local ? `sending ${pct}%` : 'waiting for the phone') : `receiving ${pct}%`);
  const acts = [];
  if (!toPhone && it.done && text) acts.push(isLink(it.text) ? button('Open', () => chrome.tabs.create({ url: it.text.trim() })) : button('Copy', (e) => copy(it.text, e.currentTarget)));
  if (!toPhone && it.done && !text && it.path) acts.push(button('Show in folder', () => (demo ? say($('said'), '', `Would show ${it.path}`) : send({ type: 'native', request: { type: 'open-folder', path: it.path } }))));
  const li = el('li', { className: 'prow' }, [
    el('span', { className: `arrow ${toPhone ? 'up' : 'down'}`, ariaHidden: 'true', textContent: toPhone ? '↗' : '↙' }),
    el('div', { className: 'pmain' }, [
      el('p', { className: 'pname', textContent: text ? firstLine(it.text) : it.name, title: text ? it.text : it.name }),
      el('p', { className: 'pmeta num' }, meta.map((m) => el('span', { textContent: m }))),
      ...(!it.done && it.size ? [el('div', { className: 'pbar', role: 'progressbar', ariaValueNow: String(pct), ariaValueMin: '0', ariaValueMax: '100', ariaLabel: `${it.name}: ${pct}%` }, [el('i', { style: `width:${pct}%` })])] : []),
    ]),
    el('div', { className: 'sacts' }, acts),
  ]);
  if (!it.done) li.dataset.busy = '';
  return li;
}

const firstLine = (t) => { const s = String(t || '').trim().split(/\r?\n/)[0]; return s.length > 140 ? `${s.slice(0, 140)}…` : s; };

async function copy(text, btn) {
  const ok = await navigator.clipboard.writeText(text).then(() => true, () => false);
  btn.textContent = ok ? 'Copied' : 'Copy failed';
  setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
}

// ---- Sending ------------------------------------------------------------------------------

async function post(path, body, type = 'application/json') {
  if (demo) return DEMO_POST(path, body);
  const r = await fetch(`${link.laptopUrl}${path}`, { method: 'POST', body, headers: { 'Content-Type': type } });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.error || `the helper answered ${r.status}`);
  return v;
}

async function sendText(text) {
  const t = String(text || '').trim();
  if (!t) return;
  try {
    await post('new', JSON.stringify({ kind: 'text', text: t }));
    say($('said'), 'ok', isLink(t) ? 'Link sent. Your phone shows it with an Open button.' : 'Text sent. Your phone shows it with a Copy button.');
    await poll();
    return true;
  } catch (e) {
    sayFault($('said'), e, "Couldn't send it to your phone. Check that the phone page is still open, then try again.");
    return false;
  }
}

async function sendFiles(files) {
  if (!link) return say($('said'), 'bad', 'Turn the phone link on first.');
  for (const f of files) {
    const local = `local-${Math.random().toString(36).slice(2)}`;
    sending.set(local, { name: f.name, size: f.size, sent: 0, at: Date.now() });
    render();
    try {
      const { id } = await post('new', JSON.stringify({ kind: 'file', name: f.name, size: f.size }));
      const pieces = Math.max(1, Math.ceil(f.size / PIECE));
      for (let n = 0; n < pieces; n += 1) {
        const part = f.slice(n * PIECE, (n + 1) * PIECE);
        await post(`put/${id}/${n}`, part, 'application/octet-stream');
        sending.get(local).sent = Math.min(f.size, (n + 1) * PIECE);
        render();
      }
      say($('said'), 'ok', `${f.name} is ready on your phone: it shows a Save button.`);
    } catch (e) {
      sayFault($('said'), e, `${f.name} didn't send. Check that the phone page is still open, then try again.`);
    }
    sending.delete(local);
    await poll();
  }
}

$('textForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await sendText($('text').value)) $('text').value = '';
});
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('textForm').requestSubmit(); });
$('pickBtn').addEventListener('click', () => $('files').click());
$('files').addEventListener('change', () => { const f = [...$('files').files]; $('files').value = ''; sendFiles(f); });
$('clipBtn').addEventListener('click', async () => {
  const t = await navigator.clipboard.readText().catch(() => null);
  if (t == null) return say($('said'), 'bad', 'The clipboard could not be read. Paste into the box instead.');
  if (!t.trim()) return say($('said'), '', 'The clipboard is empty.');
  sendText(t);
});
$('startBtn').addEventListener('click', start);
$('newCode').addEventListener('click', async () => {
  if (!demo) await send({ type: 'native', request: { type: 'phone-stop' } });
  start();
});
$('stopBtn').addEventListener('click', async () => {
  if (!demo) await send({ type: 'native', request: { type: 'phone-stop' } });
  link = null;
  spot = null;
  clearTimeout(timer);
  setState('off');
});
$('showCode').addEventListener('click', () => { showCode = !showCode; setState('connected'); });

// The whole page takes a dropped file; the veil shows only while something is dragged over it.
let depth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; depth += 1; $('veil').hidden = false; });
addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('veil').hidden = true; });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  $('veil').hidden = true;
  sendFiles([...e.dataTransfer.files]);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && link) poll(); });

// ---- Made-up data for ?demo ----------------------------------------------------------------

const T = Date.now();
let demoItems = [
  { id: 'a1', dir: 'in', kind: 'file', name: 'IMG_20261218_142233.jpg', size: 3_412_118, got: 3_412_118, done: true, at: T - 4 * 60000, pieces: 4, path: 'C:\\Users\\you\\Downloads\\Gamblium phone\\IMG_20261218_142233.jpg' },
  { id: 'a2', dir: 'in', kind: 'text', name: '', size: 48, got: 48, done: true, at: T - 6 * 60000, pieces: 1, text: 'https://maps.app.goo.gl/x8Qe2 meeting point' },
  { id: 'a3', dir: 'in', kind: 'text', name: '', size: 33, got: 33, done: true, at: T - 7 * 60000, pieces: 1, text: 'https://example.com/tickets/4471' },
  { id: 'a4', dir: 'out', kind: 'file', name: 'boarding-pass.pdf', size: 214_330, got: 214_330, done: true, at: T - 9 * 60000, pieces: 1 },
  { id: 'a5', dir: 'in', kind: 'file', name: 'VID_20261218_1419.mp4', size: 48_220_001, got: 21_000_000, done: false, at: T - 30000, pieces: 46 },
];
function DEMO_START() {
  if (DEMO === 'nonet') return { ok: false, error: "This computer isn't on a home or office network a phone can reach. Join a Wi-Fi network and try again." };
  const cells = [];
  for (let y = 0; y < 25; y += 1) for (let x = 0; x < 25; x += 1) if (((x * 7 + y * 13 + x * y) % 5 < 2) || ((x < 7 || x > 17) && (y < 7 || (x < 7 && y > 17)) && (x % 6 === 0 || y % 6 === 0 || x === 18 || x === 24 || y === 18 || y === 24))) cells.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`);
  return { laptopUrl: 'http://127.0.0.1:0/', phoneUrl: 'http://192.168.1.23:52114/p', address: '192.168.1.23', port: 52114, since: T, qrSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 29 29" width="220" height="220"><rect x="-2" y="-2" width="29" height="29" fill="#fff"/><g fill="#111">${cells.join('')}</g></svg>` };
}
const DEMO_SPOT = () => ({ on: true, ours: true, ssid: 'LAPTOP 4821', password: '7h2K9p4m', phones: 0, address: '192.168.137.1', port: 52114, wifiSvg: link.qrSvg, pageSvg: link.qrSvg });
function DEMO_STATUS() {
  if (DEMO === 'off') return null;
  const connected = DEMO !== 'waiting' && DEMO !== 'stuck';
  return { items: DEMO === 'empty' || DEMO === 'waiting' || DEMO === 'stuck' ? [] : demoItems, phoneSeen: connected ? Date.now() - 1000 : 0, phoneAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36', folder: 'C:\\Users\\you\\Downloads\\Gamblium phone' };
}
async function DEMO_POST(path, body) {
  await new Promise((r) => setTimeout(r, 250));
  if (path === 'new') {
    const v = JSON.parse(body);
    const id = Math.random().toString(36).slice(2, 8);
    demoItems = [{ id, dir: 'out', kind: v.kind, name: v.name || '', size: v.size ?? v.text.length, got: v.size ?? v.text.length, done: true, at: Date.now(), pieces: 1, text: v.text }, ...demoItems];
    return { id };
  }
  return { done: true };
}

start();
