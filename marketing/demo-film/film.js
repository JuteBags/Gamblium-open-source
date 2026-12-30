// "Runs only what you use": the picture, as a function of time. 1920x1080, or 1080x1920 with ?fmt=v.
// The library's page contract: DUR, render(t), READY, EV (sound events), TEXTS(t) (reading-time check).
import { clamp, lerp, seg, ss, eio, eo, ei, back, mulberry, hash } from '/core/lib.js';

const V = new URLSearchParams(location.search).get('fmt') === 'v';
const W = innerWidth, H = innerHeight, C = document.getElementById('c'), X = C.getContext('2d');
C.width = W; C.height = H;
const DUR = 60;
const COL = { black: '#030304', ember: '#F2A65A', red: '#FF6B5E', frost: '#8FA3C4', deep: '#3F5A85', fog: '#EEF0F3', ink: '#121316', white: '#F2F4F8' };
const THEME = {
  dark: { card: '#1C1E22', head: '#26292E', line: '#3E424B', ink: '#E4E6EB', mid: '#8B909A', soft: '#454953' },
  light: { card: '#FFFFFF', head: '#F3F4F7', line: '#CDD1D9', ink: '#1B1C1F', mid: '#8B909A', soft: '#DDE0E6' },
};

/* ---------- pictures ---------- */
const IMG = {};
const load = (k, f) => new Promise((r, j) => { const i = new Image(); i.onload = () => { IMG[k] = i; r(); }; i.onerror = () => j(new Error('missing ' + f)); i.src = 'shots/' + f; });
const v = V ? '-v' : '';

/* ---------- small helpers ---------- */
const rr = (x, y, w, h, r) => { X.beginPath(); X.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); };
const font = (px, wt = 600, fam = 'InterTight') => { X.font = `${wt} ${px}px ${fam}`; X.letterSpacing = fam === 'InterTight' ? `${-px * .022}px` : '0px'; };
const mix = (a, b, t) => { const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), A = p(a), B = p(b); return `rgb(${A.map((n, i) => Math.round(lerp(n, B[i], t))).join()})`; };
const alpha = (a, f) => { X.save(); X.globalAlpha *= clamp(a); f(); X.restore(); };

function stage(light, glow = 1) {
  if (!light) {
    X.fillStyle = COL.black; X.fillRect(0, 0, W, H);
    const g = X.createRadialGradient(W * .5, H * .1, 0, W * .5, H * .1, Math.max(W, H) * .75); g.addColorStop(0, `rgba(120,128,146,${.17 * glow})`); g.addColorStop(1, 'rgba(120,128,146,0)'); X.fillStyle = g; X.fillRect(0, 0, W, H);
  } else {
    X.fillStyle = COL.fog; X.fillRect(0, 0, W, H);
    const g = X.createRadialGradient(W * .5, H * .3, 0, W * .5, H * .3, Math.max(W, H) * .7); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,0)'); X.fillStyle = g; X.fillRect(0, 0, W, H);
  }
  X.lineWidth = 1;
  for (let i = 0; i * 48 < Math.max(W, H); i++) {
    X.strokeStyle = light ? `rgba(18,19,22,${i % 4 ? .022 : .045})` : `rgba(255,255,255,${i % 4 ? .022 : .045})`;
    X.beginPath(); X.moveTo(i * 48 + .5, 0); X.lineTo(i * 48 + .5, H); X.moveTo(0, i * 48 + .5); X.lineTo(W, i * 48 + .5); X.stroke();
  }
}

/* ---------- the wall: 45 tabs ---------- */
const N = 45, COLS = V ? 5 : 9, ROWS = V ? 9 : 5;
const TW = V ? 176 : 176, TH = V ? 128 : 132, GAP = V ? 20 : 20;
const WALL = { w: COLS * TW + (COLS - 1) * GAP, h: ROWS * TH + (ROWS - 1) * GAP };
WALL.x = (W - WALL.w) / 2; WALL.y = V ? 210 : 88;
const pos = (i) => ({ x: WALL.x + (i % COLS) * (TW + GAP), y: WALL.y + Math.floor(i / COLS) * (TH + GAP) });
const MID = 22;
const order = [...Array(N).keys()].sort((a, b) => { const d = (i) => Math.hypot((i % COLS) - (MID % COLS), Math.floor(i / COLS) - Math.floor(MID / COLS)) + hash(i) * .3; return d(a) - d(b); });
const BURST = [0, .5, .75, 1, 1.25, 1.5, 1.7], COUNT = [1, 2, 4, 8, 16, 32, 45];
const born = Array(N); order.forEach((i, k) => { const b = COUNT.findIndex((c) => k < c), from = b ? COUNT[b - 1] : 0; born[i] = BURST[b] + (b > 2 ? .18 * (k - from) / (COUNT[b] - from) : 0); });
const USED = V ? [6, 13, 21, 27, 33, 38] : [3, 11, 16, 24, 32, 37], used = new Set(USED);   // six in use
const CLICK = MID;                                                                             // the frozen tab that is opened
const RADIO = 19;                                                                             // the tab kept awake at 46 s
const KIND = (i) => (i === CLICK ? 0 : i === RADIO ? 2 : Math.floor(hash(i + 40) * 6));

// One tab as a small living page. `clock` is its own time: stop the clock and the page stops.
function tile(i, x, y, w, h, o) {
  const th = THEME[o.light ? 'light' : 'dark'], s = w / TW, r = 12 * s, c = o.clock + hash(i) * 9;
  const sleep = o.sleep || 0, frost = o.frost || 0;
  X.save();
  alpha(1 - sleep, () => {
    if (o.light) { X.shadowColor = 'rgba(30,36,50,.16)'; X.shadowBlur = 18 * s; X.shadowOffsetY = 6 * s; }
    X.fillStyle = o.white ? (o.light ? '#121316' : '#F2F4F8') : th.card; rr(x, y, w, h, r); X.fill();
  });
  const T = o.white ? THEME[o.light ? 'dark' : 'light'] : th;
  X.save(); rr(x, y, w, h, r); X.clip();
  alpha(1 - sleep, () => {
    X.fillStyle = T.head; X.fillRect(x, y, w, 26 * s);
    const bx = x + 12 * s, by = y + 38 * s, bw = w - 24 * s, bh = h - 50 * s, k = KIND(i);
    const bar = (px, py, pw, ph, col) => { X.fillStyle = col; rr(px, py, pw, ph, 3 * s); X.fill(); };
    if (k === 0) { X.save(); X.beginPath(); X.rect(bx, by - 4 * s, bw, bh + 8 * s); X.clip(); const off = (c * 14) % 15; for (let n = 0; n < 8; n++) bar(bx, by + (n * 15 - off) * s, bw * (.62 + .38 * hash(n + Math.floor(c * 14 / 15) + i)), 6 * s, n % 5 ? T.soft : T.mid); X.restore(); }
    if (k === 1) for (let n = 0; n < 7; n++) { const hh = bh * (.3 + .6 * (.5 + .5 * Math.sin(c * (2 + hash(n + i) * 2) + n * 1.7))); bar(bx + n * bw / 7 + 2 * s, by + bh - hh, bw / 7 - 5 * s, hh, n === Math.floor(c) % 7 ? T.ink : T.soft); }
    if (k === 2) { for (let n = 0; n < 15; n++) { const hh = bh * (.15 + .75 * Math.abs(Math.sin(c * 5 + n * .9) * Math.sin(c * 2.3 + n))); bar(bx + n * bw / 15 + 1 * s, by + bh / 2 - hh / 2, bw / 15 - 3 * s, hh, T.mid); } }
    if (k === 3) { bar(bx, by, bw, bh - 12 * s, T.soft); X.fillStyle = T.mid; X.beginPath(); X.arc(bx + bw * (.5 + .32 * Math.sin(c * 1.4)), by + bh * (.42 + .16 * Math.cos(c * 2.1)), 9 * s, 0, 7); X.fill(); bar(bx, by + bh - 6 * s, bw, 4 * s, T.soft); bar(bx, by + bh - 6 * s, bw * ((c * .06) % 1), 4 * s, T.ink); }
    if (k === 4) for (let n = 0; n < 3; n++) { const p = clamp(((c * .7 + n * .33) % 1.6)), side = n % 2; alpha(p, () => bar(side ? bx + bw * .4 : bx, by + n * bh / 3, bw * (.45 + .15 * hash(n + i)), bh / 3 - 7 * s, side ? T.mid : T.soft)); }
    if (k === 5) { bar(bx, by, bw * .42, bh, T.soft); for (let n = 0; n < 4; n++) bar(bx + bw * .5, by + n * bh / 4 + 2 * s, bw * .5 * (.6 + .4 * hash(n + i)), 6 * s, T.soft); X.strokeStyle = T.ink; X.lineWidth = 3 * s; X.beginPath(); X.arc(bx + bw * .21, by + bh / 2, 11 * s, c * 6, c * 6 + 4); X.stroke(); }
    bar(x + 28 * s, y + 10 * s, w * (.3 + .25 * hash(i + 7)), 6 * s, T.mid);
  });
  // Frost: what "frozen" looks like in this film. A real frozen tab has no mark in the tab strip.
  if (frost > 0 && sleep < 1) alpha((1 - sleep) * ss(frost * 1.4), () => {
    X.fillStyle = o.light ? 'rgba(176,190,212,.62)' : 'rgba(143,163,196,.42)'; X.fillRect(x, y, w, h);
    const rnd = mulberry(i * 17 + 3); X.strokeStyle = o.light ? 'rgba(255,255,255,.95)' : 'rgba(220,230,246,.7)'; X.lineWidth = 1.5 * s;
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) for (let n = 0; n < 4; n++) {
      let a = Math.atan2(y + h / 2 - cy, x + w / 2 - cx) + (rnd() - .5) * 1.5, L = (20 + rnd() * 34) * s * frost, px = cx, py = cy; X.beginPath(); X.moveTo(px, py);
      for (let q = 0; q < 3; q++) { const nx = px + Math.cos(a) * L / 3, ny = py + Math.sin(a) * L / 3; X.lineTo(nx, ny); X.moveTo(nx, ny); X.lineTo(nx + Math.cos(a + .9) * L * .16, ny + Math.sin(a + .9) * L * .16); X.moveTo(nx, ny); X.lineTo(nx + Math.cos(a - .9) * L * .16, ny + Math.sin(a - .9) * L * .16); X.moveTo(nx, ny); px = nx; py = ny; a += (rnd() - .5) * .5; } X.stroke();
    }
  });
  if (o.crack) {
    const rnd = mulberry(i + 99), cx = x + w * .5, cy = y + h * .55; X.strokeStyle = '#fff'; X.lineWidth = 3 * s;
    for (let n = 0; n < 9; n++) { let a = n / 9 * 6.283 + rnd() * .5, px = cx, py = cy; X.beginPath(); X.moveTo(px, py); for (let q = 0; q < 3; q++) { a += (rnd() - .5) * .8; px += Math.cos(a) * w * .22 * o.crack; py += Math.sin(a) * w * .22 * o.crack; X.lineTo(px, py); } X.stroke(); }
  }
  X.restore();
  X.lineWidth = Math.max(1, 1.5 * s); X.strokeStyle = sleep > .5 ? (o.light ? '#B3B9C4' : '#4A4E58') : frost > .5 ? (o.light ? '#8FA3C4' : '#7F92B2') : T.line;
  if (sleep > .5) X.setLineDash([7 * s, 6 * s]); rr(x, y, w, h, r); X.stroke(); X.setLineDash([]);
  // The dot: this tab is running.
  const dx = x + 15 * s, dy = y + 13 * s, run = (1 - clamp(frost * 2)) * (1 - sleep);
  X.fillStyle = sleep > .5 ? (o.light ? '#C6CBD4' : '#3A3D45') : frost > .5 ? COL.deep : T.mid; X.beginPath(); X.arc(dx, dy, 5 * s, 0, 7); X.fill();
  if (run > 0) alpha(run, () => {
    const hot = o.white ? (o.light ? '#fff' : '#121316') : o.light ? '#3A3F4A' : mix(COL.ember, COL.red, o.heat || 0), p = .5 + .5 * Math.sin(c * (5 + hash(i) * 4));
    if (!o.light && !o.white) { X.fillStyle = hot; alpha(.28 * p, () => { X.beginPath(); X.arc(dx, dy, (8 + 7 * p) * s, 0, 7); X.fill(); }); }
    X.fillStyle = hot; X.beginPath(); X.arc(dx, dy, 5 * s, 0, 7); X.fill();
  });
  X.restore();
}
function wall(cam, each) {
  X.save(); X.translate(W / 2 + (cam.dx || 0), H / 2 + (cam.dy || 0)); X.scale(cam.z, cam.z); X.translate(-cam.x, -cam.y);
  for (let i = 0; i < N; i++) { const o = each(i); if (!o || o.s <= 0) continue; const p = pos(i), s = o.s ?? 1; tile(i, p.x + TW * (1 - s) / 2 + (o.jx || 0), p.y + TH * (1 - s) / 2 + (o.jy || 0), TW * s, TH * s, o); }
  X.restore();
}
const home = { x: W / 2, y: H / 2, z: 1 };

/* ---------- words ---------- */
let texts = [];
const CAPY = V ? H - 296 : H - 108;
// One line at a time, always in the same place; it slides out from behind a hard edge.
const LINES = [
  [2.1, 4.85, '45 tabs open.', 0], [4.95, 7.0, 'You use 6.', 0],
  [17.0, 19.95, 'Hidden tabs freeze.', 1], [22.0, 25.3, 'Back as you left it.', 2],
  [26.2, 30.0, 'Memory low? Unused tabs go to sleep.', 1],
  [39.5, 45.7, 'See what every tab costs.', 2], [48.2, 52.2, 'What you need stays awake.', 3],
];
function lines(t) {
  for (const [a, b, s, how] of LINES) {
    if (t < a || t > b) continue;
    const pill = how === 2 || (how === 3 && t < 49.7), px = V ? (s.length > 30 ? 54 : 74) : 66, i = eo(seg(t, a, a + .22)), o = ei(seg(t, b - .14, b));
    font(px, 600); const w = X.measureText(s).width, y = CAPY;
    X.save();
    if (pill) { alpha(i * (1 - o), () => { X.fillStyle = 'rgba(8,9,11,.92)'; X.shadowColor = 'rgba(0,0,0,.35)'; X.shadowBlur = 40; X.shadowOffsetY = 12; rr(W / 2 - w / 2 - 44, y - px * .82, w + 88, px * 1.64, px * .82); X.fill(); }); }
    X.beginPath(); X.rect(0, y - px * .7, W, px * 1.4); X.clip();
    X.fillStyle = pill ? COL.white : how ? COL.ink : COL.white; X.textAlign = 'center'; X.textBaseline = 'middle';
    X.fillText(s, W / 2, y + (1 - i) * px * 1.5 - o * px * 1.5); X.restore();
    texts.push({ id: 'line', text: s, x0: W / 2 - w / 2, x1: W / 2 + w / 2, y0: y - px / 2, y1: y + px / 2 });
  }
}
const say = (id, s, x, y, px, col, o = {}) => {
  font(px, o.wt || 600, o.fam); X.textAlign = o.align || 'center'; X.textBaseline = 'middle'; X.fillStyle = col; X.fillText(s, x, y);
  const w = X.measureText(s).width, x0 = X.textAlign === 'center' ? x - w / 2 : x; if (id) texts.push({ id, text: o.full || s, x0, x1: x0 + w, y0: y - px / 2, y1: y + px / 2 });
};
function cursor(x, y, down = 0, s = V ? 2.5 : 2.1) {
  if (down) { X.strokeStyle = `rgba(120,130,150,${1 - down})`; X.lineWidth = 4; X.beginPath(); X.arc(x, y, 14 + 44 * eo(down), 0, 7); X.stroke(); }
  X.save(); X.translate(x, y); X.scale(s, s); X.shadowColor = 'rgba(0,0,0,.4)'; X.shadowBlur = 8; X.shadowOffsetY = 3;
  X.beginPath(); X.moveTo(0, 0); X.lineTo(0, 20); X.lineTo(5.2, 15.4); X.lineTo(8.6, 23); X.lineTo(12.2, 21.4); X.lineTo(8.9, 14); X.lineTo(15.6, 14); X.closePath();
  X.fillStyle = '#111214'; X.fill(); X.shadowColor = 'transparent'; X.strokeStyle = '#fff'; X.lineWidth = 1.7; X.stroke(); X.restore();
}

/* ---------- the mark ---------- */
const DIAMOND = [[128, 9], [220, 108], [128, 247], [36, 108]];
const diamond = (cx, cy, k) => { X.beginPath(); DIAMOND.forEach(([x, y], n) => X[n ? 'lineTo' : 'moveTo'](cx + (x - 128) * k, cy + (y - 118) * k)); X.closePath(); };
const logo = (img, cx, cy, w) => { const h = w * img.height / img.width; X.drawImage(img, cx - w / 2, cy - h / 2, w, h); };

/* ---------- a real page in a window ---------- */
const PAGE = V ? { w: 600, h: 960 } : { w: 1440, h: 810 };
// view: the part of the page shown, in page pixels {x, y (its centre), z}; r: where on screen.
function page(img, r, view, light = true, blend) {
  const base = Math.max(r.w / PAGE.w, r.h / PAGE.h) * view.z, vw = r.w / base, vh = r.h / base, sx = clamp(view.x - vw / 2, 0, PAGE.w - vw), sy = clamp(view.y - vh / 2, 0, PAGE.h - vh), d = img.width / PAGE.w;
  X.save(); X.shadowColor = light ? 'rgba(30,36,50,.28)' : 'rgba(0,0,0,.6)'; X.shadowBlur = 70; X.shadowOffsetY = 26; X.fillStyle = '#fff'; rr(r.x, r.y, r.w, r.h, r.r); X.fill(); X.restore();
  X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(img, sx * d, sy * d, vw * d, vh * d, r.x, r.y, r.w, r.h);
  if (blend) alpha(blend[1], () => X.drawImage(blend[0], sx * d, sy * d, vw * d, vh * d, r.x, r.y, r.w, r.h));
  X.restore(); X.strokeStyle = 'rgba(18,19,22,.14)'; X.lineWidth = 1.5; rr(r.x, r.y, r.w, r.h, r.r); X.stroke();
  return (px, py) => [r.x + (px - sx) * base, r.y + (py - sy) * base];
}
const lerpR = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), r: lerp(a.r, b.r, t) });
const WIN = V ? { x: 90, y: 84, w: 900, h: 1440, r: 34 } : { x: 220, y: 40, w: 1480, h: 832, r: 24 };
const tileR = (i) => ({ ...pos(i), w: TW, h: TH, r: 12 });

// A plain browser window in Gamblium's dark look: a tab, a "+", an address, a page. `k` fades its bars as it shrinks to a tile.
function browser(r, k) {
  const s = r.w / (V ? 960 : 1300), f = V ? 1.25 : 1, th = 64 * f * s, ah = 58 * f * s;
  X.save(); X.shadowColor = 'rgba(190,200,222,.28)'; X.shadowBlur = 90 * k; X.fillStyle = '#101114'; rr(r.x, r.y, r.w, r.h, r.r); X.fill(); X.restore();
  X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip();
  const tw = 330 * f * s, tx = r.x + 16 * s, ty = r.y + 11 * f * s; X.fillStyle = '#2B2E34'; rr(tx, ty, tw, th, 14 * s); X.fill(); X.fillRect(r.x, r.y + th, r.w, ah);
  X.fillStyle = '#F2F4F8'; X.textAlign = 'left'; X.textBaseline = 'middle'; font(20 * f * s, 500, 'Inter'); X.fillText('A week on the Konkan coast', tx + 40 * f * s, r.y + 38 * f * s);
  X.fillStyle = '#C9CED8'; rr(tx + 14 * f * s, r.y + 30 * f * s, 16 * f * s, 16 * f * s, 4 * s); X.fill();
  const px = tx + tw + 34 * f * s, py = r.y + 37 * f * s; X.fillStyle = '#26292E'; X.beginPath(); X.arc(px, py, 20 * f * s, 0, 7); X.fill(); X.strokeStyle = '#F2F4F8'; X.lineWidth = 3 * f * s; X.beginPath(); X.moveTo(px - 9 * f * s, py); X.lineTo(px + 9 * f * s, py); X.moveTo(px, py - 9 * f * s); X.lineTo(px, py + 9 * f * s); X.stroke();
  X.fillStyle = '#15171A'; rr(r.x + 22 * s, r.y + th + 9 * f * s, r.w - 44 * s, ah - 18 * f * s, 20 * f * s); X.fill(); X.fillStyle = '#B9BEC9'; font(19 * f * s, 500, 'Inter'); X.fillText('fieldnotes.example', r.x + 50 * s, r.y + th + ah / 2 + s);
  const y = r.y + th + ah, h = r.h - th - ah, d = IMG.article.width / PAGE.w, b = r.w / PAGE.w, vh = Math.min(PAGE.h, h / b); X.drawImage(IMG.article, 0, (PAGE.h - vh) * .8 * d, PAGE.w * d, vh * d, r.x, y, r.w, h); X.restore();
  X.strokeStyle = 'rgba(255,255,255,.22)'; X.lineWidth = 1.5; rr(r.x, r.y, r.w, r.h, r.r); X.stroke();
  return [px, py];
}

/* ---------- states over time ---------- */
const FREEZE = 10, frostAt = (i) => 16.5 + ((i % COLS) + Math.floor(i / COLS) * .35 + hash(i) * .6) / (COLS + ROWS * .35) * 2;
const sleepers = order.filter((i) => !used.has(i) && i !== CLICK && i !== RADIO).sort((a, b) => hash(a + 5) - hash(b + 5)).slice(0, 28), sleepAt = {}; sleepers.forEach((i, n) => { sleepAt[i] = 26.75 + n * .0625; });
const heat = (t) => ss(seg(t, 6.5, 10));

/* ---------- the film ---------- */
function act1(t) { // 0-10 and frozen until the iris has covered it
  const T = Math.min(t, FREEZE); stage(false, 1 + heat(T) * .4);
  const p = pos(MID), z0 = V ? 4.4 : 5.2, k = eio(seg(T, .45, 2.1)), push = ss(seg(T, 7, 10)), z = Math.exp(lerp(Math.log(z0), 0, k)) * lerp(1, 1.1, push);
  const cx = lerp(p.x + TW / 2, W / 2, k), cy = lerp(p.y + TH / 2, H / 2, k), shake = heat(T) * 3.2;
  wall({ x: cx, y: cy, z }, (i) => {
    const s = i === MID ? 1 : back(seg(T, born[i], born[i] + .24), 1.3); if (T < born[i] || (i === MID && T < .85)) return null;
    const j = Math.floor(T * 30), white = used.has(i) ? ss(seg(T, 4.95 + USED.indexOf(i) * .125, 5.1 + USED.indexOf(i) * .125)) : 0;
    return { s: s * (used.has(i) ? 1 + .08 * Math.sin(Math.PI * seg(T, 4.95 + USED.indexOf(i) * .125, 5.35 + USED.indexOf(i) * .125)) : 1), clock: T * (1 + heat(T) * .25), heat: heat(T), white: white > .5, jx: (hash(i + j * 3) - .5) * shake, jy: (hash(i * 3 + j) - .5) * shake };
  });
  if (T < .9) { // the film opens on a browser with one tab: the page that comes back at 21 s
    const u = eio(seg(T, .42, .88)), zz = z, tr = { x: W / 2 + (p.x - cx) * zz, y: H / 2 + (p.y - cy) * zz, w: TW * zz, h: TH * zz, r: 12 * zz }, r0 = V ? { x: 60, y: 330, w: 960, h: 1180, r: 30 } : { x: 310, y: 120, w: 1300, h: 840, r: 22 };
    const q = lerpR(r0, tr, u), plus = browser(q, 1 - u), e = eio(seg(T, .02, .32));
    alpha(1 - seg(T, .6, .75), () => cursor(lerp(plus[0] + (V ? 170 : 260), plus[0] + 4, e), lerp(plus[1] + (V ? 240 : 230), plus[1] + 4, e), seg(T, .36, .7)));
  }
  if (T > 7) { // the cost
    const a = eo(seg(T, 7, 7.3)), bw = V ? 860 : 1240, bh = V ? 96 : 84, x = (W - bw) / 2, y = V ? H * .43 : H * .5 - bh / 2, f = .16 + .8 * eo(seg(T, 7.1, 9.9)) + (T > 9 ? Math.sin(T * 40) * .004 : 0), col = mix(COL.ember, COL.red, heat(T));
    X.fillStyle = `rgba(3,3,4,${.72 * a})`; X.fillRect(0, 0, W, H);
    X.save(); X.translate(0, (1 - a) * 40); X.globalAlpha = a;
    X.save(); X.shadowColor = col; X.shadowBlur = 90 * heat(T); X.fillStyle = '#1B1C20'; rr(x, y, bw, bh, 26); X.fill(); X.restore();
    X.save(); rr(x, y, bw, bh, 26); X.clip(); X.fillStyle = col; rr(x, y, bw * f, bh, 26); X.fill(); X.restore();
    say('memory', 'Memory', x + 4, y - 58, V ? 74 : 66, COL.white, { align: 'left' }); X.restore();
  }
}
const lightTile = (i, t, more = {}) => {
  const f = used.has(i) ? 0 : ss(seg(t, frostAt(i), frostAt(i) + .35)), sl = sleepAt[i] ? ss(seg(t, sleepAt[i], sleepAt[i] + .3)) : 0;
  return { light: true, white: used.has(i), clock: f > .2 ? frostAt(i) : t, frost: f, sleep: sl, s: 1 - .05 * Math.sin(Math.PI * seg(t, frostAt(i), frostAt(i) + .3)) * (used.has(i) ? 0 : 1), ...more };
};

function scene(t) {
  if (t < 12.3) act1(t);
  if (t >= 11 && t < 16) { // the mark draws itself, opens like an iris, and is Gamblium
    const cx = W / 2, cy = V ? H * .42 : H * .44, k0 = V ? .62 : .72, open = ei(seg(t, 11.55, 12.25)), k = k0 * Math.exp(open * 3.6);
    X.save(); if (t >= 11.5) { diamond(cx, cy, k); X.clip(); if (t > 12.25) { X.restore(); X.save(); } stage(true); }
    X.restore();
    if (t < 12.25) { const L = 640 * k, d = ss(seg(t, 11, 11.5)); X.save(); X.lineWidth = 5; X.strokeStyle = COL.white; X.shadowColor = COL.white; X.shadowBlur = 24; X.setLineDash([L * d, L * 2]); diamond(cx, cy, k); if (d > 0) X.stroke(); X.restore(); }
    if (t >= 12.2) {
      const a = back(seg(t, 12.2, 12.55), 1.3), out = ei(seg(t, 15.55, 15.95)), w = (V ? 820 : 980) * lerp(.8, 1, a) * (1 - out * .55);
      alpha(seg(t, 12.2, 12.3) * (1 - out), () => logo(IMG.light, cx, cy, w));
      if (t > 12.5) { const i = eo(seg(t, 12.5, 12.75)), px = V ? 70 : 66, y = cy + (V ? 210 : 200); X.save(); X.globalAlpha = 1 - out; X.beginPath(); X.rect(0, y - px * .7, W, px * 1.4); X.clip(); X.translate(0, (1 - i) * px * 1.5); say(null, 'Runs only what you use.', cx, y, px, COL.ink); X.restore(); if (t < 15.6) texts.push({ id: 'promise', text: 'Runs only what you use.', x0: cx - 400, x1: cx + 400, y0: y - 33, y1: y + 33 }); }
    }
  }
  if (t >= 15.55 && t < 30.5) act2(t);
  if (t >= 30 && t < 38.6) numbers(t);
  if (t >= 38 && t < 46.6) tabsPage(t);
  if (t >= 46 && t < 54.4) awake(t);
  if (t >= 54) endCard(t);
  lines(t);
}

function act2(t) {
  if (t >= 16) stage(true);
  const drift = ss(seg(t, 16, 20)) * (1 - ss(seg(t, 20, 21))), opened = t >= 21.12 && t < 26.1;
  const cam = { ...home, z: 1 + .035 * drift, x: W / 2 + lerp(-26, 26, seg(t, 16, 20)) * drift };
  const outX = ei(seg(t, 30, 30.4)); X.save(); X.translate(V ? 0 : -W * outX, V ? -H * outX : 0);
  if (outX) stage(true);
  wall(cam, (i) => {
    const enter = back(seg(t, 15.6 + hash(i) * .25, 15.85 + hash(i) * .25), 1.2), o = lightTile(i, t); o.s *= enter;
    if (i === CLICK && t >= 21) { o.crack = eo(seg(t, 21, 21.12)); if (t > 21.12) { o.crack = 0; o.frost = 0; o.clock = frostAt(i); } }
    return o;
  });
  X.restore();
  if (opened) { // the real page, exactly as it was left
    const a = eio(seg(t, 21.12, 21.65)) * (1 - eio(seg(t, 25.55, 26.05))), r = lerpR(tileR(CLICK), WIN, a), g = ss(seg(t, 21.9, 24.8));
    alpha(.0 + a * .55, () => { X.fillStyle = '#C9CED8'; X.fillRect(0, 0, W, H); });
    page(IMG.article, r, { x: V ? 300 : 712, y: V ? lerp(480, 570, g) : lerp(405, 520, g), z: lerp(1, V ? 1 : 1.42, g) });
    if (t < 21.9) for (let n = 0; n < 16; n++) { const u = seg(t, 21, 21.7), an = n / 16 * 6.283 + hash(n), p = pos(CLICK), d = eo(u) * (260 + 300 * hash(n + 3)); alpha(1 - u, () => { X.save(); X.translate(p.x + TW / 2 + Math.cos(an) * d, p.y + TH / 2 + Math.sin(an) * d + u * u * 160); X.rotate(an + u * 4); X.fillStyle = n % 2 ? '#fff' : '#B4C2D8'; X.beginPath(); X.moveTo(0, -13); X.lineTo(11, 9); X.lineTo(-9, 11); X.fill(); X.restore(); }); }
  }
  if (t > 19.9 && t < 21.5) { const p = pos(CLICK), e = eio(seg(t, 19.95, 20.85)); alpha(1 - seg(t, 21.3, 21.5), () => cursor(lerp(W * .8, p.x + TW * .55, e), lerp(H * .86, p.y + TH * .6, e), seg(t, 21, 21.35))); }
}

// 45 blocks a side. Gamblium's come from the median run: 4 running, 13 frozen, 28 asleep (docs/features-diff.md).
function numbers(t) {
  const inn = eo(seg(t, 30, 30.4)), out = ei(seg(t, 38, 38.4));
  X.save(); X.translate(V ? 0 : W * (1 - inn), V ? H * (1 - inn) : 0);
  const half = (n) => (V ? { x: 0, y: n * 760, w: W, h: 760 } : { x: n * W / 2, y: 0, w: W / 2, h: 806 });
  X.fillStyle = COL.fog; X.fillRect(0, 0, W, H); const A = half(0), B = half(1); X.fillStyle = COL.black; X.fillRect(A.x, A.y, A.w, A.h); X.fillStyle = '#fff'; X.fillRect(B.x, B.y, B.w, B.h);
  [[A, 'Brave', 4.4, false], [B, 'Gamblium', 1.8, true]].forEach(([b, name, val, ours]) => {
    const cx = b.x + b.w / 2, c0 = 30.5 + (ours ? .5 : 0), u = seg(t, c0, c0 + 1), ink = ours ? COL.ink : COL.white;
    const shown = (val * eo(u)).toFixed(1);
    say(null, name, cx, b.y + (V ? 92 : 104), V ? 58 : 52, ours ? '#555B66' : '#9DA1AA', { wt: 500 });
    const pop = 1 + .06 * Math.sin(Math.PI * seg(t, c0 + 1, c0 + 1.25));
    X.save(); X.globalAlpha *= seg(t, c0, c0 + .1); X.translate(cx, b.y + (V ? 270 : 290)); X.scale(pop, pop); say(null, shown + ' GB', 0, 0, V ? 220 : 226, ours ? COL.ink : mix(COL.ember, COL.red, .35)); X.restore();
    texts.push({ id: 'n' + name, text: `${name} ${val} GB`, x0: b.x + 40, x1: b.x + b.w - 40, y0: b.y + 60, y1: b.y + 400 });
    const s = V ? 40 : 38, g = 11, bw = 15 * s + 14 * g, x0 = cx - bw / 2, y0 = b.y + (V ? 440 : 470);
    for (let i = 0; i < N; i++) {
      const x = x0 + (i % 15) * (s + g), y = y0 + Math.floor(i / 15) * (s + g), a = back(seg(t, 30.5 + i * .02, 30.7 + i * .02), 1.3), st = !ours || i < 4 ? 0 : i < 17 ? 1 : 2, k = 1;
      if (t <= 30.5 + i * .02) continue; const e = s * a, ex = x + (s - e) / 2, ey = y + (s - e) / 2;
      X.fillStyle = !ours ? mix(COL.ember, COL.red, .5 + .5 * Math.sin(t * (4 + hash(i) * 4) + i)) : st === 0 ? COL.ink : mix('#121316', st === 1 ? '#A9B7CE' : '#FFFFFF', k); rr(ex, ey, e, e, 9); X.fill();
      if (st === 2 && k > .4) { X.strokeStyle = '#B3B9C4'; X.lineWidth = 2; X.setLineDash([6, 5]); rr(ex + 1, ey + 1, e - 2, e - 2, 8); X.stroke(); X.setLineDash([]); }
    }
    const ly = y0 + 3 * s + 2 * g + (V ? 62 : 58), px = V ? 36 : 32;
    if (!ours) alpha(seg(t, 31.4, 31.6), () => say('legA', '45 tabs', cx, ly, px, '#9DA1AA', { wt: 500, fam: 'Inter' }));
    else alpha(seg(t, 31.9, 32.1), () => say(t > 31.9 ? 'legB' : null, '13 frozen, 28 asleep', cx, ly, px, '#555B66', { wt: 500, fam: 'Inter' }));
  });
  { const px = V ? 46 : 42, y = V ? 760 : 104; font(px, 600); const w = X.measureText('Memory in use').width; X.fillStyle = COL.fog; rr(W / 2 - w / 2 - 36, y - px * .85, w + 72, px * 1.7, px); X.fill(); X.strokeStyle = 'rgba(18,19,22,.16)'; X.lineWidth = 1.5; X.stroke(); say('what', 'Memory in use', W / 2, y + 1, px, COL.ink); }
  if (t > 30.8) alpha(seg(t, 30.8, 31.05), () => {
    const rows = V ? ['The same 45 tabs, 6 in use, after 8 minutes.', 'RAM, both as installed, median of 3 runs.', 'Sleeping tabs load again when opened.'] : ['The same 45 tabs, 6 in use, after 8 minutes. RAM, both as installed, median of 3 runs.', 'Sleeping tabs load again when opened.'];
    rows.forEach((s, n) => say('cond' + n, s, W / 2, (V ? 1590 : 892) + n * (V ? 62 : 62), V ? 40 : 37, n === rows.length - 1 ? COL.ink : '#555B66', { wt: 500, fam: 'Inter' }));
  });
  X.restore();
  if (out > 0) alpha(out, () => stage(true));
}

const BTN = V ? { x: 421 + 37, y: 27 + 14 } : { x: 755 + 37, y: 341 + 14 };
function tabsPage(t) {
  if (t >= 38.4) stage(true);
  const inn = eo(seg(t, 38.3, 38.75)), out = eio(seg(t, 46, 46.5)), g = ss(seg(t, 39.2, 40.8)), g2 = ss(seg(t, 41.3, 45.8));
  if (inn <= 0) return;
  const r = lerpR({ x: W / 2 - 60, y: H / 2 - 40, w: 120, h: 80, r: 20 }, WIN, inn); r.x -= V ? 0 : out * W; r.y -= V ? out * H : 0;
  const view = V ? { x: 300, y: lerp(480, 640, g + g2 * 0), z: 1 } : { x: lerp(655, 640, g), y: 556, z: lerp(1.72, 1.8, g2) };
  const at = page(IMG.tabs, r, view, true, [IMG.frozen, seg(t, 41.53, 41.62)]);
  const e = eio(seg(t, 39.5, 41.3)), [bx, by] = at(BTN.x, BTN.y); if (t > 39.2 && t < 45.9) cursor(lerp(W * .86, bx, e), lerp(H * .9, by, e), seg(t, 41.5, 41.9));
}

const MENU = V ? { x: 150, y: 300 } : { x: 560, y: 300 };
function awake(t) {
  const inn = eio(seg(t, 46, 46.5)), back1 = eio(seg(t, 49.3, 49.8));
  if (t >= 46.5) stage(true);
  if (t >= 49.3) { // the wall again: frost goes round the tab kept awake; then it folds away
    const fold = (i) => 52.5 + (ROWS - 1 - Math.abs(Math.floor(i / COLS) - (ROWS - 1) / 2) * 2 + 1) / ROWS * .9, dark = ss(seg(t, 53.3, 54));
    const z = 1 - .04 * ss(seg(t, 50, 52.5));
    wall({ ...home, z }, (i) => {
      const o = lightTile(i, 40), again = 50.1 + ((i % COLS) / COLS) * 1.0; // a last sweep
      if (i === RADIO) { o.frost = 0; o.sleep = 0; o.clock = t; o.s = 1 + .1 * Math.sin(Math.PI * seg(t, 50.3, 50.8)); o.white = true; }
      else if (!used.has(i) && !o.sleep) o.frost = .55 + .45 * ss(seg(t, again, again + .3));
      if (used.has(i)) o.clock = t;
      const f = ei(seg(t, fold(i), fold(i) + .3)), p = pos(i); o.s *= 1 - f; o.jx = (W / 2 - p.x - TW / 2) * f; o.jy = ((V ? H * .4 : H * .42) - p.y - TH / 2) * f; return o;
    });
    if (t > 50 && t < 52.4) { const p = pos(RADIO), cx = p.x + TW / 2, cy = p.y + TH / 2; for (let n = 0; n < 4; n++) { const u = ((t - 50) * 1 - n * .5); if (u < 0 || u > 1.2) continue; X.strokeStyle = `rgba(18,19,22,${.5 * (1 - u / 1.2)})`; X.lineWidth = 3; const g = 60 * eo(u / 1.2); rr(cx - TW / 2 - 6 - g, cy - TH / 2 - 6 - g, TW + 12 + 2 * g, TH + 12 + 2 * g, 18 + g * .5); X.stroke(); } }
    if (dark > 0) alpha(dark, () => stage(false));
  }
  if (t < 49.85) {
    const r = lerpR(WIN, tileR(RADIO), back1); r.x += V ? 0 : (1 - inn) * W; r.y += V ? (1 - inn) * H : 0;
    const g = ss(seg(t, 46.8, 47.9)) * (1 - back1), view = { x: V ? 300 : lerp(720, 690, g), y: V ? lerp(480, 420, g) : lerp(405, 415, g), z: lerp(1, V ? 1.1 : 2.1, g) };
    const at = page(t < 47 ? IMG.radio : IMG.off, r, view, true, [IMG.on, seg(t, 48, 48.06)]);
    const [ax, ay] = at(MENU.x, MENU.y), [bx, by] = at(MENU.x + 128, MENU.y + 74), e = eio(seg(t, 47.25, 47.9)), e0 = eio(seg(t, 46.3, 46.9));
    if (t > 46.3 && t < 49.35) cursor(lerp(lerp(W * .8, ax, e0), bx, e), lerp(lerp(H * .88, ay, e0), by, e), t < 47.6 ? seg(t, 47, 47.35) : seg(t, 48, 48.35));
  }
}

function endCard(t) {
  stage(false); const cy = V ? H * .4 : H * .4, a = back(seg(t, 54, 54.4), 1.2);
  alpha(seg(t, 54, 54.12), () => logo(IMG.dark, W / 2, cy, (V ? 800 : 900) * lerp(.82, 1, a)));
  const row = (id, s, y, px, at, col, o) => { if (t < at) return; const i = eo(seg(t, at, at + .25)); X.save(); X.beginPath(); X.rect(0, y - px * .75, W, px * 1.5); X.clip(); X.translate(0, (1 - i) * px * 1.5); say(null, s, W / 2, y, px, col, o); X.restore(); font(px, o?.wt || 600, o?.fam); const w = X.measureText(s).width; texts.push({ id, text: s, x0: W / 2 - w / 2, x1: W / 2 + w / 2, y0: y - px / 2, y1: y + px / 2 }); };
  row('end1', 'A Windows browser built on Brave', cy + 178, V ? 60 : 60, 54.3, COL.white);
  row('end2', 'Free and open source', cy + 268, V ? 46 : 44, 54.5, '#9DA1AA', { wt: 500 });
  row('end3', 'github.com/JuteBags/Gamblium-open-source', cy + (V ? 420 : 390), V ? 44 : 42, 54.7, COL.white, { wt: 500, fam: 'Inter' });
}

window.DUR = DUR;
window.render = (t) => { texts = []; X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.shadowColor = 'transparent'; X.setLineDash([]); scene(clamp(t, 0, DUR)); };
window.TEXTS = () => texts;
window.EV = [
  { t: .36, type: 'click' }, ...born.map((t, i) => ({ t, type: 'spawn', i })), ...USED.map((i, n) => ({ t: 4.95 + n * .125, type: 'use', n })),
  { t: 7, type: 'bar' }, { t: 10, type: 'freeze' }, { t: 11, type: 'tap' }, { t: 11.55, type: 'iris' }, { t: 12.2, type: 'logo' }, { t: 15.6, type: 'wall' },
  ...[...Array(N).keys()].filter((i) => !used.has(i)).map((i) => ({ t: frostAt(i), type: 'frost', i, pan: (i % COLS) / (COLS - 1) * 2 - 1 })),
  { t: 21, type: 'crack' }, { t: 21.12, type: 'open' }, { t: 25.55, type: 'close' }, ...sleepers.map((i, n) => ({ t: sleepAt[i], type: 'sleep', n })),
  { t: 30, type: 'whip' }, { t: 31.5, type: 'digit', n: 0 }, { t: 32, type: 'digit', n: 1 }, { t: 38.3, type: 'open' }, { t: 41.5, type: 'click' }, { t: 46, type: 'whip' }, { t: 47, type: 'click' }, { t: 48, type: 'click' }, { t: 48.02, type: 'keep' },
  { t: 49.3, type: 'close' }, ...[...Array(COLS).keys()].map((n) => ({ t: 50.1 + n / COLS, type: 'frost', i: n * 4, pan: n / (COLS - 1) * 2 - 1 })), ...[0, 1, 2, 3, 4].map((n) => ({ t: 52.7 + n * .18, type: 'fold', n })), { t: 54, type: 'end' },
].sort((a, b) => a.t - b.t);
await Promise.all([load('article', `article${v}.png`), load('tabs', `tabs${v}.png`), load('frozen', `tabs-frozen${v}.png`), load('radio', `radio${v}.png`), load('off', `menu-off${v}.png`), load('on', `menu-on${v}.png`), load('light', 'lockup-light.svg'), load('dark', 'lockup-dark.svg'), document.fonts.load('600 40px InterTight'), document.fonts.load('500 40px Inter')]);
window.render(0); window.READY = true;
