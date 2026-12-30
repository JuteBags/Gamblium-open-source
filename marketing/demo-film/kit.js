// Drawing helpers shared by every shot: colours, the stage, the wall of 45 tabs, a page in a window, the pointer, the mark.
import { clamp, lerp, seg, ss, eio, eo, ei, back, mulberry, hash } from '/core/lib.js';

const V = new URLSearchParams(location.search).get('fmt') === 'v';
const W = innerWidth, H = innerHeight, C = document.getElementById('c'), X = C.getContext('2d');
C.width = W; C.height = H;
const COL = { black: '#030304', ember: '#F2A65A', red: '#FF6B5E', frost: '#8FA3C4', deep: '#3F5A85', fog: '#EEF0F3', ink: '#121316', white: '#F2F4F8' };
const THEME = {
  dark: { card: '#1C1E22', head: '#26292E', line: '#3E424B', ink: '#E4E6EB', mid: '#8B909A', soft: '#454953' },
  light: { card: '#FFFFFF', head: '#F3F4F7', line: '#CDD1D9', ink: '#1B1C1F', mid: '#8B909A', soft: '#DDE0E6' },
};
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
const TW = V ? 172 : 176, TH = V ? 101 : 132, GAP = V ? 20 : 20;
const WALL = { w: COLS * TW + (COLS - 1) * GAP, h: ROWS * TH + (ROWS - 1) * GAP };
WALL.x = (W - WALL.w) / 2; WALL.y = V ? 425 : 130;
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
// A plain browser window in Gamblium's dark look: a tab, a "+", an address, a page. `k` fades its bars as it shrinks to a tile.
const PAGE = V ? { w: 600, h: 960 } : { w: 1440, h: 810 };
function browser(r, k, img) {
  const s = r.w / (V ? 960 : 1300), f = V ? 1.25 : 1, th = 64 * f * s, ah = 58 * f * s;
  X.save(); X.shadowColor = 'rgba(190,200,222,.28)'; X.shadowBlur = 90 * k; X.fillStyle = '#101114'; rr(r.x, r.y, r.w, r.h, r.r); X.fill(); X.restore();
  X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip();
  const tw = 330 * f * s, tx = r.x + 16 * s, ty = r.y + 11 * f * s; X.fillStyle = '#2B2E34'; rr(tx, ty, tw, th, 14 * s); X.fill(); X.fillRect(r.x, r.y + th, r.w, ah);
  X.fillStyle = '#F2F4F8'; X.textAlign = 'left'; X.textBaseline = 'middle'; font(20 * f * s, 500, 'Inter'); X.fillText('A week on the Konkan coast', tx + 40 * f * s, r.y + 38 * f * s);
  X.fillStyle = '#C9CED8'; rr(tx + 14 * f * s, r.y + 30 * f * s, 16 * f * s, 16 * f * s, 4 * s); X.fill();
  const px = tx + tw + 34 * f * s, py = r.y + 37 * f * s; X.fillStyle = '#26292E'; X.beginPath(); X.arc(px, py, 20 * f * s, 0, 7); X.fill(); X.strokeStyle = '#F2F4F8'; X.lineWidth = 3 * f * s; X.beginPath(); X.moveTo(px - 9 * f * s, py); X.lineTo(px + 9 * f * s, py); X.moveTo(px, py - 9 * f * s); X.lineTo(px, py + 9 * f * s); X.stroke();
  X.fillStyle = '#15171A'; rr(r.x + 22 * s, r.y + th + 9 * f * s, r.w - 44 * s, ah - 18 * f * s, 20 * f * s); X.fill(); X.fillStyle = '#B9BEC9'; font(19 * f * s, 500, 'Inter'); X.fillText('fieldnotes.example', r.x + 50 * s, r.y + th + ah / 2 + s);
  const y = r.y + th + ah, h = r.h - th - ah, d = img.width / PAGE.w, b = r.w / PAGE.w, vh = Math.min(PAGE.h, h / b); X.drawImage(img, 0, (PAGE.h - vh) * .8 * d, PAGE.w * d, vh * d, r.x, y, r.w, h); X.restore();
  X.strokeStyle = 'rgba(255,255,255,.22)'; X.lineWidth = 1.5; rr(r.x, r.y, r.w, r.h, r.r); X.stroke();
  return [px, py];
}
export { V, W, H, X, COL, THEME, rr, font, mix, alpha, stage, N, COLS, ROWS, TW, TH, GAP, WALL, pos, MID, order, born, USED, used, CLICK, RADIO, tile, wall, home, cursor, DIAMOND, diamond, logo, browser, PAGE };
export { clamp, lerp, seg, ss, eio, eo, ei, back, mulberry, hash };
