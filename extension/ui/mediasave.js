// The video saver's choice sheet. Asks the worker in this order (backend: media-saver):
//   media-login-state {url} -> {site, signedIn, always}: ask "this once / always" only when the
//     browser is signed in to the site and the person has not said "always" yet;
//   media-info {url, login?} -> {title, site, duration, thumbnail, isLive, qualities, audio, music};
//   media-get {url, quality, lyrics, login?} -> {download}: a row on the Downloads page.
// It sits in a frame over the page; the frame's host (content/menu.js) closes on our message.
import { pickClicked, looksOther } from '../mediapick.js';
const q = new URLSearchParams(location.search);
const DEMO = q.get('demo');
const url = String(q.get('url') || (DEMO !== null ? 'https://www.youtube.com/watch?v=demo' : ''));
const $ = (id) => document.getElementById(id);
let login; // undefined (the site's "always" decides), "once" or "always"
let info = null;
let slowTimer = null;
let other = false; // the one video found is plainly not the one clicked
const clicked = { keys: (q.get('k') || '').split(',').filter(Boolean), duration: Number(q.get('d')) || 0 };

// The ticket our right-click menu got for this tab and address (background media-ticket).
const TICKET = String(q.get('t') || '');
const ask = (msg) => (DEMO !== null ? demo(msg) : chrome.runtime.sendMessage({ ...msg, ticket: TICKET }).catch((e) => ({ ok: false, error: String(e?.message || e) })));

function show(id) {
  for (const p of document.querySelectorAll('.pane')) p.hidden = p.id !== id;
  size();
}
// The frame grows to fit what is shown.
function size() {
  requestAnimationFrame(() => parent.postMessage({ type: 'gamblium-media-size', height: Math.ceil($('sheet').getBoundingClientRect().height) }, '*'));
}
function close() {
  parent.postMessage({ type: 'gamblium-media-close' }, '*');
  if (parent === window) window.close();
}

const mb = (n) => (n == null ? '' : n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${Math.round(n / (1 << 20))} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const time = (s) => { if (!s) return ''; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };

async function start() {
  if (!/^https?:/i.test(url)) return fail('There is no video address to save.', false);
  show('reading');
  const st = await ask({ type: 'media-login-state', url });
  if (st?.ok !== false && st?.signedIn && !st.always) {
    $('askLine').textContent = `Use your ${st.site} sign-in for this save?`;
    $('askAlways').textContent = `Always for ${st.site}`;
    $('askAlways').hidden = !!st.private; // a private window keeps nothing
    show('ask');
    $('askOnce').focus();
    return;
  }
  read();
}

async function read() {
  show('reading');
  clearTimeout(slowTimer);
  $('slow').hidden = true;
  slowTimer = setTimeout(() => { $('slow').hidden = false; size(); }, 5000);
  const r = await ask({ type: 'media-info', url, ...(login ? { login } : {}) });
  clearTimeout(slowTimer);
  if (!r || r.ok === false) return fail(r?.error || 'The video could not be read.', true);
  info = r;
  if (r.items) {
    // Opens on the video that was right-clicked. Not told apart: nothing is chosen for the person.
    const at = pickClicked(r.items, clicked);
    $('which').replaceChildren(...(at === null ? [Object.assign(new Option('Choose one', '', true, true), { disabled: true })] : []),
      ...r.items.map((v, i) => new Option([`${i + 1} of ${r.items.length}`, time(v.duration)].filter(Boolean).join(' · '), String(i), false, i === at)));
    info = at === null ? null : r.items[at];
  }
  other = !r.items && q.get('p') === '1' && looksOther(r, clicked);
  $('whichRow').hidden = !r.items;
  $('which').onchange = () => { info = r.items[Number($('which').value)]; choices(); $('which').focus(); };
  if (info) choices();
  else unsure(r);
}

// Several videos and no way to tell which was clicked: the person says.
function unsure(r) {
  $('title').textContent = `This post has ${r.items.length} videos`;
  $('meta').textContent = 'Choose the one to save.';
  $('thumb').hidden = $('live').hidden = $('lyricsRow').hidden = $('big').hidden = true;
  $('opts').replaceChildren();
  $('save').disabled = true;
  show('choose');
  $('which').focus();
}

function choices() {
  const r = info;
  $('save').disabled = false;
  $('title').textContent = r.title || 'Untitled video';
  // Artist and track only for songs; for anything else the track is the title again (yt-dlp fills it).
  $('meta').textContent = [r.site, r.music && r.artist ? r.artist : '', time(r.duration)].filter(Boolean).join(' · ');
  // The picture only once it has loaded: an empty grey box read as broken (seen on YouTube).
  $('thumb').hidden = true;
  if (r.thumbnail && /^https:/i.test(r.thumbnail)) {
    $('thumb').onload = () => { $('thumb').hidden = false; size(); };
    $('thumb').onerror = () => { $('thumb').hidden = true; size(); };
    $('thumb').src = r.thumbnail;
  }
  $('live').hidden = !r.isLive;
  const opts = [
    ...(r.qualities || []).map((v, i) => ({ value: String(v.height), label: `Video · ${v.label || `${v.height}p`}`, size: v.size, first: i === 0 })),
    ...(r.audio ? [{ value: 'audio', label: `Audio only · ${String(r.audio.ext || 'audio').toUpperCase()}`, size: r.audio.size }] : []),
  ];
  if (!opts.length) opts.push({ value: 'best', label: 'Best available', size: null, first: true });
  // A song opens on audio; anything else on the best video.
  const pick = r.music && r.audio ? 'audio' : opts[0].value;
  $('opts').replaceChildren(...opts.map((o) => {
    const id = `o-${o.value}`;
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'q', value: o.value, id, checked: o.value === pick });
    const label = document.createElement('label');
    label.className = 'opt';
    label.htmlFor = id;
    const name = document.createElement('span');
    name.className = 'oname';
    name.textContent = o.label + (o.first && o.value !== 'audio' ? '  (best)' : '');
    const sz = document.createElement('span');
    sz.className = 'osize num';
    sz.textContent = o.size ? mb(o.size) : '';
    label.append(input, name, sz);
    input.addEventListener('change', note);
    return label;
  }));
  $('lyricsRow').hidden = !r.music;
  note();
  show('choose');
  $('save').focus();
}

// Two hours and more, or 2 GB and more: said before saving.
function note() {
  const v = document.querySelector('input[name=q]:checked')?.value;
  const o = v === 'audio' ? info.audio : (info.qualities || []).find((x) => String(x.height) === v);
  const big = (o?.size || 0) >= 2 * (1 << 30) || (info.duration || 0) >= 7200;
  $('big').hidden = !big && !other;
  $('big').textContent = other ? `This one is ${time(info.duration)} long; the one you clicked is ${time(clicked.duration)}. The site may have given another video.` : big ? `A long one${o?.size ? `: about ${mb(o.size)}` : ''}. It saves in the background; you can pause it on the Downloads page.` : '';
  $('lyricsText').textContent = v === 'audio' ? 'With synced lyrics (.lrc beside the song)' : 'With synced lyrics (.lrc beside the video)';
  size();
}

$('choose').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = document.querySelector('input[name=q]:checked')?.value || 'best';
  $('save').disabled = true;
  const r = await ask({ type: 'media-get', url, item: info?.n || 1, quality: v === 'audio' || v === 'best' ? v : Number(v), lyrics: !$('lyricsRow').hidden && $('lyrics').checked, ...(login ? { login } : {}) });
  $('save').disabled = false;
  if (!r || r.ok === false || !r.download) return fail(r?.error || 'The save could not start.', true);
  $('doneLine').textContent = `Saving ${v === 'audio' ? 'the audio' : 'the video'}. It is on the Downloads page, where you can pause it.`;
  show('done');
  $('doneClose').focus();
  setTimeout(close, 6000);
});

function fail(text, canRetry) {
  clearTimeout(slowTimer);
  $('failLine').textContent = text;
  // A protected video is refused every time: no Try again for it.
  $('again').hidden = !canRetry || /\bDRM\b/.test(text);
  show('fail');
  $('failClose').focus();
}

$('askOnce').addEventListener('click', () => { login = 'once'; read(); });
$('askAlways').addEventListener('click', () => { login = 'always'; read(); });
$('again').addEventListener('click', () => (info ? choices() : read()));
for (const id of ['close', 'cancel', 'doneClose', 'failClose']) $(id).addEventListener('click', close);
$('toDownloads').addEventListener('click', () => { chrome.tabs?.create({ url: chrome.runtime.getURL('ui/downloads.html') }).catch(() => {}); close(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
addEventListener('message', (e) => { if (e.data?.type === 'gamblium-media-focus') (document.querySelector('.pane:not([hidden]) .primary') || $('close')).focus(); });

// ---- ?demo=choices|music|live|reading|ask|error|done ----------------------------------------
async function demo(msg) {
  const d = DEMO || 'choices';
  if (msg.type === 'media-login-state') return { ok: true, site: d === 'ask' ? 'instagram.com' : 'youtube.com', signedIn: d === 'ask', always: false };
  if (msg.type === 'media-info') {
    if (d === 'reading') return new Promise(() => {});
    await new Promise((r) => setTimeout(r, 400));
    if (d === 'error') return { ok: false, error: 'This video is protected (DRM) and can\'t be saved.' };
    const song = d === 'music';
    if (d === 'several') return { ok: true, items: [10, 0].map((s, i) => ({ n: i + 1, title: 'Registrations are open', site: 'X', duration: s, qualities: i ? [] : [{ height: 1080, label: '1080p', size: 11e6 }, { height: 720, label: '720p', size: 1.6e6 }], audio: i ? null : { ext: 'mp4', size: 160000 } })) };
    return { ok: true, title: song ? 'Moonlight Drive (Official Audio)' : 'How browsers freeze background tabs', site: d === 'ask' ? 'Instagram' : 'Youtube', duration: d === 'live' ? 0 : song ? 214 : 9100, thumbnail: '', isLive: d === 'live',
      qualities: song ? [{ height: 720, label: '720p', size: 31e6 }] : [{ height: 1080, label: '1080p', size: 2.4e9 }, { height: 720, label: '720p', size: 1.1e9 }, { height: 480, label: '480p', size: 520e6 }, { height: 360, label: '360p', size: null }],
      audio: { ext: 'm4a', size: song ? 3.4e6 : 140e6 }, music: song, artist: song ? 'The Example Band' : '', track: song ? 'Moonlight Drive' : '' };
  }
  if (msg.type === 'media-get') return d === 'getfail' ? { ok: false, error: 'The save could not start: the downloader is busy.' } : { download: 'demo1' };
  return { ok: true };
}

start();
