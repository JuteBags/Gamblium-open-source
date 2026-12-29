// Open and extract text: the picture large on the left (fit, zoom, drag to move), its text on the
// right in an editable box with Copy. The text comes from the picture's own file at full size
// (background ocr-image); a drawing (SVG) is read from what this page shows (ocr-region).
import { $, send } from './page.js';

const q = new URLSearchParams(location.search);
const demo = q.has('demo');
let src = demo ? DEMO_PICTURE() : String(q.get('src') || '');

let zoom = 0; // 0: fit; otherwise the scale of the picture's own pixels
let pan = { x: 0, y: 0 };

function show() {
  if (!/^(https?:|data:image\/)/i.test(src)) {
    $('pick').hidden = false;
    $('state').textContent = 'The text shows here once there is a picture.';
    $('choose').focus();
    return;
  }
  $('pick').hidden = true;
  $('picErr').hidden = true;
  try {
    const u = new URL(src);
    $('src').textContent = u.protocol === 'data:' ? '' : u.host + (u.pathname.length > 1 ? u.pathname.replace(/^.*\//, '/…/') : '');
    $('src').title = src;
    const name = decodeURIComponent(u.pathname.split('/').pop() || '');
    if (name && u.protocol !== 'data:') document.title = `${name} · Text from a picture · Gamblium`;
  } catch {}
  const img = $('pic');
  img.addEventListener('load', () => { $('dims').textContent = `${img.naturalWidth} × ${img.naturalHeight}`; layout(); read(); }, { once: true });
  img.addEventListener('error', () => { $('picErr').hidden = false; fail('The picture could not be loaded, so its text cannot be read.', true); }, { once: true });
  img.src = src;
}

// ---- A picture of the person's own: chosen, pasted or dropped -------------------------------
// Read on this computer only, like every other picture here.
function take(file) {
  if (!file) return;
  if (!/^image\//.test(file.type)) { $('picErr').hidden = false; $('picErr').textContent = 'That is not a picture.'; return; }
  const r = new FileReader();
  r.addEventListener('load', () => { src = String(r.result); zoom = 0; document.title = `${file.name || 'Picture'} · Text from a picture · Gamblium`; show(); });
  r.readAsDataURL(file);
}
$('choose').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => take($('file').files[0]));
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f) { e.preventDefault(); take(f); } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); take(e.dataTransfer?.files?.[0]); });

// ---- Zoom and move ----------------------------------------------------------------------
function fitScale() {
  const img = $('pic'), st = $('stage');
  return Math.min(1, (st.clientWidth - 24) / img.naturalWidth, (st.clientHeight - 24) / img.naturalHeight);
}
function layout() {
  const img = $('pic');
  if (!img.naturalWidth) return;
  const k = zoom || fitScale();
  img.style.width = `${Math.round(img.naturalWidth * k)}px`;
  img.style.transform = zoom ? `translate(${pan.x}px, ${pan.y}px)` : '';
  $('zVal').textContent = zoom ? `${Math.round(k * 100)}%` : 'Fit';
  $('stage').classList.toggle('zoomed', !!zoom);
}
const setZoom = (k) => { zoom = k ? Math.min(8, Math.max(0.1, k)) : 0; if (!zoom) pan = { x: 0, y: 0 }; layout(); };
$('zIn').addEventListener('click', () => setZoom((zoom || fitScale()) * 1.25));
$('zOut').addEventListener('click', () => setZoom((zoom || fitScale()) / 1.25));
$('zVal').addEventListener('click', () => setZoom(0));
$('z100').addEventListener('click', () => setZoom(1));
$('stage').addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom((zoom || fitScale()) * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });
$('stage').addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') setZoom((zoom || fitScale()) * 1.25);
  else if (e.key === '-') setZoom((zoom || fitScale()) / 1.25);
  else if (e.key === '0') setZoom(0);
  else if (zoom && e.key.startsWith('Arrow')) { const d = 40; pan.x += e.key === 'ArrowLeft' ? d : e.key === 'ArrowRight' ? -d : 0; pan.y += e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0; layout(); }
  else return;
  e.preventDefault();
});
let drag = null;
$('stage').addEventListener('pointerdown', (e) => { if (!zoom) return; drag = { x: e.clientX - pan.x, y: e.clientY - pan.y }; $('stage').setPointerCapture(e.pointerId); });
$('stage').addEventListener('pointermove', (e) => { if (!drag) return; pan = { x: e.clientX - drag.x, y: e.clientY - drag.y }; layout(); });
for (const end of ['pointerup', 'pointercancel']) $('stage').addEventListener(end, () => { drag = null; });
addEventListener('resize', () => { if (!zoom) layout(); });

// ---- Reading --------------------------------------------------------------------------------
async function read() {
  $('state').hidden = false;
  $('state').textContent = 'Reading the text…';
  $('err').hidden = true;
  $('copy').disabled = true;
  $('again').hidden = true;
  let r = demo ? await DEMO_READ() : /^https?:/i.test(src) ? await send({ type: 'ocr-image', url: src }) : { ok: false, useScreen: true };
  if (r?.useScreen) r = await readDrawing();
  if (!r || r.ok === false) return fail(r?.error || 'The text could not be read.', true);
  const text = String(r.text || '');
  $('state').hidden = !!text.trim();
  $('state').textContent = text.trim() ? '' : 'No text found in this picture.';
  $('lang').textContent = [r.language, r.width && r.height ? `read at ${r.width} × ${r.height}` : ''].filter(Boolean).join(' · ');
  $('text').hidden = !text.trim();
  $('check').hidden = !text.trim();
  $('text').value = text;
  $('copy').disabled = !text.trim();
  $('again').hidden = false;
  if (text.trim()) $('text').focus();
}
// A drawing (SVG) cannot be decoded by the worker: drawn here on white at up to 2400 px a side
// (this page may fetch web addresses itself, so the canvas stays readable) and sent as a PNG.
async function readDrawing() {
  try {
    const blob = await (await fetch(src)).blob();
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; });
    const w0 = img.naturalWidth || 800, h0 = img.naturalHeight || 600;
    const k = Math.min(4, 2400 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    return send({ type: 'ocr-image', url: c.toDataURL('image/png') });
  } catch {
    return { ok: false, error: 'This drawing could not be read.' };
  }
}

function fail(message, canRetry) {
  $('state').hidden = true;
  $('text').hidden = true;
  $('check').hidden = true;
  $('err').hidden = false;
  $('errText').textContent = message;
  $('retry').hidden = !canRetry;
  $('copy').disabled = true;
}
$('retry').addEventListener('click', read);
$('again').addEventListener('click', read);
$('copy').addEventListener('click', async () => {
  const ok = await navigator.clipboard.writeText($('text').value).then(() => true, () => false);
  $('copy').textContent = ok ? 'Copied' : 'Copy failed';
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 1600);
});
addEventListener('keydown', (e) => { if (e.key === 'c' && (e.ctrlKey || e.metaKey) && e.shiftKey) { e.preventDefault(); $('copy').click(); } });

// ---- ?demo ---------------------------------------------------------------------------------
function DEMO_PICTURE() {
  const c = document.createElement('canvas');
  c.width = 1400; c.height = 900;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 1400, 900);
  g.fillStyle = '#1b1b1b'; g.font = '600 56px Segoe UI'; g.fillText('Release checklist', 80, 140);
  g.font = '34px Segoe UI';
  ['1. Run the tests on a fresh profile', '2. Check idle CPU after two minutes', '3. Tag v1.2.0 and push the tag'].forEach((t, i) => g.fillText(t, 80, 250 + i * 70));
  g.font = '30px Consolas'; g.fillText('git tag -a v1.2.0 -m "Gamblium 1.2.0"', 80, 560);
  return c.toDataURL('image/png');
}
async function DEMO_READ() {
  await new Promise((r) => setTimeout(r, 700));
  if (q.get('demo') === 'fail') return { ok: false, error: 'The site refused the picture (403).' };
  if (q.get('demo') === 'empty') return { ok: true, text: '', language: '' };
  return { ok: true, text: 'Release checklist\n1. Run the tests on a fresh profile\n2. Check idle CPU after two minutes\n3. Tag v1.2.0 and push the tag\ngit tag -a v1.2.0 -m "Gamblium 1.2.0"', language: 'en-US', width: 1400, height: 900 };
}

show();
