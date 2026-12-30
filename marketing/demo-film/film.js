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
  ...T('video', 'video-menu', 'pdf-type-0', 'pdf-type-1', 'pdf-type-2', 'pdf-type-3', 'pdf-type-4', 'pdf-type-5', 'pdf-type-6', 'pdf-edited', 'macro-1', 'macro-2', 'macro-3', 'macro-4', 'macro-5', 'macro-6'), ...TW1('macro-8', 'video'),
  ...['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07'].map((n) => ['pt-' + n, `pentest/${n}.png`]),
  ...(V ? [] : T('pdf-sign', 'pdf-signed', 'welcome-dark', 'welcome-light', 'newtab-light')),
  ...TW1('downloads', 'sessions', 'commandbar', 'security', 't-look'), ['tabs!', 'tabs.png'], ...(V ? [] : [...TW1('t-shortcuts', 't-history', 't-popup'), ['awake!', 'menu-on.png']]),
];
const SPOT = await (await fetch('shots/tour/spots.json')).json(), spot = (n, fx = .5, fy = .5) => { const s = SPOT[n + v]; return [s.x + s.w * fx, s.y + s.h * fy]; };

/* ---------- where things go: pictures and captions never share space ---------- */
const PIC = V ? { x: 60, y: 420, w: 960, h: 1080, r: 34 } : { x: 160, y: 46, w: 1600, h: 800, r: 24 };
const CX = W / 2, CY = PIC.y + PIC.h / 2, CAPY = V ? 300 : 952, CAPX = V ? 88 : 72;
let texts = [];
const say = (id, s, x, y, px, col, o = {}) => {
  font(px, o.wt || 600, o.fam); X.textAlign = o.align || 'center'; X.textBaseline = 'middle'; X.fillStyle = col; X.fillText(s, x, y);
  const w = X.measureText(s).width, x0 = X.textAlign === 'center' ? x - w / 2 : x; if (id) texts.push({ id, text: o.full || s, pass: o.pass, x0, x1: x0 + w, y0: y - px / 2, y1: y + px / 2 }); return w;
};
// One frosted pill, one place: up from a hard edge in four frames, gone on a cut.
function caption(u, a, b, s, id) {
  if (u < a || u >= b) return; const i = eo(seg(u, a, a + .134)), px = (font(CAPX, 600), Math.min(CAPX, CAPX * (W - 230) / X.measureText(s).width)); font(px, 600); const w = X.measureText(s).width, y = CAPY, h = px * 1.7;
  X.save(); X.beginPath(); X.rect(0, y - h / 2 - 40, W, h + 80); X.clip(); X.translate(0, (1 - i) * h * 1.3);
  X.save(); X.fillStyle = 'rgba(30,33,39,.96)'; X.shadowColor = 'rgba(0,0,0,.35)'; X.shadowBlur = 30; X.shadowOffsetY = 10; rr(CX - w / 2 - px * .7, y - h / 2, w + px * 1.4, h, h / 2); X.fill(); X.restore();
  X.strokeStyle = 'rgba(255,255,255,.2)'; X.lineWidth = 1.5; rr(CX - w / 2 - px * .7, y - h / 2, w + px * 1.4, h, h / 2); X.stroke();
  X.fillStyle = COL.white; X.textAlign = 'center'; X.textBaseline = 'middle'; font(px, 600); X.fillText(s, CX, y + 2); X.restore();
  texts.push({ id: 'cap' + id, text: s, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 });
}
const note = (s, light) => say('note', s, CX, V ? 1536 : 1042, V ? 32 : 28, light ? '#6A707C' : '#8B909A', { wt: 500, fam: 'Inter', pass: true });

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
const kick = (r, u, d = .2) => { const a = 1 - eo(seg(u, 0, d)); return { ...r, y: r.y + a * 90 }; };   // a shot arrives with a short push, never a fade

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
  cap: [[0, 9, 'You use 6']],
  draw(u) {
    const h = ss(seg(u, .3, 1.7)), t = clock0 + u; stage(false, 1 + h * .5);
    wall({ ...home, z: 1 + .05 * ss(seg(u, 0, 2)) }, (i) => { const j = Math.floor(u * 30), n = USED.indexOf(i), w = n >= 0 && u >= n * .05, shake = h * 4; return { s: n >= 0 ? 1 + .12 * Math.sin(Math.PI * seg(u, n * .05, n * .05 + .25)) : 1, clock: t * (1 + h * .3), heat: h, white: w, jx: (hash(i + j * 3) - .5) * shake, jy: (hash(i * 3 + j) - .5) * shake }; });
    if (u > .5) { const a = eo(seg(u, .5, .65)), bw = V ? 900 : 1240, bh = V ? 116 : 100, x = (W - bw) / 2, y = CY - bh / 2, f = .14 + .84 * eo(seg(u, .55, 1.95)), col = mix(COL.ember, COL.red, h);
      X.fillStyle = `rgba(3,3,4,${.5 * a})`; X.fillRect(0, 0, W, H); X.save(); X.translate(0, (1 - a) * 60);
      X.save(); X.shadowColor = col; X.shadowBlur = 100 * h; X.fillStyle = '#1B1C20'; rr(x, y, bw, bh, 28); X.fill(); X.restore(); X.save(); rr(x, y, bw, bh, 28); X.clip(); X.fillStyle = col; rr(x, y, bw * f, bh, 28); X.fill(); X.restore();
      font(V ? 54 : 48, 700); X.textAlign = 'left'; X.textBaseline = 'middle'; X.fillStyle = '#14100C'; X.fillText('Memory', x + 34, y + bh / 2 + 2); X.restore(); }
  },
  ev: () => [...USED.map((i, n) => ({ t: n * .05, type: 'use', n })), { t: .5, type: 'bar' }],
};
S.mark = { // hard stop; the diamond opens and is Gamblium; it goes into the pointer
  ptr: (d) => [[d * .97, () => [CX, CY]]], late: .9,
  draw(u, d) {
    const q = u / d, cy = CY, open = ei(seg(q, .14, .3)), k = .72 * Math.exp(open * 3.8); X.fillStyle = COL.black; X.fillRect(0, 0, W, H);
    if (q > .14) { X.save(); if (q < .3) { diamond(CX, cy, k); X.clip(); } stage(true); X.restore(); }
    if (q < .3) { const L = 640 * k; X.save(); X.lineWidth = 6; X.strokeStyle = COL.white; X.shadowColor = COL.white; X.shadowBlur = 24; X.setLineDash([L * ss(seg(q, 0, .13)), L * 2]); diamond(CX, cy, k); if (q > 0) X.stroke(); X.restore(); }
    if (q > .28) { const a = back(seg(q, .28, .42), 1.4), o = ei(seg(q, .86, .97)); alpha(1 - seg(q, .95, .97), () => logo(IMG.light, CX, cy, (V ? 860 : 1080) * lerp(.7, 1, a) * (1 - o * .96))); }
  },
  ev: (d) => [{ t: 0, type: 'tap' }, { t: d * .14, type: 'iris' }, { t: d * .3, type: 'logo' }],
};
const frostAt = (i) => .2 + ((i % COLS) + Math.floor(i / COLS) * .35 + hash(i) * .6) / (COLS + ROWS * .35) * 1.3;
const sleepers = order.filter((i) => !used.has(i) && i !== CLICK).sort((a, b) => hash(a + 5) - hash(b + 5)).slice(0, 28), sleepAt = {}; sleepers.forEach((i, n) => { sleepAt[i] = 1.9 + n * .035; });
const calm = (i, u) => { const f = used.has(i) ? 0 : ss(seg(u, frostAt(i), frostAt(i) + .25)); return { light: true, white: used.has(i), clock: f > .2 ? 6 + frostAt(i) : 6 + u, frost: f, sleep: sleepAt[i] ? ss(seg(u, sleepAt[i], sleepAt[i] + .2)) : 0 }; };
const inTile = () => { const p = pos(CLICK); return [p.x + TW * .55, p.y + TH * .6]; };
S.frost = { // the rest pause; the ones left longest go to sleep
  cap: [[.35, 9, 'The others pause, then sleep']], note: 'Illustration', light: true,
  ptr: (d) => [[d - .7, inTile], [d - .1, inTile, 1]],
  draw(u, d) { stage(true); wall({ ...home, z: 1 }, (i) => ({ ...calm(i, u), s: back(seg(u, hash(i) * .1 - .12, .1 + hash(i) * .1), 1.2) * (1 - .06 * Math.sin(Math.PI * seg(u, frostAt(i), frostAt(i) + .25)) * !used.has(i)), crack: i === CLICK ? eo(seg(u, d - .1, d)) : 0 })); },
  ev: (d) => [{ t: 0, type: 'wall' }, ...[...Array(N).keys()].filter((i) => !used.has(i)).map((i) => ({ t: frostAt(i), type: 'frost', i, pan: (i % COLS) / (COLS - 1) * 2 - 1 })), ...sleepers.map((i, n) => ({ t: sleepAt[i], type: 'sleep', n })), { t: d - .1, type: 'crack' }],
};
const BOX = V ? { x: 300, y: 600, z: 1.61 } : { x: 718, y: 500, z: 2 }, END = V ? [252, 583] : [812, 498];
const BLK = V ? 40 : 40, BGAP = 11, blkX = (cx) => cx - (15 * BLK + 14 * BGAP) / 2;
const HALF = (n) => (V ? { x: 0, y: n * 700, w: W, h: n ? 1220 : 700 } : { x: n * W / 2, y: 0, w: W / 2, h: 830 }), BY = V ? 440 : 480;
const block = (n, i) => { const b = HALF(n); return { x: blkX(b.x + b.w / 2) + (i % 15) * (BLK + BGAP), y: b.y + BY + Math.floor(i / 15) * (BLK + BGAP), w: BLK, h: BLK, r: 9 }; };
S.comment = { // the paused tab, exactly as it was left: finish the sentence
  cap: [[.35, 9, 'Back as you left it']], light: true,
  ptr: (d) => [[.55, (u) => frame(IMG.a0, PIC, viewC(u)).at(END), 1], [.85, null]],
  draw(u, d) {
    stage(true); const a = eio(seg(u, 0, .24)), o = ei(seg(u, d - .22, d)); if (u < .24) wall(home, (i) => (i === CLICK ? null : calm(i, 9)));
    const n = u < .8 ? 0 : Math.min(5, 1 + Math.floor((u - .8) / .19)); let r = lerpR(tileR(CLICK), PIC, a); if (o) r = lerpR(r, block(1, 0), o); page(IMG['a' + n], r, a < 1 ? { ...BOX, z: 1 } : o ? { ...BOX, z: 1 } : viewC(u));
    if (u < .5) for (let k = 0; k < 16; k++) { const q = seg(u, 0, .5), an = k / 16 * 6.283 + hash(k), p = pos(CLICK), l = eo(q) * (260 + 300 * hash(k + 3)); alpha(1 - q, () => { X.save(); X.translate(p.x + TW / 2 + Math.cos(an) * l, p.y + TH / 2 + Math.sin(an) * l + q * q * 160); X.rotate(an + q * 4); X.fillStyle = k % 2 ? '#fff' : '#B4C2D8'; X.beginPath(); X.moveTo(0, -13); X.lineTo(11, 9); X.lineTo(-9, 11); X.fill(); X.restore(); }); }
  },
  ev: (d) => [{ t: 0, type: 'open' }, ...[...Array(12).keys()].map((n) => ({ t: .8 + n * .08, type: 'key', n })), { t: d - .22, type: 'close' }],
};
const viewC = (u) => lerpV({ ...BOX, z: V ? 1.6 : 1.12 }, BOX, eio(seg(u, .2, .5)));
// 45 blocks a side, from the median of three measured runs: 4 running, 13 paused, 28 asleep (docs/features-diff.md).
const BAR = V ? { x: 90, y: 900, w: 900, h: 60, r: 30 } : { x: 330, y: 520, w: 1260, h: 56, r: 28 };
S.numbers = {
  draw(u, d) {
    const o = ei(seg(u, d - .4, d - .05)), up = -H * o; stage(true);
    X.save(); X.translate(0, up); const A = HALF(0), B = HALF(1); X.fillStyle = COL.black; X.fillRect(A.x, A.y, A.w, A.h); X.fillStyle = '#fff'; X.fillRect(B.x, B.y, B.w, B.h); if (!V) { X.fillStyle = COL.fog; X.fillRect(0, 830, W, H); }
    [['Brave', 4.4], ['Gamblium', 1.8]].forEach(([name, val], ours) => {
      const b = HALF(ours), cx = b.x + b.w / 2, c0 = -.05 + ours * .3, land = c0 + .7;
      say(null, name, cx, b.y + (V ? 150 : 120), V ? 56 : 52, ours ? '#555B66' : '#9DA1AA', { wt: 500 });
      const pop = 1 + .09 * Math.sin(Math.PI * seg(u, land, land + .22)); X.save(); X.globalAlpha *= 1; X.translate(cx, b.y + (V ? 300 : 300)); X.scale(pop, pop); say(null, (val * eo(seg(u, c0, land))).toFixed(1) + ' GB', 0, 0, V ? 210 : 230, ours ? COL.ink : mix(COL.ember, COL.red, .35)); X.restore();
      texts.push({ id: 'n' + name, text: `${name} ${val} GB`, x0: b.x + 40, x1: b.x + b.w - 40, y0: b.y + 60, y1: b.y + 400 });
      for (let i = 0; i < N; i++) { const t0 = i * .012 - .1; if (u < t0 && !(ours && !i)) continue; if (ours && o) continue; const r = block(ours, i), e = ours && !i ? 1 : back(seg(u, t0, t0 + .18), 1.3), st = !ours || i < 4 ? 0 : i < 17 ? 1 : 2, m = BLK * (1 - e) / 2, w = BLK * e;
        X.fillStyle = !ours ? mix(COL.ember, COL.red, .5 + .5 * Math.sin(u * (5 + hash(i) * 5) + i)) : st === 0 ? COL.ink : st === 1 ? '#A9B7CE' : '#fff'; rr(r.x + m, r.y + m + (ours ? 0 : 4 * Math.sin(u * (7 + hash(i) * 5) + i)), w, w, 9); X.fill(); if (st === 2) { X.strokeStyle = '#B3B9C4'; X.lineWidth = 2; X.setLineDash([6, 5]); rr(r.x + m + 1, r.y + m + 1, w - 2, w - 2, 8); X.stroke(); X.setLineDash([]); } }
      if (u > .7) say('leg' + ours, ours ? 'At that moment: 4 running, 13 paused, 28 asleep' : '45 tabs', cx, b.y + BY + 3 * BLK + 2 * BGAP + 54, V ? 38 : 34, ours ? '#555B66' : '#9DA1AA', { wt: 500, fam: 'Inter' });
    });
    { const px = V ? 46 : 42, y = V ? 700 : 120; font(px, 600); const w = X.measureText('Memory in use').width; X.fillStyle = COL.fog; rr(CX - w / 2 - 36, y - px * .85, w + 72, px * 1.7, px); X.fill(); X.strokeStyle = 'rgba(18,19,22,.16)'; X.lineWidth = 1.5; X.stroke(); say('what', 'Memory in use', CX, y + 1, px, COL.ink); }
    if (u > .7) (V ? ['Same 45 tabs, 6 in use, after 8 min.', 'RAM, as installed, median of 3.', 'Sleeping tabs load again when opened'] : ['Same 45 tabs, 6 in use, after 8 min. RAM, as installed, median of 3', 'Sleeping tabs load again when opened']).forEach((s, n, all) => say('cond' + n, s, CX, (V ? 1416 : 912) + n * 62, V ? 40 : 38, n === all.length - 1 ? COL.ink : '#555B66', { wt: 500, fam: 'Inter' }));
    X.restore();
    if (o) for (let i = 0; i < N; i++) { const b = block(1, i), t = { x: BAR.x + (i / N) * BAR.w * .1, y: BAR.y, w: Math.max(BAR.h, BAR.w * .1 / N), h: BAR.h, r: BAR.r }, q = lerpR(b, t, o); X.fillStyle = mix(i < 4 ? '#121316' : i < 17 ? '#A9B7CE' : '#FFFFFF', '#3F5A85', o); rr(q.x, q.y, q.w, q.h, q.r); X.fill(); }
  },
  ev: (d) => [{ t: 0, type: 'whip' }, { t: .65, type: 'digit', n: 0 }, { t: .95, type: 'digit', n: 1 }, { t: d - .4, type: 'close' }],
};
const DROP = 1.2, BACK = 1.7, LANES = [[0, 1], [.3, 2], [.6, 4], [.9, 8]];
S.download = { // one file, more connections; the line drops and it carries on from there
  cap: [[1.6, 9, 'Resumes where it stopped']], note: 'Illustration', light: true,
  draw(u, d) {
    stage(true); const off = u >= DROP && u < BACK, n = LANES.filter(([a]) => u >= a).pop()[1], p = u < DROP ? .06 + .36 * (u / DROP) ** 1.4 : u < BACK ? .42 : .42 + .58 * eio(seg(u, BACK, 3.5)), done = u >= 3.5, x = BAR.x, y = BAR.y;
    const out = eio(seg(u, d - .3, d));
    card(x - 90, 130, BAR.w + 180, 590, 34, '#fff'); say(null, 'coast-maps.zip', x, 214, 58, COL.ink, { align: 'left' });
    const st = done ? 'Done' : off ? 'No connection' : n + (n > 1 ? ' connections' : ' connection'); font(40, 600, 'Inter'); const sw = X.measureText(st).width + 56; X.fillStyle = done ? '#DCEFE3' : off ? '#FBE3E0' : '#EDF0F5'; rr(x + BAR.w - sw, 180, sw, 68, 34); X.fill(); say(null, st, x + BAR.w - sw / 2, 215, 40, done ? '#23603C' : off ? '#A3322A' : '#3A3F4A', { fam: 'Inter' });
    for (let i = 0; i < 8; i++) { const on = i < n, ly = 300 + i * 24, a = on ? eo(seg(u, LANES.find(([, c]) => i < c)[0], LANES.find(([, c]) => i < c)[0] + .15)) : 0; X.fillStyle = '#EDF0F5'; rr(x, ly, BAR.w, 10, 5); X.fill(); if (!a) continue; X.save(); X.beginPath(); X.rect(x, ly - 2, BAR.w * a, 14); X.clip(); X.fillStyle = off ? '#D9A7A1' : done ? '#8FB9A0' : '#3F5A85'; if (done) { rr(x, ly, BAR.w, 10, 5); X.fill(); } else for (let k = -1; k < 9; k++) { const q = (k + ((off ? DROP : u) * (1.9 + .3 * hash(i)) + hash(i + 3)) % 1) * BAR.w / 8; if (off && q > BAR.w * .5 && q < BAR.w * .62) continue; rr(x + q, ly, BAR.w / 13, 10, 5); X.fill(); } X.restore(); }
    X.fillStyle = '#E3E7EE'; rr(x, y, BAR.w, BAR.h, BAR.r); X.fill(); X.fillStyle = off ? '#A9B2C2' : done ? '#3C8A5B' : '#3F5A85'; rr(x, y, Math.max(BAR.h, BAR.w * p), BAR.h, BAR.r); X.fill();
    say(null, Math.round(48 * p) + ' of 48 MB', x, y + 118, 44, '#555B66', { align: 'left', fam: 'Inter', wt: 500 }); if (u >= BACK && u < 2.6) { X.fillStyle = COL.ink; X.fillRect(x + BAR.w * .42 - 2, y - 14, 4, BAR.h + 28); }
    if (out) { X.save(); X.globalAlpha = 1; const f = frame(IMG.video, PIC, V0), a = f.at([SPOT.video.x, SPOT.video.y + SPOT.video.h]), r = lerpR(BAR, { x: a[0], y: a[1] - 8, w: SPOT.video.w * f.z, h: 8, r: 4 }, out); X.fillStyle = `rgba(238,240,243,${out})`; X.fillRect(0, 0, W, H); X.fillStyle = '#3C8A5B'; rr(r.x, r.y, r.w, r.h, r.r); X.fill(); X.restore(); }
  },
  ev: () => [...LANES.map(([t], n) => ({ t, type: 'lane', n })), { t: DROP, type: 'drop' }, { t: BACK, type: 'keep' }, { t: 3.5, type: 'done' }],
};
const V0 = V ? { x: 300, y: 400, z: 1.6 } : { x: 720, y: 400, z: 1 }, V1 = V ? { x: 390, y: 420, z: 2.15 } : { x: 880, y: 330, z: 1.95 };
const RC = [V ? 311 : 741, V ? 278 : 154], ITEM = { save: V ? [400, 435] : [800, 311], text: V ? [410, 467] : [810, 343] };
S.video = { // right-click a video, keep it
  cap: [[.5, 9, 'Right-click, save video']], note: 'Sample page. Sequence shortened', light: true,
  ptr: (d) => [[.45, (u) => frame(IMG.video, PIC, vv(u)).at(RC), 1], [1.1, (u) => frame(IMG.video, PIC, vv(u)).at(ITEM.save), 1], [2, () => sheet().at([413, 352]), 1], [2.43, null]],
  draw(u, d) {
    stage(true); const g = 1 - eo(seg(u, 0, .16)); page(u >= .55 && u < 1.3 ? IMG['video-menu'] : IMG.video, { ...PIC, y: PIC.y + g * 70 }, vv(u));
    if (u >= 1.3 && u < 2.16) { const r = sheet(), a = back(seg(u, 1.3, 1.45), 1.2); X.save(); rr(PIC.x, PIC.y, PIC.w, PIC.h, PIC.r); X.clip(); X.fillStyle = 'rgba(20,24,30,.45)'; X.fillRect(0, 0, W, H); X.restore(); X.save(); X.translate(CX, CY); X.scale(lerp(.8, 1, a), lerp(.8, 1, a)); X.translate(-CX, -CY); card(r.x, r.y, r.w, r.h, 30, '#fff'); rr(r.x, r.y, r.w, r.h, 30); X.save(); X.clip(); X.drawImage(IMG.save, 0, 0, 920, 768, r.x, r.y, r.w, r.h); X.restore(); X.restore(); }
    if (u >= 2.16) { const a = back(seg(u, 2.16, 2.36), 1.5), q = ei(seg(u, d - .45, d - .05)), w = V ? 800 : 860, h = 150, y = CY - h / 2 + q * H; X.save(); X.translate(CX, y + h / 2); X.scale(a, a); card(-w / 2, -h / 2, w, h, 36, COL.ink, 'rgba(0,0,0,.5)'); X.fillStyle = '#3C8A5B'; X.beginPath(); X.arc(-w / 2 + 82, 0, 38, 0, 7); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = 8; X.lineCap = 'round'; X.lineJoin = 'round'; X.beginPath(); X.moveTo(-w / 2 + 65, 1); X.lineTo(-w / 2 + 78, 15); X.lineTo(-w / 2 + 100, -13); X.stroke(); say(null, 'Lecture 4.mp4', -w / 2 + 146, -24, 46, '#fff', { align: 'left' }); say(null, '1080p, saved to Downloads', -w / 2 + 146, 30, V ? 38 : 36, '#B9BEC9', { align: 'left', wt: 500, fam: 'Inter' }); X.restore(); }
  },
  ev: (d) => [{ t: 0, type: 'open' }, { t: 1.3, type: 'pop' }, { t: 2.16, type: 'done' }, { t: d - .45, type: 'close' }],
};
const vv = (u) => lerpV(V0, V1, eio(seg(u, .3, .6)));
const sheet = () => { const k = V ? 2 : 1.9, w = 460 * k, h = 384 * k, x = CX - w / 2, y = CY - h / 2; return { x, y, w, h, at: (p) => [x + p[0] * k, y + p[1] * k] }; };
// The sign in the sample video, in page pixels: its words are read off the frame.
const SIGN = [['Ferry times', 385, 104, 500], ['First boat', 562, 68, 740], ['Every hour', 666, 68, 740], ['Last boat', 770, 68, 740]], WORDS = ['Ferry times', 'First boat 06:40', 'Every hour until 18:40', 'Last boat 19:15'];
S.frame = {
  cap: [[.8, 9, 'Copy text from video']], note: 'Sample page. Words drawn over the real frame', light: true,
  ptr: (d) => [[.25, () => frame(IMG.video, PIC, V1).at(RC), 1], [.75, () => frame(IMG.video, PIC, V1).at(ITEM.text), 1], [1.05, null]],
  draw(u, d) {
    stage(true); const vw = lerpV(V1, { x: 729, y: 360, z: 1.75 }, eio(seg(u, .78, 1.0))), at = page(u >= .25 && u < .78 ? IMG['video-menu'] : IMG.video, PIC, vw), z = vw.z, sc = 1080 / 2560;
    if (u < .85) return; const cx = 1130, cy = 210, a = back(seg(u, 1.25, 1.42), 1.2);
    if (a > 0) { X.save(); X.translate(cx + 290, cy + 230); X.scale(a, a); X.translate(-cx - 290, -cy - 230); card(cx, cy, 560, 450, 28, '#fff', 'rgba(0,0,0,.4)'); X.restore(); }
    SIGN.forEach(([s, y, h, w], i) => { const p = at([180 + 372 * sc, 94 + (y + h * .1) * sc]), bw = w * sc * z, bh = h * 1.25 * sc * z, k = eo(seg(u, .85 + i * .06, .98 + i * .06)); if (u < 2.1) { X.fillStyle = 'rgba(143,163,196,.55)'; rr(p[0], p[1], bw * k, bh, 8); X.fill(); }
      const f = eio(seg(u, 1.3 + i * .08, 1.62 + i * .08)); if (f > 0) { const tx = lerp(p[0], cx + 44, f), ty = lerp(p[1] + bh / 2, cy + 86 + i * 92 + (i ? 16 : 0), f) - Math.sin(Math.PI * f) * 90; say(null, WORDS[i], tx, ty, i ? 40 : 54, f > .75 ? COL.ink : '#fff', { align: 'left', wt: i ? 500 : 700, fam: i ? 'Inter' : 'InterTight' }); } });
  },
  ev: () => [...[0, 1, 2, 3].map((n) => ({ t: .85 + n * .06, type: 'lane', n })), { t: 1.62, type: 'done' }],
};
const P0 = V ? { x: 333, y: 242, z: 2.4 } : { x: 800, y: 345, z: 1.9 }, P1 = { x: 800, y: 690, z: 1.9 };
const PR = V ? { ...PIC, y: 560, h: 600 } : PIC;
S.pdf = { // type over a word in a PDF; then sign it
  cap: [[.35, V ? 9 : 3.35, 'Edit the actual text'], ...(V ? [] : [[3.35, 9, 'Sign it']])], light: true,
  ptr: (d) => [[.4, () => frame(IMG['pdf-type-0'], PR, P0).at(spot('pdf-word')), 1], [.8, null], ...(V ? [] : [[4, () => frame(IMG['pdf-sign'], PIC, { x: 720, y: 405, z: 1.7 }).at(spot('pdf-ok')), 1], [4.9, null]])],
  draw(u, d) {
    stage(true); const out = ei(seg(u, d - .16, d)); X.save(); if (out) { X.translate(CX, 0); X.scale(1 - out, 1); X.translate(-CX, 0); }
    const r = kick(PR, u);
    if (u < 3.35 || V) { const n = Math.floor((u - .65) / .15); page(IMG[u < 1.7 ? 'pdf-type-' + clamp(n, 0, 6) : 'pdf-edited'], r, lerpV(P0, { ...P0, z: P0.z * (V ? 1 : 1.06) }, seg(u, 0, 3.3))); } else if (u < 4.08) page(IMG['pdf-sign'], PIC, { x: 720, y: 405, z: 1.7 }); else page(IMG['pdf-signed'], PIC, lerpV({ ...P1, z: 1.5 }, P1, eo(seg(u, 4.08, 4.4)))); X.restore();
  },
  ev: (d) => [{ t: 0, type: 'whip' }, ...[0, 1, 2, 3, 4, 5].map((n) => ({ t: .8 + n * .15, type: 'key', n })), ...(V ? [] : [{ t: 3.35, type: 'pop' }, { t: 4.08, type: 'done' }]), { t: d - .16, type: 'whip' }],
};
const M = V ? { x: 300, y: 260, z: 1.75 } : { x: 487, y: 235, z: 1.75 }, MST = ['m-q', 'm-go', 'm-link', 'm-add'], MT = [.4, .9, 1.4, 1.9], STOP = 2.4, PLAY = 3, RT = [3.42, 3.7, 3.98, 4.26], DONE = 4.7, MR = V ? { x: 160, y: 860, z: 3 } : { x: 852, y: 470, z: 1.36 };
const mbar = () => { const k = V ? 2.6 : 2.2, s = SPOT['m-stop' + v], w = 236 * k, h = 48 * k; return { k, s, w, h, x: CX - w / 2, y: PIC.y + PIC.h - h - 34 }; };
S.macro = { // show it once; it does the rest
  cap: [[.2, 2.6, 'Show it once'], [3, 9, 'It does the rest']], note: 'Sample shop. Sequence shortened', light: true,
  ptr: () => [...MST.map((s, i) => [MT[i], () => frame(IMG['macro-1'], PIC, M).at(spot(s, i ? .5 : .3)), 1]), [STOP, () => { const b = mbar(); return [b.x + b.w - 32 * b.k, b.y + b.h / 2]; }, 1], [PLAY, () => frame(IMG['macro-6'], PR, MR).at(spot('m-replay')), 1], [3.4, null]],
  draw(u, d) {
    stage(true); if (u >= 2.6 && u < PLAY + .16) { page(IMG['macro-6'], kick(PR, u - 2.6, .14), MR); return; } if (u >= DONE) { page(IMG['macro-8!'], kick(PIC, u - DONE, .16), V ? { x: 490, y: 700, z: 2.1 } : { x: 625, y: 672, z: 2.2 }); return; }
    const again = u >= PLAY, T0 = again ? RT : MT, n = T0.filter((t) => u >= t + .16).length; page(IMG['macro-' + (n + 1)], kick(PIC, u), M); const f = frame(IMG['macro-1'], PIC, M);
    { const b = mbar(), img = IMG['macro-' + (n + 1)]; // the page's own recording bar sits below this close view; bring it into it
      if (!again) { X.save(); rr(b.x, b.y, b.w, b.h, b.h / 2); X.clip(); X.drawImage(img, (b.s.x - 164) * 2, (b.s.y - 1) * 2, 472, 92, b.x, b.y, b.w, b.h); X.restore(); } }
    if (again) MST.forEach((s, i) => { const q = SPOT[s + v], p = f.at([q.x, q.y]); ring(p[0], p[1], q.w * f.z, q.h * f.z, seg(u, T0[i] - .16, T0[i] + .16)); });
  },
  ev: () => [{ t: 0, type: 'whip' }, { t: 2.6, type: 'pop' }, ...RT.map((t, n) => ({ t, type: 'step', n })), { t: DONE, type: 'done' }],
};
S.watch = { // a price falls while you do something else
  cap: [[.3, 9, 'It watches for you']], note: 'Illustration', light: true,
  draw(u, d) {
    stage(true); const f = eio(seg(u, 1.45, 1.7)), o = ei(seg(u, d - .18, d)), y = 470; X.save(); X.translate(CX, y); X.scale((1 - o) * back(seg(u, -.1, .12), 1.2), 1); X.translate(-CX, -y); card(CX - 620, 190, 1240, 560, 44, '#fff'); font(56, 600, 'Georgia'); say(null, 'Island ferry, Monday', CX - 540, 290, 60, COL.ink, { align: 'left', fam: 'Georgia' }); say(null, 'Island Ferry Co.', CX - 540, 362, 36, '#6A707C', { align: 'left', wt: 500, fam: 'Inter' });
    X.save(); X.beginPath(); X.rect(CX - 560, 420, 1120, 280); X.clip(); say(null, '₹640', CX - 540, 565 - f * 290, 230, COL.ink, { align: 'left' }); say(null, '₹480', CX - 540, 565 + (1 - f) * 290, 230, '#23603C', { align: 'left' }); X.restore();
    X.restore(); const a = back(seg(u, 1.9, 2.1), 1.1) * (1 - o); if (a > 0) { const w = 700, h = 150, x = W - 70 - w * a, yy = 60; card(x, yy, w, h, 26, COL.ink, 'rgba(0,0,0,.4)'); X.save(); X.fillStyle = '#C9D3E6'; diamond(x + 78, yy + 75, .3); X.fill(); X.restore(); say(null, 'Changed: Island ferry', x + 140, yy + 52, 40, '#fff', { align: 'left' }); say(null, 'Now: ₹480', x + 140, yy + 102, 34, '#B9BEC9', { align: 'left', wt: 500, fam: 'Inter' }); }
  },
  ev: () => [{ t: 0, type: 'whip' }, { t: 1.5, type: 'drop2' }, { t: 1.9, type: 'ping' }],
};
function phoneBody(x, y, w, h) { card(x, y, w, h, 56, '#101114', 'rgba(20,24,34,.4)'); X.fillStyle = '#F7F8FA'; rr(x + 16, y + 16, w - 32, h - 32, 42); X.fill(); X.fillStyle = '#101114'; rr(x + w / 2 - 50, y + 32, 100, 22, 11); X.fill(); }
const photo = (x, y, w, r = 16) => { const h = w * 9 / 16; X.save(); X.shadowColor = 'rgba(20,24,34,.35)'; X.shadowBlur = 34; X.shadowOffsetY = 12; X.fillStyle = '#fff'; rr(x, y, w, h, r); X.fill(); X.restore(); X.save(); rr(x, y, w, h, r); X.clip(); const s = SPOT.video; X.drawImage(IMG['video!'], s.x * 2, s.y * 2, s.w * 2, s.h * 2, x, y, w, h); X.restore(); };
S.phone = { // scan, and photos and links go both ways
  cap: [[.3, 9, 'No app, no account']], note: 'Illustration', light: true,
  draw(u, d) {
    stage(true); const o = ei(seg(u, d - .25, d)), L = V ? { x: 90, y: 440, w: 900, h: 500 } : { x: 170, y: 90, w: 980, h: 720 }, F = V ? { x: 350, y: 1000, w: 380, h: 500 } : { x: 1310, y: 60, w: 400, h: 770 }, a = .5 * (1 - eo(seg(u, 0, .22))), on = u >= .85;
    X.save(); X.globalAlpha = 1; card(L.x, L.y, L.w, L.h, 30, '#fff'); X.fillStyle = '#EDF0F5'; X.beginPath(); X.roundRect(L.x, L.y, L.w, 60, [30, 30, 0, 0]); X.fill(); X.fillStyle = '#B9BEC9'; for (let i = 0; i < 3; i++) { X.beginPath(); X.arc(L.x + 40 + i * 30, L.y + 30, 9, 0, 7); X.fill(); }
    const q = V ? 330 : 440, qx = L.x + L.w / 2 - q / 2, qy = L.y + 60 + (L.h - 60 - q) / 2; if (!on) { X.imageSmoothingEnabled = false; X.drawImage(IMG.qr, qx, qy, q, q); X.imageSmoothingEnabled = true; }
    X.save(); X.translate(a * 500 * (V ? 0 : 1), a * 600 * (V ? 1 : 0)); phoneBody(F.x, F.y, F.w, F.h); const sy = F.y + (V ? 90 : 130);
    if (!on) { const m = seg(u, .3, .8), z = F.w - 130, bx = F.x + 65, by = F.y + F.h / 2 - z / 2; X.imageSmoothingEnabled = false; X.drawImage(IMG.qr, bx + 30, by + 30, z - 60, z - 60); X.imageSmoothingEnabled = true; X.strokeStyle = COL.deep; X.lineWidth = 8; for (const [px, py, sx, ssy] of [[bx, by, 1, 1], [bx + z, by, -1, 1], [bx, by + z, 1, -1], [bx + z, by + z, -1, -1]]) { X.beginPath(); X.moveTo(px + sx * 44, py); X.lineTo(px, py); X.lineTo(px, py + ssy * 44); X.stroke(); } X.fillStyle = COL.deep; X.fillRect(bx, by + z * m, z, 5); }
    else { say(null, 'Connected', F.x + F.w / 2, sy, 40, '#23603C', { fam: 'Inter' }); const g = eio(seg(u, 1.9, 2.25)); if (g >= 1) { X.fillStyle = '#EDF0F5'; rr(F.x + 40, sy + (V ? 210 : 330), F.w - 80, 84, 20); X.fill(); say(null, 'fieldnotes.example', F.x + F.w / 2, sy + (V ? 252 : 372), 30, COL.deep, { fam: 'Inter' }); } } X.restore();
    if (on) { if (u < 1.5) alpha(1 - seg(u, 1.3, 1.5), () => { const c = back(seg(u, .85, 1.0), 1.4), my = L.y + 30 + L.h / 2, q = V ? 60 : 80; X.save(); X.translate(L.x + L.w / 2, my - q * .7); X.scale(c, c); X.fillStyle = '#3C8A5B'; X.beginPath(); X.arc(0, 0, q, 0, 7); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = q * .2; X.lineCap = 'round'; X.lineJoin = 'round'; X.beginPath(); X.moveTo(-q * .42, 0); X.lineTo(-q * .1, q * .34); X.lineTo(q * .46, -q * .34); X.stroke(); X.restore(); say(null, 'Phone connected', L.x + L.w / 2, my + q * .95, V ? 52 : 60, COL.ink); }); const w0 = F.w - 90, x0 = F.x + 45, y0 = sy + (V ? 40 : 70), w1 = V ? 560 : 820, x1 = L.x + (L.w - w1) / 2, y1 = L.y + (V ? 110 : 130), g = eio(seg(u, 1.1, 1.5)); photo(x0, y0, w0); if (g > 0) { const w = lerp(w0, w1, g), yy = lerp(y0, y1, g) - Math.sin(Math.PI * g) * 60; photo(lerp(x0, x1, g), yy, w); } const k = eio(seg(u, 1.85, 2.25)); if (k > 0 && k < 1) { const lw = 420, px = lerp(L.x + L.w / 2, F.x + F.w / 2, k), py = lerp(L.y + L.h * .8, sy + (V ? 252 : 372), k) - Math.sin(Math.PI * k) * 80; card(px - lw / 2, py - 42, lw, 84, 42, '#fff'); say(null, 'fieldnotes.example', px, py, 34, COL.deep, { fam: 'Inter' }); } }
    X.restore(); if (o) { X.fillStyle = `rgba(3,3,4,${o})`; X.fillRect(0, 0, W, H); }
  },
  ev: () => [{ t: .05, type: 'whip' }, { t: .85, type: 'keep' }, { t: 1.1, type: 'send' }, { t: 1.5, type: 'done' }, { t: 1.85, type: 'send' }],
};
const CMDS = ['gamblium-cli research open books.example', 'gamblium-cli research login'], ASKT = V ? 0 : 4;
const askR = () => { const k = V ? 1.72 : 1.95, w = 560 * k, h = 420 * k; return { k, w, h, x: CX - w / 2, y: CY - h / 2 }; };
function askCard(u, d) {
  const r = askR(), a = back(seg(u, 0, .18), 1.1), f = ei(seg(u, d - .3, d)); X.save(); X.translate(CX, CY); X.scale(lerp(.86, 1, a), lerp(.86, 1, a)); X.translate(-CX, -CY); X.save(); X.shadowColor = 'rgba(190,200,222,.3)'; X.shadowBlur = 90; X.fillStyle = '#EEF0F3'; rr(r.x, r.y, r.w, r.h, 36); X.fill(); X.restore(); X.save(); rr(r.x, r.y, r.w, r.h, 36); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(IMG.ask, r.x, r.y, r.w, r.h); X.restore(); X.restore();
  const b = SPOT['ask-1h']; if (u > 1.2) { X.fillStyle = '#121316'; const g = f, x = r.x + b.x * r.k, y = r.y + b.y * r.k, q = lerpR({ x, y, w: b.w * r.k, h: b.h * r.k, r: 18 }, { x: -80, y: -80, w: W + 160, h: H + 160, r: 0 }, g); rr(q.x, q.y, q.w, q.h, q.r); X.fill(); if (!f) say(null, '1 hour', x + b.w * r.k / 2, y + b.h * r.k / 2 + 1, 15 * r.k, '#fff', { fam: 'Inter' }); }
}
const ask1 = (u) => { const r = askR(), b = SPOT['ask-1h']; return [r.x + (b.x + b.w / 2) * r.k, r.y + (b.y + b.h / 2) * r.k]; };
S.agent = { // an agent drives a browser with no window; the person is asked
  cap: V ? [[.2, 9, 'It asks first']] : [[.5, 3.95, 'Your AI’s own browser'], [4.15, 9, 'It asks first']], note: (u) => (u < ASKT ? 'Dashed: a browser with no window. Illustration' : ''),
  ptr: (d) => [[ASKT + 1.2, ask1, 1]],
  draw(u, d) {
    stage(false); if (u >= ASKT) return askCard(u - ASKT, d - ASKT);
    card(160, 70, 1600, 260, 30, '#101114', 'rgba(0,0,0,.6)'); X.strokeStyle = 'rgba(255,255,255,.2)'; X.lineWidth = 1.5; rr(160, 70, 1600, 260, 30); X.stroke();
    [[.1, 1.0], [2, 2.75]].forEach(([a, b], n) => { if (u < a) return; const s = CMDS[n], c = Math.floor(s.length * seg(u, a, b)); say(null, '>', 210, 150 + n * 94, 46, '#8FA3C4', { align: 'left', fam: 'monospace' }); const w = say(null, s.slice(0, c), 252, 150 + n * 94, 46, '#F2F4F8', { align: 'left', fam: 'monospace', wt: 500 }); if (u < b + .2) { X.fillStyle = '#F2F4F8'; X.fillRect(258 + w, 126 + n * 94, 22, 48); } });
    if (u > 1.05) { const a = eo(seg(u, 1.05, 1.25)), r = { x: 420, y: 372, w: 1080, h: 474, r: 26 }; X.save(); X.globalAlpha = .62 * a; rr(r.x, r.y, r.w, r.h, r.r); X.clip(); const f = frame(IMG['macro-1'], r, { x: 530, y: 190, z: 1.45 }); X.drawImage(IMG['macro-1'], f.sx * 2, f.sy * 2, f.vw * 2, f.vh * 2, r.x, r.y, r.w, r.h); X.restore(); X.save(); X.setLineDash([22, 16]); X.lineDashOffset = -u * 60; X.strokeStyle = '#C9D3E6'; X.lineWidth = 4; rr(r.x, r.y, r.w, r.h, r.r); X.stroke(); X.restore(); }
  },
  ev: (d) => [...(V ? [] : [...[...Array(14).keys()].map((n) => ({ t: .1 + n * .065, type: 'key', n })), { t: 1.05, type: 'pop' }, ...[...Array(11).keys()].map((n) => ({ t: 2 + n * .068, type: 'key', n }))]), { t: ASKT, type: 'ping' }, { t: d - .3, type: 'close' }],
};
const PT = [[0, 'a01'], [.2, 'a02'], [.38, 'a03'], [.56, 'a04'], [.74, 'a05'], [.92, 'a06'], [1.45, 'a07']];
S.pentest = { // recorded earlier on our own practice server; nothing is tested for this film
  cap: [[.3, 9, 'Test your own sites']], note: 'Recorded on our own practice server',
  ptr: () => [[1.35, () => frame(IMG['pt-a06'], PIC, Q0, 1).at([176, 47]), 1], [2, null]],
  draw(u, d) {
    stage(false); const n = PT.filter(([t]) => u >= t).pop()[1];
    page(IMG['pt-' + n], u < 1.45 ? kick(PIC, u) : lerpR(PIC, PR, eo(seg(u, 1.45, 1.8))), u < 1.45 ? Q0 : lerpV(Q0, V ? { x: 160, y: 166, z: 3 } : { x: 296, y: 160, z: 2.7 }, eo(seg(u, 1.45, 1.8))), 1, true);
  },
  ev: () => [{ t: 0, type: 'whip' }, ...PT.slice(1, 6).map(([t], n) => ({ t, type: 'step', n })), { t: 1.45, type: 'pop' }],
};
const Q0 = V ? { x: 235, y: 160, z: 2.05 } : { x: 370, y: 140, z: 2.15 };
const LK = { x: 975, y: 402, z: 1.9 };
S.look = { // one click: our own pages turn light at once
  cap: [[.3, 9, 'Make it yours']],
  ptr: () => [[.8, () => frame(IMG['welcome-dark'], PIC, LK).at(spot('w-light')), 1], [1.95, null]],
  draw(u) { const lit = u >= .9, nt = u >= 1.7; stage(lit); page(IMG[nt ? 'newtab-light' : lit ? 'welcome-light' : 'welcome-dark'], u < .2 ? kick(PIC, u) : nt ? kick(PIC, u - 1.7, .16) : PIC, nt ? { x: 720, y: 262, z: 1.5 } : LK, 2, !lit); },
  ev: () => [{ t: 0, type: 'whip' }, { t: .9, type: 'done' }, { t: 1.7, type: 'open' }],
};
const GRID = [['downloads!', 'Torrents', 395, 590, 1.6], ['tabs!', 'Where memory goes', 1218, 420, 1.12], ['sessions!', 'Sessions', 430, 590, 1.35], ['commandbar!', 'Search everything', 160, 85, 1.25], ['t-look!', 'Four themes', 735, 432, 1.02], ['security!', 'Security check-up', 420, 95, 1.05], ['t-shortcuts!', 'Your own shortcuts', 838, 312, 2.3], ['t-popup!', 'One menu', 150, 95, 1.35], ['t-history!', 'History', 400, 215, 1.5], ['awake!', 'Keep a tab awake', 690, 400, 1.6], ['t-popup!', 'Tor windows', 150, 222, 1.6], ['t-look!', 'Colour sets', 735, 750, 1.15]];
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
    stage(false); const a = back(seg(u, -.06, .24), 1.2); alpha(1, () => logo(IMG.dark, CX, CYE, (V ? 820 : 940) * lerp(.7, 1, a)));
    const row = (id, s, y, px, at, col, o) => { if (u < at) return; const i = eo(seg(u, at, at + .16)); X.save(); X.beginPath(); X.rect(0, y - px * .75, W, px * 1.5); X.clip(); X.translate(0, (1 - i) * px * 1.5); say(null, s, CX, y, px, col, o); X.restore(); font(px, o?.wt || 600, o?.fam); const w = X.measureText(s).width; texts.push({ id, text: s, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 }); };
    row('end1', 'A Windows browser built on Brave', CYE + 178, 60, .25, COL.white); row('end2', 'Free and open source', CYE + 268, 46, .4, '#9DA1AA', { wt: 500 }); row('end3', 'github.com/JuteBags/Gamblium-open-source', CYE + (V ? 420 : 390), V ? 46 : 44, .55, COL.white, { wt: 500, fam: 'Inter' });
  },
  ev: () => [{ t: 0, type: 'end' }],
};

/* ---------- the two edits ---------- */
const EDIT = V
  ? [['burst', 3.5], ['heat', 2], ['mark', 1], ['frost', 3.5], ['comment', 3], ['numbers', 6], ['video', 3.5], ['pdf', 3.5], ['macro', 6], ['phone', 3], ['agent', 3], ['pentest', 3.5], ['grid', 1.5], ['end', 6]]
  : [['burst', 3.5], ['heat', 2], ['mark', 1.5], ['frost', 3.5], ['comment', 3.5], ['numbers', 6.5], ['download', 4.5], ['video', 3.5], ['frame', 3.5], ['pdf', 5.5], ['macro', 6.5], ['watch', 3], ['phone', 3.5], ['agent', 6.5], ['pentest', 3.5], ['look', 3], ['grid', 3], ['end', 6]];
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
function render(t) {
  const c = CUT.find((q) => t < q.t0 + q.d) || CUT[CUT.length - 1], u = t - c.t0; c.s.draw(u, c.d); { const n = typeof c.s.note === 'function' ? c.s.note(u) : c.s.note; if (n) note(n, c.s.light); }
  for (const [n, [a, b, s]] of (c.s.cap || []).entries()) caption(u, a, Math.min(b, c.d), s, c.k + n); pointer(t, c);
}
window.DUR = DUR;
window.render = (t) => { texts = []; X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.shadowColor = 'transparent'; X.setLineDash([]); X.lineCap = 'butt'; X.lineJoin = 'miter'; X.imageSmoothingEnabled = true; render(clamp(t, 0, DUR - 1e-4)); };
window.TEXTS = () => texts;
window.EV = [...CUT.map((c) => ({ t: c.t0, type: 'shot', k: c.k, d: c.d })), ...CUT.flatMap((c) => (c.s.ev?.(c.d) || []).map((e) => ({ ...e, t: c.t0 + e.t }))), ...KEYS.filter((k) => k.click).map((k) => ({ t: k.t, type: 'click' })),
  ...CUT.flatMap((c) => (c.s.cap || []).map(([a, b, s]) => ({ t: c.t0 + a, type: 'cap', to: c.t0 + Math.min(b, c.d), s })))].sort((a, b) => a.t - b.t);
await Promise.all([...FILES.map(([k, f]) => load(k, f)), document.fonts.load('600 40px InterTight'), document.fonts.load('500 40px Inter')]);
window.render(0); window.READY = true;
