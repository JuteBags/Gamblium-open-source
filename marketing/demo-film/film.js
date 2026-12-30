// "One click, one result": the Gamblium demo film as a list of short shots. 1920x1080, or 1080x1920 with ?fmt=v.
// Every shot has its own clock (u, seconds from its start) and its own length, so the wide and the tall film are two
// edits of the same shots. The library's page contract: DUR, render(t), READY, EV (sound events), TEXTS(t).
import * as K from './kit.js';
const { V, W, H, X, COL, rr, font, mix, alpha, stage, N, COLS, ROWS, TW, TH, pos, MID, order, born, USED, used, CLICK, tile, wall, home, cursor, diamond, logo, browser, clamp, lerp, seg, ss, eio, eo, ei, back, hash } = K;

/* ---------- pictures ---------- */
const IMG = {}, v = V ? '-v' : '';
const load = (k, f) => new Promise((r, j) => { const i = new Image(); i.onload = () => { IMG[k] = i; r(); }; i.onerror = () => j(new Error('missing ' + f)); i.src = 'shots/' + f; });
const T = (...n) => n.map((k) => [k, `tour/${k}${v}.png`]), TW1 = (...n) => n.map((k) => [k + '!', `tour/${k}.png`]);
const FILES = [
  ['a0', `article${v}.png`], ...[1, 2, 3, 4, 5].map((n) => ['a' + n, `article-${n}${v}.png`]), ['light', 'lockup-light.svg'], ['dark', 'lockup-dark.svg'], ['qr', 'qr.png'], ['save', 'tour/save.png'], ['ask', 'tour/ask-login.png'],
  ...T('video', 'video-menu', 'pdf-edit', 'pdf-type-0', 'pdf-type-1', 'pdf-type-2', 'pdf-type-3', 'pdf-type-4', 'pdf-type-5', 'pdf-type-6', 'pdf-edited', 'macro-1', 'macro-2', 'macro-3', 'macro-4', 'macro-5', 'macro-6'), ...TW1('macro-8', 'video'),
  ...['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07'].map((n) => ['pt-' + n, `pentest/${n}.png`]),
  ...T('pdf-sign'),
  ...TW1('ti-shields', 'ti-tor', 'dk-light', 'dk-dark', 'lg-site', 'li-0', 'li-1', 'li-2', 'li-3', 'li-4', 'li-5', 'li-6', 'li-7', 'li-8', 'li-9', 'li-10', 'lg-run-1-v', 'lg-run-2-v', 'lg-stop-v', 'lg-on-1-v', 'lg-on-2-v', 'lg-on-3-v', 'lg-on-4-v', 'lg-done-v', 'commandbar', 't-look', 't-shortcuts', 't-organize', 't-lock', 'guide-pick', 'guide-long', 'inbox-asha', 'inbox-ravi', 'limit-0', 'limit-2'), ['tabs!', 'tabs.png'],
  ...[0, 1, 2, 3].map((n) => ['lim' + n, `tour/limit-1-${n}.png`]), ...[...Array(15).keys()].map((n) => ['xt' + n, `tour/x-temp-${n}.png`]), ...[100, 120, 140, 160, 180].map((n) => ['xv' + n, `tour/x-vol-${n}.png`]), ['pdfA', 'tour/x-pdf-before.png'], ['pdfB', 'tour/x-pdf-saved.png'], ...TW1('x-compress', 'x-schedule', 'x-pdf-signed', 'newtab-light', 'file'), ['song0', 'lyrics/1.png'], ['song1', 'lyrics/5.png'],
];
const SPOT = await (await fetch('shots/tour/spots.json')).json(), spot = (n, fx = .5, fy = .5) => { const s = SPOT[n + v]; return [s.x + s.w * fx, s.y + s.h * fy]; };

/* ---------- where things go: pictures and captions never share space ---------- */
const PIC = V ? { x: 60, y: 420, w: 960, h: 1080, r: 34 } : { x: 160, y: 128, w: 1600, h: 744, r: 24 }, FULL = V ? { x: 0, y: 0, w: W, h: H, r: 0 } : { x: 0, y: 120, w: W, h: H - 120, r: 0 };
const CX = W / 2, CY = PIC.y + PIC.h / 2, CAPY = V ? 300 : 958, CAPX = V ? 88 : 72;
let texts = [];
const say = (id, s, x, y, px, col, o = {}) => {
  font(px, o.wt || 600, o.fam); X.textAlign = o.align || 'center'; X.textBaseline = 'middle'; X.fillStyle = col; X.fillText(s, x, y);
  const w = X.measureText(s).width, x0 = X.textAlign === 'center' ? x - w / 2 : x; if (id) texts.push({ id, text: o.full || s, pass: o.pass, x0, x1: x0 + w, y0: y - px / 2, y1: y + px / 2 }); return w;
};
// One frosted pill, one place: up from a hard edge in four frames, gone on a cut.
function caption(u, a, b, s, id, pass) {
  if (u < a || u >= b) return; const i = eo(seg(u, a, a + .134)), px = (font(CAPX, 600), Math.min(CAPX, CAPX * (W - 230) / X.measureText(s).width)); font(px, 600); const w = X.measureText(s).width, y = CAPY, h = px * 1.7;
  X.save(); X.beginPath(); X.rect(0, y - h / 2 - 40, W, h + 80); X.clip(); X.translate(0, (1 - i) * h * 1.3);
  X.save(); X.fillStyle = 'rgba(30,33,39,.96)'; X.shadowColor = 'rgba(0,0,0,.35)'; X.shadowBlur = 30; X.shadowOffsetY = 10; rr(CX - w / 2 - px * .7, y - h / 2, w + px * 1.4, h, h / 2); X.fill(); X.restore();
  X.strokeStyle = 'rgba(255,255,255,.2)'; X.lineWidth = 1.5; rr(CX - w / 2 - px * .7, y - h / 2, w + px * 1.4, h, h / 2); X.stroke();
  X.fillStyle = COL.white; X.textAlign = 'center'; X.textBaseline = 'middle'; font(px, 600); X.fillText(s, CX, y + 2); X.restore();
  texts.push({ id: 'cap' + id, text: s, pass, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 });
}
const note = (s, light) => say('note', s, CX, V ? 1536 : 1048, V ? 32 : 28, light ? '#6A707C' : '#8B909A', { wt: 500, fam: 'Inter', pass: true });

// The feature's name: one place, one size, up for the whole shot. On a pill where a page fills the frame.
function title(s, light, pill, star, brief) {
  const px = 60, y = 66; font(px, 700); const w = X.measureText(s).width; if (pill) { X.save(); X.fillStyle = COL.fog; X.shadowColor = 'rgba(0,0,0,.25)'; X.shadowBlur = 24; rr(CX - w / 2 - 38, y - 47, w + 76, 94, 47); X.fill(); X.restore(); }
  say('name', s, CX, y + 2, px, light || pill ? COL.ink : COL.white, { wt: 700, pass: brief }); if (star) say(null, '*', CX + w / 2 + 6, y + 4, 44, light || pill ? '#6A707C' : '#9DA1AA', { wt: 600, align: 'left' });   // what it means is on the end card
}
let landed = false;                                                  // the shot before was a chapter card: this picture is already in place

/* ---------- a real page in a window ---------- */
const lerpR = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), r: lerp(a.r, b.r, t) });
const lerpV = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: Math.exp(lerp(Math.log(a.z), Math.log(b.z), t)) });
const tileR = (i) => ({ ...pos(i), w: TW, h: TH, r: 12 });
// view {x, y: the centre, in page pixels; z: screen pixels per page pixel}. Never shows past the page's edge.
function frame(img, r, view, dpr = 2) {
  const pw = img.width / dpr, ph = img.height / dpr, z = Math.max(view.z, r.w / pw, r.h / ph), vw = r.w / z, vh = r.h / z, sx = clamp(view.x - vw / 2, 0, pw - vw), sy = clamp(view.y - vh / 2, 0, ph - vh);
  return { sx, sy, vw, vh, z, at: (p) => [r.x + (p[0] - sx) * z, r.y + (p[1] - sy) * z] };
}
function page(img, r, view, dpr = 2, dark = false) {
  const f = frame(img, r, view, dpr);
  X.save(); X.shadowColor = dark ? 'rgba(0,0,0,.7)' : 'rgba(30,36,50,.28)'; X.shadowBlur = 60; X.shadowOffsetY = 22; X.fillStyle = dark ? '#000' : '#fff'; rr(r.x, r.y, r.w, r.h, r.r); X.fill(); X.restore();
  X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(img, f.sx * dpr, f.sy * dpr, f.vw * dpr, f.vh * dpr, r.x, r.y, r.w, r.h); X.restore();
  X.strokeStyle = dark ? 'rgba(255,255,255,.2)' : 'rgba(18,19,22,.14)'; X.lineWidth = 1.5; rr(r.x, r.y, r.w, r.h, r.r); X.stroke(); return f.at;
}
const card = (x, y, w, h, r, fill, shadow = 'rgba(30,36,50,.24)') => { X.save(); X.shadowColor = shadow; X.shadowBlur = 50; X.shadowOffsetY = 18; X.fillStyle = fill; rr(x, y, w, h, r); X.fill(); X.restore(); };
const ring = (x, y, w, h, k) => { if (k <= 0 || k >= 1) return; const g = 10 + 26 * eo(k); X.strokeStyle = `rgba(63,90,133,${1 - k})`; X.lineWidth = 6; rr(x - g, y - g, w + 2 * g, h + 2 * g, 18 + g); X.stroke(); };
const kick = (r, u, d = .2) => { if (landed && u < d + .1) return r; const a = 1 - eo(seg(u, 0, d)); return { ...r, y: r.y + a * 90 }; };   // a shot arrives with a short push, never a fade

/* ---------- the shots ---------- */
const S = {};
const clock0 = 3.5;                                                  // the wall's clock carries on from the opening
S.burst = { // one tab becomes 45
  cap: [[1.3, 9, '45 tabs open']],
  ptr: (d) => [[0, () => { const p = PLUS; return [p[0] + (V ? 170 : 260), p[1] + (V ? 240 : 230)]; }], [.36, () => PLUS, 1], [.62, null]],
  draw(u) {
    stage(false); const p = pos(MID), z0 = V ? 4.4 : 5.2, k = eio(seg(u, .45, 2.1)), z = Math.exp(lerp(Math.log(z0), 0, k)), cx = lerp(p.x + TW / 2, CX, k), cy = lerp(p.y + TH / 2, H / 2, k);
    wall({ x: cx, y: cy, z }, (i) => (u < born[i] || (i === MID && u < .85) ? null : { s: i === MID ? 1 : back(seg(u, born[i], born[i] + .24), 1.3), clock: u }));
    if (u < .9) { const e = eio(seg(u, .42, .88)), tr = { x: CX + (p.x - cx) * z, y: H / 2 + (p.y - cy) * z, w: TW * z, h: TH * z, r: 12 * z }; PLUS = browser(lerpR(WIN0, tr, e), 1 - e, IMG.a0); }
  },
  ev: () => [...born.map((t, i) => ({ t, type: 'spawn', i }))],
};
const WIN0 = V ? { x: 60, y: 430, w: 960, h: 1060, r: 30 } : { x: 310, y: 90, w: 1300, h: 780, r: 22 };
let PLUS = (() => { const s = WIN0.w / (V ? 960 : 1300), f = V ? 1.25 : 1; return [WIN0.x + 16 * s + 364 * f * s, WIN0.y + 37 * f * s]; })();

S.heat = { // six are used; the rest cost memory all the same
  cap: [[0, 2, 'You use 6']],
  draw(u) {
    const h = ss(seg(u, .3, 1.7)), t = clock0 + u; stage(false, 1 + h * .5);
    wall({ ...home, z: 1 + .05 * ss(seg(u, 0, 2)) }, (i) => { const j = Math.floor(u * 30), n = USED.indexOf(i), w = n >= 0 && u >= n * .05, shake = h * 4; return { s: n >= 0 ? 1 + .12 * Math.sin(Math.PI * seg(u, n * .05, n * .05 + .25)) : 1, clock: t * (1 + h * .3), heat: h, white: w, jx: (hash(i + j * 3) - .5) * shake, jy: (hash(i * 3 + j) - .5) * shake }; });
    if (u > .9) { const a = eo(seg(u, .9, 1.05)), bw = V ? 900 : 1240, bh = V ? 116 : 100, x = (W - bw) / 2, y = CY - bh / 2, f = .14 + .84 * eo(seg(u, .95, 1.95)), col = mix(COL.ember, COL.red, h);
      X.fillStyle = `rgba(3,3,4,${.5 * a})`; X.fillRect(0, 0, W, H); X.save(); X.translate(0, (1 - a) * 60);
      X.save(); X.shadowColor = col; X.shadowBlur = 100 * h; X.fillStyle = '#1B1C20'; rr(x, y, bw, bh, 28); X.fill(); X.restore(); X.save(); rr(x, y, bw, bh, 28); X.clip(); X.fillStyle = col; rr(x, y, bw * f, bh, 28); X.fill(); X.restore();
      font(V ? 54 : 48, 700); X.textAlign = 'left'; X.textBaseline = 'middle'; X.fillStyle = '#14100C'; X.fillText('Memory', x + 34, y + bh / 2 + 2); X.restore(); }
  },
  ev: () => [...USED.map((i, n) => ({ t: n * .05, type: 'use', n })), { t: .9, type: 'bar' }],
};
S.mark = { // hard stop; the diamond opens and is Gamblium; it goes into the pointer
  ptr: (d) => [[d * .97, () => [CX, CY]]], late: .9,
  draw(u, d) {
    const q = u < .75 ? u / 1.5 : u > d - .4 ? 1 - (d - u) / 1.5 : .5, cy = H / 2 - 30, open = ei(seg(q, .14, .3)), k = .72 * Math.exp(open * 3.8); X.fillStyle = COL.black; X.fillRect(0, 0, W, H);
    if (q > .14) { X.save(); if (q < .3) { diamond(CX, cy, k); X.clip(); } stage(true); X.restore(); }
    if (q < .3) { const L = 640 * k; X.save(); X.lineWidth = 6; X.strokeStyle = COL.white; X.shadowColor = COL.white; X.shadowBlur = 24; X.setLineDash([L * ss(seg(q, 0, .13)), L * 2]); diamond(CX, cy, k); if (q > 0) X.stroke(); X.restore(); }
    if (q > .28) { const a = back(seg(q, .28, .42), 1.4), o = ei(seg(q, .86, .97)); alpha(1 - seg(q, .95, .97), () => logo(IMG.light, CX, cy, (V ? 860 : 1080) * lerp(.7, 1, a) * (1 - o * .96))); }
    if (u > .5 && u < d - .3) { const i = eo(seg(u, .5, .66)); X.save(); X.beginPath(); X.rect(0, cy + 160, W, 110); X.clip(); say('mark', 'A Windows browser', CX, cy + 214 + (1 - i) * 100, 64, COL.ink, { pass: true }); X.restore(); }
  },
  ev: () => [{ t: 0, type: 'tap' }, { t: .21, type: 'iris' }, { t: .45, type: 'logo' }],
};
const frostAt = (i) => .2 + ((i % COLS) + Math.floor(i / COLS) * .35 + hash(i) * .6) / (COLS + ROWS * .35) * 1.3;
const sleepers = order.filter((i) => !used.has(i) && i !== CLICK).sort((a, b) => hash(a + 5) - hash(b + 5)).slice(0, 28), sleepAt = {}; sleepers.forEach((i, n) => { sleepAt[i] = 1.9 + n * .035; });
const calm = (i, u) => { const f = used.has(i) ? 0 : ss(seg(u, frostAt(i), frostAt(i) + .25)); return { light: true, white: used.has(i), clock: f > .2 ? 6 + frostAt(i) : 6 + u, frost: f, sleep: sleepAt[i] ? ss(seg(u, sleepAt[i], sleepAt[i] + .2)) : 0 }; };
const inTile = () => { const p = pos(CLICK); return [p.x + TW * .55, p.y + TH * .6]; };
S.frost = { // the rest pause; the ones left longest go to sleep
  cap: [[.2, 9, 'Unused tabs pause, then sleep']], name: 'Tab pausing', star: true, light: true,
  ptr: (d) => [[d - .7, inTile], [d - .1, inTile, 1]],
  draw(u, d) { stage(true); wall({ ...home, z: 1 }, (i) => ({ ...calm(i, u), s: back(seg(u, hash(i) * .1 - .12, .1 + hash(i) * .1), 1.2) * (1 - .06 * Math.sin(Math.PI * seg(u, frostAt(i), frostAt(i) + .25)) * !used.has(i)), crack: i === CLICK ? eo(seg(u, d - .1, d)) : 0 })); },
  ev: (d) => [{ t: 0, type: 'wall' }, ...[...Array(N).keys()].filter((i) => !used.has(i)).map((i) => ({ t: frostAt(i), type: 'frost', i, pan: (i % COLS) / (COLS - 1) * 2 - 1 })), ...sleepers.map((i, n) => ({ t: sleepAt[i], type: 'sleep', n })), { t: d - .1, type: 'crack' }],
};
const BOX = V ? { x: 300, y: 600, z: 1.61 } : { x: 718, y: 500, z: 2 }, END = V ? [252, 583] : [812, 498];
// The measured test, in one place (docs/features-diff.md). Brave's tab states were not recorded, so the blocks say nothing about them.
const TEST = { gb: [['Brave', 4.4], ['Gamblium', 1.8]], scale: 5, lines: ['Same 45 tabs, 6 in use, after 8 minutes', '16 GB laptop, 1 to 3 GB free once loaded. Both as installed, median of 3', '22 to 28 of Gamblium\'s tabs were asleep. They reload when opened'] };
const BLK = 40, BGAP = 11, GW = 15 * BLK + 14 * BGAP, TOP = 120, HALF = (n) => ({ x: n * W / 2, y: TOP, w: W / 2, h: 850 - TOP });
const blockY = (u) => lerp(400, 672, eio(seg(u, 1.25, 1.65)));      // the blocks land in the middle, then make room for the figures
const block = (n, i, u = 0) => { const b = HALF(n); return { x: b.x + (b.w - GW) / 2 + (i % 15) * (BLK + BGAP), y: blockY(u) + Math.floor(i / 15) * (BLK + BGAP), w: BLK, h: BLK, r: 9 }; };
S.comment = { // the paused tab, exactly as it was left: finish the sentence
  cap: [[.25, 9, 'Paused tabs keep your place']], name: 'Tab pausing', note: 'Sleeping tabs reload', light: true,
  ptr: (d) => [[.4, (u) => frame(IMG.a0, PIC, viewC(u)).at(END), 1], [.6, null]],
  draw(u, d) {
    stage(true); const a = eio(seg(u, 0, .24)), o = ei(seg(u, d - .22, d)); if (u < .24) wall(home, (i) => (i === CLICK ? null : calm(i, 9)));
    const n = u < .6 ? 0 : Math.min(5, 1 + Math.floor((u - .6) / .3)); let r = lerpR(tileR(CLICK), PIC, a); if (o) r = lerpR(r, block(1, 0), o); page(IMG['a' + n], r, a < 1 ? { ...BOX, z: 1 } : o ? { ...BOX, z: 1 } : viewC(u));
    if (u < .5) for (let k = 0; k < 16; k++) { const q = seg(u, 0, .5), an = k / 16 * 6.283 + hash(k), p = pos(CLICK), l = eo(q) * (260 + 300 * hash(k + 3)); alpha(1 - q, () => { X.save(); X.translate(p.x + TW / 2 + Math.cos(an) * l, p.y + TH / 2 + Math.sin(an) * l + q * q * 160); X.rotate(an + q * 4); X.fillStyle = k % 2 ? '#fff' : '#B4C2D8'; X.beginPath(); X.moveTo(0, -13); X.lineTo(11, 9); X.lineTo(-9, 11); X.fill(); X.restore(); }); }
  },
  ev: (d) => [{ t: 0, type: 'open' }, ...[...Array(12).keys()].map((n) => ({ t: .6 + n * .125, type: 'key', n })), { t: d - .22, type: 'close' }],
};
const viewC = (u) => lerpV({ ...BOX, z: V ? 1.6 : 1.12 }, { ...BOX, z: BOX.z * (1 + .05 * seg(u, .5, 4.3)) }, eio(seg(u, .2, .5)));
const BAR = V ? { x: 90, y: 900, w: 900, h: 60, r: 30 } : { x: 330, y: 570, w: 1260, h: 56, r: 28 };
const NAP = (i) => { const k = [...Array(N).keys()].filter((j) => !USED.includes(j) && j).sort((p, q) => hash(p + 5) - hash(q + 5)).indexOf(i); return k >= 0 && k < 28 ? 3.2 + k * .09 : 99; };   // 28 of the 45 slept in the median run; which ones is drawn
S.numbers = { // both sides alike until the bars grow; the bars take their length from the figures
  name: 'RAM in use', light: true,
  draw(u, d) {
    const o = eio(seg(u, d - .3, d)), g = eio(seg(u, 1.7, 3)); X.fillStyle = COL.fog; X.fillRect(0, 0, W, H);
    TEST.gb.forEach(([who, val], ours) => {
      const b = HALF(ours), cx = b.x + b.w / 2, x0 = b.x + (b.w - GW) / 2; X.save(); X.translate(-o * W / 2, 0); X.fillStyle = ours ? '#fff' : COL.black; X.fillRect(b.x, TOP, ours ? W : b.w, 850 - TOP);
      { const z = 1 + .07 * seg(u, 2.9, d); X.translate(cx, 470); X.scale(z, z); X.translate(-cx, -470); }   // the figures never stand still
      const soft = ours ? '#555B66' : '#9DA1AA'; say(null, who, cx, 194, 60, ours ? COL.ink : COL.white, { wt: 600 });
      if (u > .7) { const t = eo(seg(u, .7, 1.4)); X.fillStyle = ours ? '#E3E7EE' : '#26292E'; rr(x0, 540, Math.max(44, GW * t), 44, 22); X.fill(); for (let k = 0; k <= TEST.scale; k++) if (u > 1.62 + k * .04) say(null, k + (k === TEST.scale ? ' GB' : ''), x0 + 6 + (GW - 12) * k / TEST.scale, 618, 26, soft, { wt: 500, fam: 'Inter' }); }
      if (g) { X.fillStyle = ours ? '#3F5A85' : mix(COL.ember, COL.red, .35); rr(x0, 540, Math.max(44, GW * val * g / TEST.scale), 44, 22); X.fill(); const pop = 1 + .07 * Math.sin(Math.PI * seg(u, 2.95, 3.2)); X.save(); X.translate(cx, 384); X.scale(pop, pop); say(null, (val * g).toFixed(1) + ' GB', 0, 0, 220, ours ? COL.ink : mix(COL.ember, COL.red, .35)); X.restore(); texts.push({ id: 'n' + who, text: `${val} GB`, pass: true, x0: cx - 300, x1: cx + 300, y0: 280, y1: 490 }); }
      for (let i = 0; i < N; i++) { const first = ours && !i, t0 = (i % 15) * .03 + Math.floor(i / 15) * .12, q = first ? 1 : seg(u, t0, t0 + .28); if (q <= 0) continue; const e = block(ours, i, u), n = USED.indexOf(i), on = n >= 0 && u > .8 + n * .12, hop = on ? Math.sin(Math.PI * seg(u, .8 + n * .12, 1.1 + n * .12)) * 12 : 0; const zz = ours && n < 0 ? ss(seg(u, NAP(i), NAP(i) + .3)) : 0; X.globalAlpha = 1 - .62 * zz; X.fillStyle = on ? (ours ? '#3F5A85' : '#8FA3C4') : ours ? '#C4CAD5' : '#4A4E58'; rr(e.x, e.y - (1 - eo(q)) * 420 - hop, BLK, BLK, 9); X.fill(); X.globalAlpha = 1; if (zz) { X.strokeStyle = `rgba(120,132,152,${zz})`; X.lineWidth = 3; X.setLineDash([7, 6]); rr(e.x + 2, e.y + 2, BLK - 4, BLK - 4, 8); X.stroke(); X.setLineDash([]); } }
      X.restore();
    });
    if (o < .05) TEST.lines.forEach((s, n) => { const t = [.15, .7, 1.15][n]; if (u < t) return; const i = eo(seg(u, t, t + .2)), y = 898 + n * 62; X.save(); X.beginPath(); X.rect(0, y - 31, W, 62); X.clip(); say('cond' + n, s, CX, y + (1 - i) * 60, 44, n ? '#555B66' : COL.ink, { wt: n ? 500 : 600, fam: 'Inter' }); X.restore(); });
  },
  ev: (d) => [{ t: 0, type: 'whip' }, ...USED.map((i, n) => ({ t: .8 + n * .12, type: 'use', n })), { t: 3, type: 'digit', n: 1 }, { t: d - .3, type: 'whip' }],
};
// Downloads, three ideas. The race is the README's own test: one 421 MiB file, the same line, one run each; aria2 with its 16 connections.
const RACE = [['Gamblium', 8.6, '#3F5A85'], ['aria2', 8.8, '#8FA3C4']], RACED = 1.6;
S.race = {
  cap: [[.5, 9, 'About as fast as aria2']], name: 'Downloads', light: true,
  draw(u) {
    stage(true); card(160, 150, 1600, 700, 34, '#fff'); RACE.forEach(([who, v, col], n) => { const y = 250 + n * 250, w = 1420 * v / 10 * eio(seg(u, .2, RACED)); say(null, who, 250, y, 64, COL.ink, { align: 'left', wt: 700 }); alpha(seg(u, RACED - .1, RACED + .05), () => { font(64, 700); const t = v.toFixed(1) + ' MiB/s'; say(null, t, 1670 - X.measureText(t).width, y, 64, n ? '#5B6B86' : col, { align: 'left', wt: 700 }); });
      X.fillStyle = '#E3E7EE'; rr(250, y + 60, 1420, 70, 35); X.fill(); if (w > 70) { X.save(); rr(250, y + 60, w, 70, 35); X.clip(); X.fillStyle = col; X.fillRect(250, y + 60, w, 70); X.fillStyle = 'rgba(255,255,255,.2)'; for (let k = -1; k < 12; k++) rr(250 + (k + (u * v / 7) % 1) * 130, y + 83, 70, 24, 12), X.fill(); X.restore(); } });
    say(null, 'Same 421 MiB file, same line, one run each. aria2, a download tool, with 16 connections', CX, 775, 34, '#555B66', { wt: 500, fam: 'Inter' });
  },
  ev: () => [{ t: 0, type: 'whip' }, { t: .2, type: 'lane', n: 1 }, { t: .3, type: 'lane', n: 3 }, { t: RACED, type: 'keep' }],
};
const LISTV = { x: 655, y: 270, z: 1.9 };
S.magnet = { // the real Downloads page with sample rows; a magnet link joins the same list
  cap: [[.5, 9, 'Torrents and magnet links, built in', true]], name: 'Downloads', star: true, light: true,
  ptr: () => [[.35, () => frame(IMG['li-1!'], PIC, LISTV).at([SPOT['li-box'].x + 300, SPOT['li-box'].y + 18])], [.95, () => frame(IMG['li-1!'], PIC, LISTV).at([SPOT['li-go'].x + 50, SPOT['li-go'].y + 18]), 1], [1.5, null]],
  draw(u) { stage(true); page(IMG[u < .35 ? 'li-0!' : u < 1 ? 'li-1!' : `li-${Math.min(10, 2 + Math.floor((u - 1) / .2))}!`], PIC, { ...LISTV, z: LISTV.z * (1 + .03 * seg(u, 0, 3)) }); },
  ev: () => [{ t: .35, type: 'key' }, { t: 1, type: 'pop' }],
};
// Filmed for real: a file only a signed-in member gets, stopped, continued and finished. Beside it, the site it came from.
const SGN = { x: 160, y: 128, w: 620, h: 744, r: 24 }, SGR = { x: 820, y: 128, w: 940, h: 744, r: 24 }, SGV = { x: 300, y: 300, z: 1.6 }, STOPT = .5, GOT = 1.5, DONET = 5;
S.signed = {
  cap: [[GOT, 3.5, 'Resumes, even behind a login', true], [3.5, 9, 'Login encrypted, gone within a day', true]], name: 'Downloads', star: true, light: true,
  ptr: () => { const at = (k) => () => { const s = SPOT[k]; return frame(IMG['lg-stop-v!'], SGR, SGV).at([s.x + s.w / 2, s.y + s.h / 2]); }; return [[STOPT, at('lg-pause-v'), 1], [GOT, at('lg-resume-v'), 1], [2.2, null]]; },
  draw(u) { stage(true); page(IMG['lg-site!'], SGN, { x: 470, y: 230, z: 1.3 }); page(IMG[(u < STOPT ? ['lg-run-1-v', 'lg-run-2-v'][+(u > .25)] : u < GOT ? 'lg-stop-v' : u < DONET ? `lg-on-${Math.min(4, 1 + Math.floor((u - GOT) / .875))}-v` : 'lg-done-v') + '!'], SGR, SGV); },
  ev: () => [{ t: STOPT, type: 'drop' }, { t: GOT, type: 'keep' }, { t: DONET, type: 'done' }],
};
const DARKT = 1;
S.darkweb = { // the same page twice, really darkened by the browser; its picture keeps its colours
  name: 'Dark for light-only sites', star: true, brief: true, light: (u) => u < DARKT,
  draw(u, d) { const k = seg(u, DARKT, DARKT + .12), vw = { x: 720, y: 330, z: 1.12 * (1 + .04 * seg(u, 0, d)) }; stage(u < DARKT); page(IMG['dk-light!'], PIC, vw); if (k) alpha(k, () => page(IMG['dk-dark!'], PIC, vw, 2, true)); },
  ev: () => [{ t: 0, type: 'whip' }, { t: DARKT, type: 'pop' }],
};
const V0 = V ? { x: 300, y: 400, z: 1.6 } : { x: 720, y: 407, z: 1 }, V1 = V ? { x: 390, y: 420, z: 2.15 } : { x: 730, y: 330, z: 1.95 };
const RC = [V ? 311 : 741, V ? 278 : 154], ITEM = { save: V ? [400, 435] : [800, 311], text: V ? [410, 467] : [810, 343] };
S.video = { // right-click a video, keep it
  name: 'Built-in video downloader', star: true, light: true,
  ptr: (d) => [[.45, (u) => frame(IMG.video, PIC, vv(u)).at(RC), 1], [1.1, (u) => frame(IMG.video, PIC, vv(u)).at(ITEM.save), 1], [2, () => sheet().at([413, 352]), 1], [2.43, null]],
  draw(u, d) {
    stage(true); const g = landed ? 0 : 1 - eo(seg(u, 0, .16)); page(u >= .55 && u < 1.3 ? IMG['video-menu'] : IMG.video, { ...PIC, y: PIC.y + g * 70 }, vv(u));
    if (u >= 1.3 && u < 2.16) { const r = sheet(), a = back(seg(u, 1.3, 1.45), 1.2); X.save(); rr(PIC.x, PIC.y, PIC.w, PIC.h, PIC.r); X.clip(); X.fillStyle = 'rgba(20,24,30,.45)'; X.fillRect(0, 0, W, H); X.restore(); X.save(); X.translate(CX, CY); X.scale(lerp(.8, 1, a), lerp(.8, 1, a)); X.translate(-CX, -CY); card(r.x, r.y, r.w, r.h, 30, '#fff'); rr(r.x, r.y, r.w, r.h, 30); X.save(); X.clip(); X.drawImage(IMG.save, 0, 0, 920, 768, r.x, r.y, r.w, r.h); X.restore(); X.restore(); }
    if (u >= 2.16) { const a = back(seg(u, 2.16, 2.36), 1.5), q = ei(seg(u, d - .45, d - .05)), w = V ? 800 : 860, h = 150, y = CY - h / 2 + q * H; X.save(); X.translate(CX, y + h / 2); X.scale(a, a); card(-w / 2, -h / 2, w, h, 36, COL.ink, 'rgba(0,0,0,.5)'); X.fillStyle = '#3C8A5B'; X.beginPath(); X.arc(-w / 2 + 82, 0, 38, 0, 7); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = 8; X.lineCap = 'round'; X.lineJoin = 'round'; X.beginPath(); X.moveTo(-w / 2 + 65, 1); X.lineTo(-w / 2 + 78, 15); X.lineTo(-w / 2 + 100, -13); X.stroke(); say(null, 'Lecture 4.mp4', -w / 2 + 146, -24, 46, '#fff', { align: 'left' }); say(null, '1080p, saved to Downloads', -w / 2 + 146, 30, V ? 38 : 36, '#B9BEC9', { align: 'left', wt: 500, fam: 'Inter' }); X.restore(); }
  },
  ev: (d) => [{ t: 0, type: 'open' }, { t: 1.3, type: 'pop' }, { t: 2.16, type: 'done' }, { t: d - .45, type: 'close' }],
};
const vv = (u) => lerpV(V0, V1, eio(seg(u, .3, .6)));
const sheet = () => { const k = V ? 2 : 1.9, w = 460 * k, h = 384 * k, x = CX - w / 2, y = CY - h / 2; return { x, y, w, h, at: (p) => [x + p[0] * k, y + p[1] * k] }; };
// The sign in the sample video, in page pixels: its words are read off the frame.
const SIGN = [['Ferry times', 385, 104, 500], ['First boat', 562, 68, 740], ['Every hour', 666, 68, 740], ['Last boat', 770, 68, 740]], WORDS = ['Ferry times', 'First boat 06:40', 'Every hour until 18:40', 'Last boat 19:15'];
const READ = (i) => 1.1 + i * .25;
S.frame = {
  name: 'Copy text from video', star: true, light: true,
  ptr: (d) => [[.25, () => frame(IMG.video, PIC, V1).at(RC), 1], [.75, () => frame(IMG.video, PIC, V1).at(ITEM.text), 1], [1.05, null]],
  draw(u, d) {
    stage(true); const vw = lerpV(V1, { x: 729, y: 360, z: 1.75 }, eio(seg(u, .78, 1.0))), at = page(u >= .25 && u < .78 ? IMG['video-menu'] : IMG.video, PIC, vw), z = vw.z, sc = 1080 / 2560;
    if (u < .95) return; const cx = 1130, cy = 210, a = back(seg(u, .95, 1.1), 1.2);
    if (a > 0) { X.save(); X.translate(cx + 290, cy + 230); X.scale(a, a); X.translate(-cx - 290, -cy - 230); card(cx, cy, 590, 450, 28, '#fff', 'rgba(0,0,0,.4)'); X.restore(); }
    SIGN.forEach(([s, y, h, w], i) => { const t = READ(i), p = at([180 + 372 * sc, 94 + (y + h * .1) * sc]), bw = w * sc * z, bh = h * 1.25 * sc * z, k = eo(seg(u, t, t + .16)); if (!k) return; X.fillStyle = 'rgba(143,163,196,.55)'; rr(p[0], p[1], bw * k, bh, 8); X.fill();
      X.save(); X.globalAlpha = eo(seg(u, t + .06, t + .2)); say(null, WORDS[i], cx + 48, cy + 86 + i * 92 + (i ? 16 : 0), i ? 44 : 58, COL.ink, { align: 'left', wt: i ? 500 : 700, fam: i ? 'Inter' : 'InterTight' }); X.restore(); });
  },
  ev: () => [...[0, 1, 2, 3].map((n) => ({ t: READ(n), type: 'lane', n })), { t: 2.05, type: 'done' }],
};
const P0 = V ? { x: 333, y: 242, z: 2.4 } : { x: 800, y: 345, z: 1.9 }, P1 = { x: 800, y: 690, z: 1.9 }, P2 = { x: 270, y: 135, z: 3.56 }, near2 = (fx) => { const a = SPOT['x-phone'], b = SPOT['x-phone-end']; return [a.x - 420 + (b.x + b.w - a.x) * fx, a.y - 500 + a.h * .5]; };   // in the close-up's own pixels: it was cut from (420, 500)
const PR = V ? { ...PIC, y: 560, h: 600 } : PIC;
S.pdf = { // type over a word, black out a number (it leaves the file: capture-tour.mjs checks the saved copy), sign last
  cap: [[3.5, 5.25, 'Redacted for good', true]], name: 'PDF editor', star: true, light: true,
  ptr: () => { const near = (fx) => () => frame(IMG.pdfA, FULL, P2, 4).at(near2(fx)); return [[.5, () => frame(IMG['pdf-type-0'], PR, P0).at(spot('pdf-word')), 1], [.8, null], [3, near(0)], [3.5, near(1.04)], [4, null], [5.75, () => frame(IMG['pdf-sign'], PIC, { x: 720, y: 405, z: 1.7 }).at(spot('pdf-ok')), 1], [6.2, null]]; },
  draw(u) {
    stage(true);
    if (u < 2.6) { const n = Math.floor((u - .75) / .125); page(IMG[u < .54 ? 'pdf-edit' : u < 1.6 ? 'pdf-type-' + clamp(n, 0, 6) : 'pdf-edited'], kick(PR, u), lerpV(P0, { ...P0, z: P0.z * 1.05 }, seg(u, 0, 2.6))); }
    else if (u < 5.25) { const done = u >= 3.5, vw = { ...P2, z: P2.z * (1 + .05 * seg(u, 2.6, 5.25)) }, f = frame(IMG.pdfA, FULL, vw, 4); page(done ? IMG.pdfB : IMG.pdfA, FULL, vw, 4); if (!done && u > 3) { const p0 = f.at(near2(0)), p1 = f.at(near2(1)), h = SPOT['x-phone'].h * f.z, k = eio(seg(u, 3.23, 3.5)); X.fillStyle = '#000'; X.fillRect(p0[0] - 6, p0[1] - h * .5, (p1[0] - p0[0] + 12) * k, h); } }
    else if (u < 5.85) page(IMG['pdf-sign'], kick(PIC, u - 5.25, .14), { x: 720, y: 405, z: 1.7 }); else page(IMG['x-pdf-signed!'], PIC, lerpV({ ...P1, z: 1.5 }, P1, eo(seg(u, 5.85, 6.15))));
  },
  ev: () => [...[0, 1, 2, 3, 4, 5].map((n) => ({ t: .875 + n * .125, type: 'key', n })), { t: 2.6, type: 'whip' }, { t: 3.5, type: 'drop' }, { t: 5.25, type: 'pop' }, { t: 5.85, type: 'done' }],
};
const M = V ? { x: 300, y: 260, z: 1.75 } : { x: 487, y: 235, z: 1.75 }, MST = ['m-q', 'm-go', 'm-link', 'm-add'], MT = [.5, 1, 1.5, 1.75], STOP = 2.25, PLAY = 2.4, RT = [2.75, 3.25, 3.75, 4], DONE = 4.25;
const mbar = () => { const k = V ? 2.6 : 2.2, s = SPOT['m-stop' + v], w = 236 * k, h = 48 * k; return { k, s, w, h, x: CX - w / 2, y: PIC.y + PIC.h - h - 34 }; };
S.macro = { // show it once; it does the rest
  cap: [[.1, 2.4, 'Show it once'], [2.45, 9, 'It does the rest']], name: 'Macros', star: true, light: true,
  ptr: () => [...MST.map((s, i) => [MT[i], () => frame(IMG['macro-1'], PIC, M).at(spot(s, i ? .5 : .3)), 1]), [STOP, () => { const b = mbar(); return [b.x + b.w - 32 * b.k, b.y + b.h / 2]; }, 1], [2.6, null]],
  draw(u, d) {
    stage(true); if (u >= DONE) { page(IMG['macro-8!'], kick(PIC, u - DONE, .16), V ? { x: 490, y: 700, z: 2.1 } : { x: 625, y: 672, z: 2.2 }); return; }
    const again = u >= PLAY, T0 = again ? RT : MT, n = T0.filter((t) => u >= t + .16).length; page(IMG['macro-' + (n + 1)], kick(PIC, u), M); const f = frame(IMG['macro-1'], PIC, M);
    { const b = mbar(), img = IMG['macro-' + (n + 1)]; // the page's own recording bar sits below this close view; bring it into it
      if (!again) { X.save(); rr(b.x, b.y, b.w, b.h, b.h / 2); X.clip(); X.drawImage(img, (b.s.x - 164) * 2, (b.s.y - 1) * 2, 472, 92, b.x, b.y, b.w, b.h); X.restore(); } }
    if (again) MST.forEach((s, i) => { const q = SPOT[s + v], p = f.at([q.x, q.y]); ring(p[0], p[1], q.w * f.z, q.h * f.z, seg(u, T0[i] - .08, T0[i] + .16)); });
  },
  ev: () => [{ t: 0, type: 'whip' }, { t: 2.4, type: 'pop' }, ...RT.map((t, n) => ({ t, type: 'step', n })), { t: DONE, type: 'done' }],
};
S.watch = { // a price falls while you do something else
  cap: [[.2, 9, 'Tells you when it changes']], name: 'Page watcher', star: true, light: true,
  draw(u, d) {
    stage(true); const f = eio(seg(u, 1.45, 1.7)), o = 0, y = 470, near = 1 + .04 * seg(u, 0, d); X.save(); X.translate(CX, y); X.scale(near, near); X.translate(-CX, -y); X.save(); X.translate(CX, y); X.scale((1 - o) * (landed ? 1 : back(seg(u, -.1, .12), 1.2)), 1); X.translate(-CX, -y); card(CX - 620, 190, 1240, 560, 44, '#fff'); font(56, 600, 'Georgia'); say(null, 'The Monsoon Atlas', CX - 540, 290, 60, COL.ink, { align: 'left', fam: 'Georgia' }); say(null, 'Paper Lane Books', CX - 540, 362, 36, '#6A707C', { align: 'left', wt: 500, fam: 'Inter' });
    X.save(); X.beginPath(); X.rect(CX - 560, 420, 1120, 280); X.clip(); say(null, '₹2,999', CX - 540, 565 - f * 290, 230, COL.ink, { align: 'left' }); say(null, '₹2,499', CX - 540, 565 + (1 - f) * 290, 230, '#23603C', { align: 'left' }); X.restore();
    X.restore(); const a = back(seg(u, 1.9, 2.1), 1.1) * (1 - o); if (a > 0) { const w = 800, h = 150, x = W - 70 - w * a, yy = 128; card(x, yy, w, h, 26, COL.ink, 'rgba(0,0,0,.4)'); X.save(); X.fillStyle = '#C9D3E6'; diamond(x + 78, yy + 75, .3); X.fill(); X.restore(); say(null, 'Changed: The Monsoon Atlas', x + 140, yy + 52, 40, '#fff', { align: 'left' }); say(null, 'Now: ₹2,499', x + 140, yy + 102, 34, '#B9BEC9', { align: 'left', wt: 500, fam: 'Inter' }); }
    X.restore();
  },
  ev: () => [{ t: 0, type: 'whip' }, { t: 1.5, type: 'drop2' }, { t: 1.9, type: 'ping' }],
};
function phoneBody(x, y, w, h) { card(x, y, w, h, 56, '#101114', 'rgba(20,24,34,.4)'); X.fillStyle = '#F7F8FA'; rr(x + 16, y + 16, w - 32, h - 32, 42); X.fill(); X.fillStyle = '#101114'; rr(x + w / 2 - 50, y + 32, 100, 22, 11); X.fill(); }
const photo = (x, y, w, r = 16) => { const h = w * 9 / 16; X.save(); X.shadowColor = 'rgba(20,24,34,.35)'; X.shadowBlur = 34; X.shadowOffsetY = 12; X.fillStyle = '#fff'; rr(x, y, w, h, r); X.fill(); X.restore(); X.save(); rr(x, y, w, h, r); X.clip(); const s = SPOT.video; X.drawImage(IMG['video!'], s.x * 2, s.y * 2, s.w * 2, s.h * 2, x, y, w, h); X.restore(); };
S.phone = { // scan, and the page's picture crosses to the phone
  cap: [[.3, 9, 'No app, no account']], name: 'Send to phone', star: true, light: true,
  draw(u, d) {
    stage(true); const L = { x: 170, y: 140, w: 980, h: 720 }, F = { x: 1310, y: 112, w: 400, h: 760 }, a = .5 * (1 - eo(seg(u, 0, .22))), on = u >= .85;
    card(L.x, L.y, L.w, L.h, 30, '#fff'); X.fillStyle = '#EDF0F5'; X.beginPath(); X.roundRect(L.x, L.y, L.w, 60, [30, 30, 0, 0]); X.fill(); X.fillStyle = '#B9BEC9'; for (let i = 0; i < 3; i++) { X.beginPath(); X.arc(L.x + 40 + i * 30, L.y + 30, 9, 0, 7); X.fill(); }
    const q = 440, qx = L.x + L.w / 2 - q / 2, qy = L.y + 60 + (L.h - 60 - q) / 2; if (!on) { X.imageSmoothingEnabled = false; X.drawImage(IMG.qr, qx, qy, q, q); X.imageSmoothingEnabled = true; }
    X.save(); X.translate(a * 500, 0); phoneBody(F.x, F.y, F.w, F.h);
    if (!on) { const m = seg(u, .3, .8), z = F.w - 130, bx = F.x + 65, by = F.y + F.h / 2 - z / 2; X.imageSmoothingEnabled = false; X.drawImage(IMG.qr, bx + 30, by + 30, z - 60, z - 60); X.imageSmoothingEnabled = true; X.strokeStyle = COL.deep; X.lineWidth = 8; for (const [px, py, sx, ssy] of [[bx, by, 1, 1], [bx + z, by, -1, 1], [bx, by + z, 1, -1], [bx + z, by + z, -1, -1]]) { X.beginPath(); X.moveTo(px + sx * 44, py); X.lineTo(px, py); X.lineTo(px, py + ssy * 44); X.stroke(); } X.fillStyle = COL.deep; X.fillRect(bx, by + z * m, z, 5); }
    X.restore(); if (!on) return;
    const pop = back(seg(u, .85, 1), 1.4), mx = L.x + L.w * lerp(.73, .5, eio(seg(u, 1.6, 1.95))), my = L.y + 330; X.save(); X.translate(mx, my); X.scale(pop, pop); X.fillStyle = '#3C8A5B'; X.beginPath(); X.arc(0, 0, 56, 0, 7); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = 11; X.lineCap = 'round'; X.lineJoin = 'round'; X.beginPath(); X.moveTo(-23, 0); X.lineTo(-6, 19); X.lineTo(26, -19); X.stroke(); X.restore(); say(null, 'Phone connected', mx, my + 110, 52, COL.ink);
    // the same crop of the page on both sides; on the phone it then scrolls under a thumb
    const g = eio(seg(u, 1.3, 1.85)), S0 = { x: L.x + 50, y: L.y + 90, w: 330, h: 600, r: 16 }, S1 = { x: F.x + 16, y: F.y + 16, w: F.w - 32, h: F.h - 32, r: 42 }, R = lerpR(S0, S1, g), im = IMG['guide-long!'], vw = 1000, vh = vw * R.h / R.w, sy = 74 + 606 * eio(seg(u, 2.2, d - .1));
    R.y -= Math.sin(Math.PI * g) * 50; card(R.x, R.y, R.w, R.h, R.r, '#fff', g < 1 ? undefined : 'transparent'); X.save(); rr(R.x, R.y, R.w, R.h, R.r); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(im, 220 * 2, sy * 2, vw * 2, vh * 2, R.x, R.y, R.w, R.h); X.restore();
    if (g === 1) { X.fillStyle = '#101114'; rr(F.x + F.w / 2 - 50, F.y + 32, 100, 22, 11); X.fill(); }
  },
  ev: () => [{ t: .05, type: 'whip' }, { t: .85, type: 'keep' }, { t: 1.4, type: 'send' }, { t: 1.85, type: 'done' }],
};
const CMDS = ['gamblium-cli research open books.example', 'gamblium-cli research login'], ASKT = 2.75;
const ASKY = 28, askR = () => { const k = 2.4, w = 560 * k, h = 303 * k; return { k, w, h, x: CX - w / 2, y: CY - h / 2 }; };   // the question down to the time buttons
function askCard(u, d) {
  const r = askR(), a = back(seg(u, 0, .18), 1.1), f = 0; X.save(); X.translate(CX, CY); X.scale(lerp(.86, 1, a), lerp(.86, 1, a)); X.translate(-CX, -CY); X.save(); X.shadowColor = 'rgba(190,200,222,.3)'; X.shadowBlur = 90; X.fillStyle = '#EEF0F3'; rr(r.x, r.y, r.w, r.h, 36); X.fill(); X.restore(); X.save(); rr(r.x, r.y, r.w, r.h, 36); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(IMG.ask, 0, ASKY * 2, 1120, 606, r.x, r.y, r.w, r.h); X.restore(); X.restore();
  const b = SPOT['ask-1h']; if (u >= 2.05) { X.fillStyle = '#121316'; const g = f, x = r.x + b.x * r.k, y = r.y + (b.y - ASKY) * r.k, q = lerpR({ x, y, w: b.w * r.k, h: b.h * r.k, r: 18 }, { x: -80, y: -80, w: W + 160, h: H + 160, r: 0 }, g); rr(q.x, q.y, q.w, q.h, q.r); X.fill(); if (!f) say(null, '1 hour', x + b.w * r.k / 2, y + b.h * r.k / 2 + 1, 15 * r.k, '#fff', { fam: 'Inter' }); }
}
const ask1 = (u) => { const r = askR(), b = SPOT['ask-1h']; return [r.x + (b.x + b.w / 2) * r.k, r.y + (b.y - ASKY + b.h / 2) * r.k]; };
S.agent = { // an agent drives a browser with no window; the person is asked
  cap: [[ASKT, 9, 'Your AI asks first']], name: 'Built for AI agents', star: true,
  ptr: () => [[ASKT + 2.05, ask1, 1]],
  draw(u, d) {
    stage(false); if (u >= ASKT) return askCard(u - ASKT, d - ASKT);
    card(160, 130, 1600, 240, 30, '#101114', 'rgba(0,0,0,.6)'); X.strokeStyle = 'rgba(255,255,255,.2)'; X.lineWidth = 1.5; rr(160, 130, 1600, 240, 30); X.stroke();
    [[.1, .8], [1.6, 2.3]].forEach(([a, b], n) => { if (u < a) return; const s = CMDS[n], c = Math.floor(s.length * seg(u, a, b)); say(null, '>', 210, 204 + n * 92, 46, '#8FA3C4', { align: 'left', fam: 'monospace' }); const w = say(null, s.slice(0, c), 252, 204 + n * 92, 46, '#F2F4F8', { align: 'left', fam: 'monospace', wt: 500 }); if (u < b + .2) { X.fillStyle = '#F2F4F8'; X.fillRect(258 + w, 180 + n * 92, 22, 48); } });
    if (u > .9) { const a = eo(seg(u, .9, 1.1)), r = { x: 420, y: 402, w: 1080, h: 468, r: 26 }; X.save(); X.globalAlpha = .62 * a; rr(r.x, r.y, r.w, r.h, r.r); X.clip(); const f = frame(IMG['macro-1'], r, { x: 530, y: 190, z: 1.45 }); X.drawImage(IMG['macro-1'], f.sx * 2, f.sy * 2, f.vw * 2, f.vh * 2, r.x, r.y, r.w, r.h); X.restore(); X.save(); X.setLineDash([22, 16]); X.lineDashOffset = -u * 60; X.strokeStyle = '#C9D3E6'; X.lineWidth = 4; rr(r.x, r.y, r.w, r.h, r.r); X.stroke(); X.restore(); }
  },
  ev: (d) => [...(V ? [] : [...[...Array(14).keys()].map((n) => ({ t: .1 + n * .05, type: 'key', n })), { t: .9, type: 'pop' }, ...[...Array(11).keys()].map((n) => ({ t: 1.6 + n * .06, type: 'key', n }))]), { t: ASKT, type: 'ping' }],
};
const PT = [[0, 'a01'], [.2, 'a02'], [.38, 'a03'], [.56, 'a04'], [.74, 'a05'], [.92, 'a06'], [1.45, 'a07']];
S.pentest = { // recorded earlier on our own practice server; nothing is tested for this film
  cap: [[.2, 9, 'For your own sites']], name: 'Security testing', star: true,
  ptr: () => [[1.35, () => frame(IMG['pt-a06'], PIC, Q0, 1).at([176, 47]), 1], [2, null]],
  draw(u, d) {
    stage(false); const n = PT.filter(([t]) => u >= t).pop()[1];
    page(IMG['pt-' + n], u < 1.45 ? kick(PIC, u) : lerpR(PIC, PR, eo(seg(u, 1.45, 1.8))), u < 1.45 ? Q0 : lerpV(Q0, V ? { x: 160, y: 166, z: 3 } : { x: 296, y: 160, z: 2.7 }, eo(seg(u, 1.45, 1.8))), 1, true);
  },
  ev: () => [{ t: 0, type: 'whip' }, ...PT.slice(1, 6).map(([t], n) => ({ t, type: 'step', n })), { t: 1.45, type: 'pop' }],
};
const Q0 = V ? { x: 235, y: 160, z: 2.05 } : { x: 370, y: 140, z: 2.15 };
const GRID = [['ti-shields!', 'Ad blocking, by Brave', 695, 205, 1.12], ['video!', 'Text from a picture', 430, 330, .82], ['commandbar!', 'Command bar', 160, 85, 1.25], ['pt-a07', 'Security testing', 135, 75, 1.75], ['t-look!', 'Four themes', 735, 432, 1.02], ['t-organize!', 'PDF merge, reorder', 180, 160, 1], ['t-lock!', 'PDF lock', 640, 372, .95], ['t-shortcuts!', 'Your own shortcuts', 838, 312, 2.3], ['x-schedule!', 'Scheduled macros', 412, 446, 1.5], ['newtab-light!', 'New Tab cards', 480, 200, .8], ['ti-tor!', 'Tor in normal windows', 300, 42, 2.6], ['x-compress!', 'PDF compress', 66, 640, 2.9]];
S.grid = {
  draw(u, d) {
    const n = V ? 6 : 12, c = V ? 2 : 4, gw = V ? 470 : 420, gh = V ? 400 : 296, gx = 24, rows = n / c, x0 = CX - (c * gw + (c - 1) * gx) / 2, y0 = (V ? CY : H / 2) - (rows * gh + (rows - 1) * gx) / 2, step = V ? .09 : .1, f0 = d - .5; stage(false);
    GRID.slice(0, n).forEach(([k, s, px, py, z], i) => { const t0 = Math.max(0, i - c + 1) * step - .18, a = back(seg(u, t0, t0 + .18), 1.3), f = ei(seg(u, f0 + (n - 1 - i) * .012, d - .1)); if (u < t0 || f >= 1) return; const x = x0 + (i % c) * (gw + gx), y = y0 + Math.floor(i / c) * (gh + gx), cx = lerp(x + gw / 2, CX, f), cy = lerp(y + gh / 2, CYE, f), sc = a * (1 - f * .92);
      X.save(); X.translate(cx, cy); X.scale(sc, sc); X.fillStyle = '#17191D'; rr(-gw / 2, -gh / 2, gw, gh, 24); X.fill(); X.save(); rr(-gw / 2, -gh / 2, gw, gh, 24); X.clip(); const R = { x: -gw / 2, y: -gh / 2, w: gw, h: gh - 76 }, fr = frame(IMG[k], R, { x: px, y: py, z }); X.drawImage(IMG[k], fr.sx * 2, fr.sy * 2, fr.vw * 2, fr.vh * 2, R.x, R.y, R.w, R.h); X.restore(); X.strokeStyle = 'rgba(255,255,255,.22)'; X.lineWidth = 1.5; rr(-gw / 2, -gh / 2, gw, gh, 24); X.stroke(); say(null, s, 0, gh / 2 - 37, V ? 42 : 36, COL.white); X.restore(); texts.push({ id: 'g' + i, text: s, pass: true, x0: x, x1: x + gw, y0: y, y1: y + gh }); });
    const g = eo(seg(u, d - .22, d)); if (g > 0) { X.save(); X.fillStyle = COL.white; X.shadowColor = COL.white; X.shadowBlur = 40; diamond(CX, CYE, .75 * g); X.fill(); X.restore(); }
  },
  ev: (d) => [...Array((V ? 6 : 12)).keys()].map((n) => ({ t: Math.max(0, n - (V ? 1 : 3)) * (V ? .09 : .1), type: 'step', n })).concat([{ t: d - .5, type: 'fold', n: 0 }]),
};
const CYE = H * .4;
S.end = {
  draw(u) {
    stage(false); const a = back(seg(u, -.06, .24), 1.2); const cx0 = CX - 940 * .43;
    for (let i = 0; i < 18; i++) { const t0 = i * .05, q = ei(seg(u, t0, t0 + .7)); if (u < t0 || q >= 1) continue; const an = i / 18 * 6.283 * 5 + .4, l = 1100 * (1 - q), k = .16 + .9 * (1 - q); X.save(); X.globalAlpha = .85 * Math.min(1, (u - t0) * 8); X.translate(cx0 + Math.cos(an) * l, CYE + Math.sin(an) * l * .7); X.scale(k, k); X.fillStyle = '#24272D'; rr(-88, -66, 176, 132, 12); X.fill(); X.fillStyle = '#3A3F48'; X.fillRect(-70, -30, 140, 14); X.fillRect(-70, 0, 100, 14); X.restore(); }
    alpha(1, () => logo(IMG.dark, CX, CYE, (V ? 820 : 940) * lerp(.7, 1, a)));
    const row = (id, s, y, px, at, col, o) => { if (u < at) return; const i = eo(seg(u, at, at + .16)); X.save(); X.beginPath(); X.rect(0, y - px * .75, W, px * 1.5); X.clip(); X.translate(0, (1 - i) * px * 1.5); say(null, s, CX, y, px, col, o); X.restore(); font(px, o?.wt || 600, o?.fam); const w = X.measureText(s).width; texts.push({ id, text: s, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 }); };
    row('end1', 'A Windows browser built on Brave', CYE + 178, 60, .3, COL.white); row('end2', 'Free and open source', CYE + 268, 46, .55, '#9DA1AA', { wt: 500 }); row('end3', 'github.com/JuteBags/Gamblium-open-source', CYE + (V ? 420 : 390), V ? 46 : 44, .8, COL.white, { wt: 500, fam: 'Inter' });
    alpha(seg(u, 1.1, 1.3), () => { say(null, '* Illustration, sample page or shortened', CX, H - 90, 26, '#8B909A', { wt: 500, fam: 'Inter' }); say(null, 'Music: "Startup" by Alex-Productions, CC BY 3.0, shortened', CX, H - 48, 26, '#8B909A', { wt: 500, fam: 'Inter' }); });   // the finished film's music, laid outside this repository
  },
  ev: () => [{ t: 0, type: 'end' }],
};

/* ---------- shots new in version 3 ---------- */
const ROWS3 = [442, 502.5, 564], TILE3 = [[257, 188], [447, 154], [607, 140]], MAPR = { x: 160, y: 128, w: 1600, h: 108, r: 24 }, NAMER = { x: 160, y: 262, w: 890, h: 610, r: 24 }, MEMR = { x: 1076, y: 262, w: 684, h: 610, r: 24 }, MAPV = { x: 832, y: 212, z: 1.37 }, NAMEV = { x: 386, y: 503, z: 3.34 }, MEMV = { x: 811, y: 503, z: 3.34 };
S.costs = { // the list, three rows of it: names on one card, memory on the other; the row under the pointer lights up its tab
  cap: [[.2, 9, 'See what each tab uses']], name: 'Tabs and memory', star: true, light: true,
  ptr: () => [.6, 1.6, 2.6].map((t, i) => [t, () => frame(IMG['tabs!'], MEMR, MEMV).at([800, ROWS3[i] + 8])]),
  draw(u) {
    stage(true); const a = page(IMG['tabs!'], kick(MAPR, u), MAPV), b = page(IMG['tabs!'], kick(NAMER, u, .3), NAMEV), n = Math.min(2, Math.floor(u - .6)); page(IMG['tabs!'], kick(MEMR, u, .36), MEMV); if (u < .6) return;
    const m = lerp(Math.max(0, n - 1), n, eo(seg(u, .6 + n, .8 + n))), at = (v) => { const i = Math.min(1, Math.floor(m)), f = m - i; return lerp(v[i], v[i + 1], f); }, za = frame(IMG['tabs!'], MAPR, MAPV).z, zb = frame(IMG['tabs!'], NAMER, NAMEV).z;
    const p = a([at(TILE3.map((q) => q[0])), 178]), w = at(TILE3.map((q) => q[1])) * za, y = b([0, at(ROWS3)])[1];
    X.save(); rr(MAPR.x, MAPR.y, MAPR.w, MAPR.h, 24); X.clip(); X.strokeStyle = COL.deep; X.lineWidth = 8; X.fillStyle = 'rgba(63,90,133,.2)'; rr(p[0], p[1], w, 69 * za, 16); X.fill(); X.stroke(); X.restore();
    for (const r of [NAMER, MEMR]) { X.save(); rr(r.x, r.y, r.w, r.h, 24); X.clip(); X.fillStyle = 'rgba(63,90,133,.13)'; X.fillRect(r.x, y - 30 * zb, r.w, 60 * zb); if (r === NAMER) { X.fillStyle = COL.deep; X.fillRect(r.x, y - 30 * zb, 10, 60 * zb); } X.restore(); }
  },
  ev: () => [0, 1, 2].map((n) => ({ t: .6 + n, type: 'step', n: 2 - n })),
};
const dialK = (u) => 6 * eio(seg(u, .35, .65)) + 8 * eio(seg(u, .85, 1.2)), DR = { x: 160, y: 128, w: 1600, h: 312, r: 24 }, DZ = 4.65, dialAt = (r, k) => [r.x + r.w / 2 + (SPOT['x-temp'].x + 10 + (SPOT['x-temp'].w - 20) * k / 14 - 190) * DZ, r.y + 266];
// The panel's own line and slider, cut from it at y = 290. A long line wraps and pushes the slider 22 down: here the slider keeps its place.
const WRAPS = (k) => k > 0 && k < 13, dialCard = (r, k) => { card(r.x, r.y, r.w, r.h, r.r, '#F5F6F8'); X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip(); X.imageSmoothingQuality = 'high'; const im = IMG['xt' + k], x0 = 190 - r.w / DZ / 2, part = (sy, h, y) => X.drawImage(im, x0 * 5, sy * 5, r.w / DZ * 5, h * 5, r.x, y, r.w, h * DZ), w = WRAPS(k); part(13, w ? 46 : 25, r.y + 10); part(w ? 64 : 42, 20, r.y + 266 - 10 * DZ); X.restore(); };
S.dial = { // one drag, from frozen to never frozen, on the mail tab
  cap: [[1.2, 9, 'Always on for mail', true]], name: 'Per-site control', star: true, light: true,
  ptr: () => [[.3, (u) => { return dialAt(DR, dialK(u)); }, 1]],
  draw(u) {
    stage(true); const k = dialK(u), L = kick({ x: 160, y: 464, w: 1600, h: 408, r: 24 }, u, .3); page(IMG['inbox-asha!'], L, { x: 380, y: 90, z: 2.105 }); dialCard(kick(DR, u), Math.round(k));
    const f = 1 - ss(seg(k, 8, 14)); if (f <= 0) return;
    X.save(); rr(L.x, L.y, L.w, L.h, L.r); X.clip(); X.fillStyle = `rgba(176,190,212,${.66 * f})`; X.fillRect(L.x, L.y, L.w, L.h); X.strokeStyle = `rgba(255,255,255,${.95 * f})`; X.lineWidth = 4;
    for (let c = 0; c < 4; c++) for (let n = 0; n < 5; n++) { let px = c % 2 ? L.x + L.w : L.x, py = c > 1 ? L.y + L.h : L.y; const an = Math.atan2(L.y + L.h / 2 - py, L.x + L.w / 2 - px) + (hash(c * 9 + n) - .5) * 1.5, l = 50 + 60 * hash(c * 5 + n); X.beginPath(); X.moveTo(px, py); for (let q = 0; q < 3; q++) { px += Math.cos(an) * l; py += Math.sin(an) * l; X.lineTo(px, py); for (const e of [.9, -.9]) { X.lineTo(px + Math.cos(an + e) * l * .4, py + Math.sin(an + e) * l * .4); X.moveTo(px, py); } } X.stroke(); }
    X.restore();
  },
  ev: () => [{ t: .65, type: 'lane', n: 1 }, { t: 1.2, type: 'keep' }],
};
const LV = { x: 1220, y: 470, z: 3.2 }, LSAVE = 1.9;
S.limit = { // a memory limit on a group of tabs
  name: 'Memory limit per tab group', star: true, light: true,
  ptr: () => [[.5, () => frame(IMG['limit-0!'], PIC, LV).at(spot('lim-open')), 1], [1.15, () => frame(IMG.lim0, PIC, LV).at(spot('lim-ok'))], [LSAVE, () => frame(IMG.lim0, PIC, LV).at(spot('lim-ok')), 1]],
  draw(u) { stage(true); page(u < .6 ? IMG['limit-0!'] : u >= LSAVE + .1 ? IMG['limit-2!'] : IMG['lim' + clamp(Math.floor((u - .85) / .25), 0, 3)], kick(PIC, u), LV); if (u > LSAVE + .1) { const f = frame(IMG['limit-2!'], PIC, LV), q = SPOT['lim-set'], p = f.at([q.x, q.y]); ring(p[0], p[1], q.w * f.z, q.h * f.z, seg(u, LSAVE + .1, LSAVE + .6)); } },
  ev: () => [{ t: 0, type: 'whip' }, { t: .6, type: 'pop' }, ...[0, 1, 2].map((n) => ({ t: 1.1 + n * .25, type: 'key', n })), { t: LSAVE, type: 'done' }],
};
const PIP = { x: 1030, y: 478, w: 660, h: 371, r: 22 };
S.popout = { // the video leaves its page and stays on top while the page changes underneath
  name: 'Pop-out player', star: true, light: true,
  draw(u) {
    stage(true); const g = eio(seg(u, .4, .8)), f = frame(IMG.video, PIC, V0), s = SPOT.video, p = f.at([s.x, s.y]), from = { x: p[0], y: p[1], w: s.w * f.z, h: s.h * f.z, r: 14 }, clip = () => { X.save(); rr(PIC.x, PIC.y, PIC.w, PIC.h, PIC.r); X.clip(); };
    page(IMG.video, PIC, V0); if (g) { clip(); X.fillStyle = '#25464F'; rr(from.x, from.y, from.w, from.h, 14); X.fill(); X.restore(); }
    for (const [t, k] of [[1, 'file!'], [2.1, 'macro-1']]) if (u >= t) { const e = eo(seg(u, t, t + .25)); clip(); page(IMG[k], { ...PIC, y: PIC.y + (1 - e) * PIC.h }, { x: 720, y: 330, z: 1.12 }); X.restore(); }
    if (!g) return; const r = lerpR(from, { ...PIP, y: PIP.y + 6 * Math.sin(u * 2.4) }, g); card(r.x, r.y, r.w, r.h, r.r, '#17313A', 'rgba(0,0,0,.55)'); X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip(); X.imageSmoothingQuality = 'high'; { const s = SPOT.video; X.drawImage(IMG['video!'], s.x * 2, s.y * 2, s.w * 2, s.h * 2, r.x, r.y, r.w, r.h); } X.restore();
  },
  ev: () => [{ t: .4, type: 'open' }, { t: .8, type: 'pop' }, { t: 1, type: 'whip' }, { t: 2.1, type: 'whip' }],
};
const volAt = (u) => 100 + 80 * eio(seg(u, .75, 2.25)), VR = { x: 160, y: 128, w: 1600, h: 204, r: 24 }, VV = { x: 190, y: 29.5, z: 4.74 };
S.volume = { // two tabs play; one goes past 100 %, the other stays
  name: 'Volume per tab', star: true, light: true,
  ptr: () => [[.6, (u) => { const x = volAt(u); return frame(IMG.xv100, VR, VV, 5).at([72 + (x > 105 ? 157 : 204) * x / 300, 30]); }, 1]],
  draw(u) {
    stage(true); const vol = volAt(u);
    [['Lecture 4', vol], ['Night radio', 100]].forEach(([s, v0], n) => {
      const r = kick({ x: 160 + n * 813, y: 372, w: 787, h: 500, r: 24 }, u, .2 + n * .1); card(r.x, r.y, r.w, r.h, 24, '#fff');
      if (n) { X.fillStyle = '#4B3A6B'; rr(r.x + 40, r.y + 40, 208, 117, 14); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = 8; for (const q of [18, 36]) { X.beginPath(); X.arc(r.x + 144, r.y + 98, q, 0, 7); X.stroke(); } } else photo(r.x + 40, r.y + 40, 208, 14);
      say(null, s, r.x + 284, r.y + 74, 54, COL.ink, { align: 'left' }); say(null, Math.round(v0 / 20) * 20 + '%', r.x + 284, r.y + 134, 44, '#555B66', { align: 'left', wt: 500, fam: 'Inter' });
      for (let i = 0; i < 24; i++) { const h = 262 * (v0 / 180) * (.35 + .65 * Math.abs(Math.sin(u * (6 + 3 * hash(i + n * 40)) + i * 1.3))); X.fillStyle = n ? '#8FA3C4' : v0 > 105 ? '#D09A22' : COL.deep; rr(r.x + 40 + i * 29.8, r.y + 460 - h, 20, h, 9); X.fill(); }
    });
    page(IMG['xv' + (100 + 20 * Math.round((vol - 100) / 20))], kick(VR, u, .3), VV, 5);
  },
  ev: () => [{ t: 0, type: 'whip' }],
};
const LB = { x: 900, y: 565, z: 2 };
const songAt = (u, off = 0) => { const n = u < 2 ? 0 : 1, w = 1560, h = w * 322 / 2280, b = 1 + .02 * Math.exp(-((u % .5) * 9)), y = 730 + off + (1 - eo(seg(u, 0, .25))) * 500; X.save(); X.translate(CX, y + h / 2); X.scale(b, b); X.shadowColor = 'rgba(0,0,0,.45)'; X.shadowBlur = 50; X.shadowOffsetY = 16; X.drawImage(IMG['song' + n], -w / 2, -h / 2, w, h); X.restore(); };
S.lyrics = { // the strip our lyrics program draws, over the booking that is edited next
  name: 'Floating lyrics', star: true, light: true,
  draw(u) { stage(true); page(IMG['pdf-edit'], FULL, LB); songAt(u); },
  ev: () => [{ t: 0, type: 'whip' }, { t: 2, type: 'step', n: 6 }],
};
const GV = { x: 720, y: 330, z: 1.12 };
S.screenshot = { // down the whole page, then all of it as one picture
  name: 'Full-page screenshot', star: true, light: true,
  ptr: () => [[.6, () => frame(IMG['guide-pick!'], PIC, GV).at([684, 32]), 1], [.95, null]],
  draw(u, d) {
    stage(true); if (u < .7) { page(IMG['guide-pick!'], kick(PIC, u), GV); return; }
    const run = eio(seg(u, .8, 2.6)), g = eio(seg(u, 2.45, 3)), z = Math.exp(lerp(Math.log(1600 / 1440), Math.log(744 / 2745), g)), w = 1440 * z, x = CX - w / 2, full = 2745 * z;
    card(x, 128, w, 744, 24, '#fff'); X.save(); rr(x, 128, w, 744, 24); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(IMG['guide-long!'], x, 128 - (full - 744) * run, w, full); X.restore();
    if (u < .95) { X.fillStyle = `rgba(255,255,255,${.7 * (1 - seg(u, .7, .95))})`; rr(PIC.x, PIC.y, PIC.w, PIC.h, 24); X.fill(); }
  },
  ev: () => [{ t: 0, type: 'whip' }, { t: .7, type: 'pop' }, { t: 3, type: 'done' }],
};
S.sessions = { // one site, two people signed in
  name: 'Two accounts, one site', star: true, light: true,
  draw(u) {
    stage(true); const g = eio(seg(u, .35, .7));
    ['ravi', 'asha'].forEach((who, i) => {
      const r = kick({ x: lerp(570, i ? 160 : 980, g), y: 128, w: 780, h: 744, r: 24 }, u); page(IMG[`inbox-${who}!`], r, { x: 380, y: 340, z: 1.03 });
      const a = back(seg(u, .7 + i * .12, .88 + i * .12), 1.4); if (a > 0) { X.save(); X.translate(r.x + r.w / 2, 806); X.scale(a, a); X.fillStyle = COL.ink; rr(-165, -36, 330, 72, 36); X.fill(); say(null, i ? 'Session: home' : 'Session: work', 0, 1, 36, '#fff'); X.restore(); }
    });
  },
  ev: () => [{ t: 0, type: 'open' }, { t: .5, type: 'whip' }, { t: .75, type: 'lane', n: 1 }, { t: .875, type: 'lane', n: 3 }],
};
// A chapter word, one bar long, over the last picture leaving and the next arriving.
const chapter = (word, own) => ({
  draw(u, d, c) {
    const p = eio(seg(u, .2, .8)), n = CUT.indexOf(c), was = CUT[n - 1], next = CUT[n + 1];
    const side = (s, q, len, dx) => { X.save(); X.beginPath(); X.rect(dx, 0, W, H); X.clip(); X.translate(dx, 0); s.draw(q, len); X.restore(); };
    if (own) own(u, p); else { if (p < 1) side(was.s, was.d - .001, was.d, -p * W); if (p > 0) { landed = true; side(next.s, 0, next.d, (1 - p) * W); } }
    texts = []; const a = seg(u, 0, .1) * (1 - seg(u, d - .1, d)); X.fillStyle = `rgba(6,7,9,${.76 * a})`; X.fillRect(0, 0, W, H);
    const i = eo(seg(u, 0, .16)), o = ei(seg(u, d - .12, d)); X.save(); X.beginPath(); X.rect(0, H / 2 - 230, W, 460); X.clip(); say('chapter', word, CX + lerp(70, -70, u / d), H / 2 + (1 - i) * 440 - o * 440, 380, COL.white, { wt: 700, pass: true }); X.restore();
  },
  ev: () => [{ t: 0, type: 'whip' }],
});
S.media = chapter('Media'); S.tools = chapter('Tools');
S.files = chapter('Files', (u, p) => { stage(true); page(IMG['pdf-edit'], lerpR(FULL, PIC, p), lerpV(LB, P0, p)); songAt(4 + Math.min(u, .4), ei(seg(u, .05, .35)) * 700); });

/* ---------- the two edits ---------- */
const EDIT = V
  ? [['burst', 3.5], ['heat', 2], ['mark', 1], ['frost', 3.5], ['comment', 3], ['numbers', 6], ['video', 3.5], ['pdf', 3.5], ['macro', 6], ['phone', 3], ['agent', 3], ['pentest', 3.5], ['grid', 1.5], ['end', 6]]
  : [['burst', 3.5], ['heat', 2], ['mark', 2], ['frost', 4], ['comment', 3.5], ['numbers', 6.5], ['costs', 3.5], ['dial', 3], ['limit', 3],
    ['media', 1], ['video', 3.5], ['frame', 3], ['popout', 3.5], ['volume', 3.5], ['lyrics', 4], ['files', 1], ['pdf', 7], ['race', 3.5], ['magnet', 3], ['signed', 5.5], ['screenshot', 3.5], ['phone', 3.5],
    ['tools', 1], ['watch', 4], ['macro', 5.5], ['sessions', 3], ['agent', 6], ['darkweb', 2.5], ['grid', 3], ['end', 5]];
const CUT = []; { let t = 0; for (const [k, d] of EDIT) { CUT.push({ k, d, t0: t, s: S[k] }); t += d; } }
const DUR = CUT.reduce((a, c) => a + c.d, 0);
// One pointer for the whole film: it always leaves from where it last was and takes 8 frames to arrive.
const KEYS = CUT.flatMap((c) => (c.s.ptr?.(c.d) || []).map(([u, p, click]) => ({ t: c.t0 + u, u, p, click, c })));
function pointer(t, c) {
  let k = -1; while (k + 1 < KEYS.length && KEYS[k + 1].t - .27 <= t) k++; if (k < 0) return; const key = KEYS[k]; if (!key.p || key.c !== c || (c.s.late && t - c.t0 < c.d * c.s.late)) return;
  const at = (q) => q.p(clamp(t - q.c.t0, 0, q.c.d)), to = at(key); let from = to; for (let j = k - 1; j >= 0; j--) if (KEYS[j].p) { from = KEYS[j].c === c ? at(KEYS[j]) : KEYS[j].p(KEYS[j].c.d); break; }
  const e = eio(seg(t, key.t - .27, key.t)), last = KEYS.slice(0, k + 1).filter((q) => q.click && q.t <= t).pop();
  cursor(lerp(from[0], to[0], e), lerp(from[1], to[1], e), last ? seg(t, last.t, last.t + .2) % 1 : 0);
}
const PUSH = { mark: .02, sessions: .03, pentest: .03, grid: .03, end: .035, agent: 0 };
function render(t) {
  const c = CUT.find((q) => t < q.t0 + q.d) || CUT[CUT.length - 1], u = t - c.t0; landed = ['media', 'files', 'tools'].includes(CUT[CUT.indexOf(c) - 1]?.k); const push = PUSH[c.k] && !V ? PUSH[c.k] * u / c.d : 0; if (push) { X.save(); X.translate(CX, CY); X.scale(1 + push, 1 + push); X.translate(-CX, -CY); } c.s.draw(u, c.d, c); if (push) X.restore(); if (c.s.name) title(c.s.name, typeof c.s.light === 'function' ? c.s.light(u) : c.s.light, typeof c.s.pill === 'function' ? c.s.pill(u) : c.s.pill, c.s.star, c.s.brief); { const n = typeof c.s.note === 'function' ? c.s.note(u) : c.s.note; if (n) note(n, c.s.light); }
  // pass: shown only once it is true, so a little under the reading rule on purpose
  for (const [n, [a, b, s, pass]] of (c.s.cap || []).entries()) caption(u, a, Math.min(b, c.d), s, c.k + n, pass); pointer(t, c);
}
window.DUR = DUR;
window.render = (t) => { texts = []; X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.shadowColor = 'transparent'; X.setLineDash([]); X.lineCap = 'butt'; X.lineJoin = 'miter'; X.imageSmoothingEnabled = true; render(clamp(t, 0, DUR - 1e-4)); };
window.TEXTS = () => texts;
window.EV = [...CUT.map((c) => ({ t: c.t0, type: 'shot', k: c.k, d: c.d })), ...CUT.flatMap((c) => (c.s.ev?.(c.d) || []).map((e) => ({ ...e, t: c.t0 + e.t }))), ...KEYS.filter((k) => k.click).map((k) => ({ t: k.t, type: 'click' })),
  ...CUT.flatMap((c) => (c.s.cap || []).map(([a, b, s]) => ({ t: c.t0 + a, type: 'cap', to: c.t0 + Math.min(b, c.d), s })))].sort((a, b) => a.t - b.t);
await Promise.all([...FILES.map(([k, f]) => load(k, f)), document.fonts.load('600 40px InterTight'), document.fonts.load('500 40px Inter')]);
window.render(0); window.READY = true;
