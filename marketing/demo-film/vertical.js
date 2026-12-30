// The vertical film: fast, on the beat, planned in bars. Its own film, not a cut of the wide one. 1080x1920 (?fmt=v).
// 35 bars at 140 BPM, 60 s. The tempo is set here and nowhere else; every time is worked out from its bar number.
// Phone apps draw their buttons over the film: below y = 850 no words or buttons past x = 920, nothing to read below 1500.
import * as K from './kit.js';
const { W, H, X, COL, rr, font, mix, alpha, stage, N, COLS, USED, used, CLICK, wall, cursor, logo, clamp, lerp, seg, ss, eio, eo, ei, back, hash } = K;
const BPM = 140, BEAT = 60 / BPM, BAR = 4 * BEAT, FPS = 30, CX = W / 2;
// The measured test (docs/features-diff.md). Brave's tab states were not recorded: nothing here says anything about them.
const TEST = { gb: [['Brave', 4.4], ['Gamblium', 1.8]], scale: 5, lines: ['Same 45 tabs. 6 in use. 8 minutes.', '16 GB laptop, 1 to 3 GB free once loaded.', 'Both as installed. Median of 3 runs.'], asleep: ['22 to 28 of Gamblium\'s tabs were asleep.', 'They reload when opened.'] };

/* ---------- words ---------- */
let texts = [];
const say = (id, s, x, y, px, col, o = {}) => { font(px, o.wt || 700, o.fam); X.textAlign = o.align || 'center'; X.textBaseline = 'middle'; X.fillStyle = col; X.fillText(s, x, y); const w = X.measureText(s).width, x0 = o.align === 'left' ? x : x - w / 2; if (id) { const m = X.getTransform(), at = (p, q) => [m.a * p + m.e, m.d * q + m.f], [a, b] = at(x0, y - px / 2), [c, d] = at(x0 + w, y + px / 2); texts.push({ id, text: s, pass: o.pass, x0: a, x1: c, y0: b, y1: d }); } return w; };
const fit = (s, px, w, wt = 700, fam) => { font(px, wt, fam); return Math.min(px, px * w / X.measureText(s).width); };
// Ripple: words arrive letter by letter, each a little after the last. Never used on figures or on the interface.
function ripple(id, s, y, px, col, u, pass) { font(px, 700); const w = X.measureText(s).width; let x = CX - w / 2; X.textAlign = 'left'; X.textBaseline = 'middle'; [...s].forEach((c, i) => { const q = seg(u, i * .008, i * .008 + .15), cw = X.measureText(c).width; if (q > 0) { X.save(); X.fillStyle = col; X.translate(x + cw / 2, y + (1 - eo(q)) * px * .5); const z = lerp(1.35, 1, eo(q)); X.scale(z, z); X.globalAlpha *= eo(q); X.fillText(c, -cw / 2, 0); X.restore(); } x += cw; }); if (u > 0) texts.push({ id, text: s, pass, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 }); }
// A feature's name, with a raised asterisk: what it means is on the end card.
const star = (s, y, px, light) => { font(px, 700); const w = X.measureText(s).width; say(null, '*', CX + w / 2 + 6, y + px * .02, px * .7, light ? '#6A707C' : '#9DA1AA', { wt: 600, align: 'left' }); };
const title = (s, light, px = 82, real) => { const p = fit(s, px, 880); say('name', s, CX, 262, p, light ? COL.ink : COL.white); if (!real) star(s, 262, p, light); };   // real: measured, so no asterisk
const under = (id, s) => say(id, s, CX, 354, fit(s, 54, 900, 600), '#3F5A85', { wt: 600 });
const hit = (u, t, amt) => (u < t ? 0 : amt * Math.exp(-(u - t) * 14));
const grow = (cx, cy, z, f) => { X.save(); X.translate(cx, cy); X.scale(z, z); X.translate(-cx, -cy); f(); X.restore(); };

/* ---------- real pages ---------- */
const IMG = {}, load = (k, f) => new Promise((r, j) => { const i = new Image(); i.onload = () => { IMG[k] = i; r(); }; i.onerror = () => j(new Error('missing ' + f)); i.src = 'shots/' + f; });
const FILES = [['light', 'lockup-light.svg'], ['dark', 'lockup-dark.svg'], ['qr', 'qr.png'], ['save', 'tour/save.png'], ['ask', 'tour/ask-login.png'],  ['song0', 'lyrics/1.png'], ['song1', 'lyrics/5.png'],
  ...['video-v', 'video-menu-v', 'video', 'pdf-edited-v', 'pdf-sign-v', 'pdf-signed-v', 'pdf-sent-v', ...[0, 1, 2, 3, 4, 5, 6].map((n) => `pdf-type-${n}-v`), 'macro-8', 'guide-long', 'inbox-ravi', 'ti-shields', 'dk-light-v', 'dk-dark-v', 'lg-site-v', 'lg-run-1-v', 'lg-run-2-v', 'lg-stop-v', 'lg-on-1-v', 'lg-on-2-v', 'lg-on-3-v', 'lg-on-4-v', 'lg-done-v', ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `li-${n}-v`), 'commandbar', 'security', 't-look', 't-organize', 't-lock', 't-shortcuts', 'newtab-light', 'x-compress', 'inbox-asha'].map((k) => [k, `tour/${k}.png`]),
  ...[100, 120, 140, 160, 180].map((n) => ['xv' + n, `tour/x-vol-${n}.png`])];
const SPOT = await (await fetch('shots/tour/spots.json')).json(), spot = (n, fx = .5, fy = .5) => [SPOT[n].x + SPOT[n].w * fx, SPOT[n].y + SPOT[n].h * fy];
const PIC = { x: 60, y: 416, w: 960, h: 1070, r: 34 };
const lerpR = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), r: lerp(a.r, b.r, t) });
const lerpV = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: Math.exp(lerp(Math.log(a.z), Math.log(b.z), t)) });
// view {x, y: the centre, in page pixels; z: screen pixels per page pixel}. Never shows past the page's edge.
function frame(img, r, v, dpr = 2) { const pw = img.width / dpr, ph = img.height / dpr, z = Math.max(v.z, r.w / pw, r.h / ph), vw = r.w / z, vh = r.h / z, sx = clamp(v.x - vw / 2, 0, pw - vw), sy = clamp(v.y - vh / 2, 0, ph - vh); return { sx, sy, vw, vh, z, at: (p) => [r.x + (p[0] - sx) * z, r.y + (p[1] - sy) * z] }; }
const card = (x, y, w, h, r, fill, shadow = 'rgba(30,36,50,.26)') => { X.save(); X.shadowColor = shadow; X.shadowBlur = 50; X.shadowOffsetY = 18; X.fillStyle = fill; rr(x, y, w, h, r); X.fill(); X.restore(); };
function page(img, r, v, dpr = 2) { const f = frame(img, r, v, dpr); card(r.x, r.y, r.w, r.h, r.r, '#fff'); X.save(); rr(r.x, r.y, r.w, r.h, r.r); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(img, f.sx * dpr, f.sy * dpr, f.vw * dpr, f.vh * dpr, r.x, r.y, r.w, r.h); X.restore(); X.strokeStyle = 'rgba(18,19,22,.14)'; X.lineWidth = 1.5; rr(r.x, r.y, r.w, r.h, r.r); X.stroke(); return f; }
// The pointer: [when it arrives, where, does it click]. It takes 7 frames to get anywhere.
function pointer(u, keys) {
  let k = 0; while (k + 1 < keys.length && keys[k + 1][0] - .24 <= u) k++;
  const at = (q) => (typeof q[1] === 'function' ? q[1](u) : q[1]), to = at(keys[k]); if (!to) return;
  const from = (k && at(keys[k - 1])) || to, e = k ? eio(seg(u, keys[k][0] - .24, keys[k][0])) : 1, last = keys.filter((q) => q[2] && q[0] <= u).pop();
  cursor(lerp(from[0], to[0], e), lerp(from[1], to[1], e), last ? seg(u, last[0], last[0] + .2) % 1 : 0);
}
const tick = (x, y, r) => { X.save(); X.fillStyle = '#3C8A5B'; X.beginPath(); X.arc(x, y, r, 0, 7); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = r * .21; X.lineCap = 'round'; X.lineJoin = 'round'; X.beginPath(); X.moveTo(x - r * .42, y); X.lineTo(x - r * .1, y + r * .35); X.lineTo(x + r * .47, y - r * .35); X.stroke(); X.restore(); };

/* ---------- the opening: 45 tabs, and the one from March ---------- */
const opening = (u, lit) => wall({ x: CX, y: H / 2, z: 1 }, (i) => { const row = Math.floor(i / COLS), t = row < 3 ? -1 : Math.floor((row - 1) / 2) * BEAT, n = USED.indexOf(i), on = lit >= 0 && n >= 0 && lit >= n * .07; return u < t ? null : { white: on, clock: 3 + u, s: back(seg(u, t, t + .16), 1.2) * (on ? 1 + .14 * Math.sin(Math.PI * seg(lit, n * .07, n * .07 + .18)) : 1) }; });
const JUNK = { x: 230, y: 660, w: 600, h: 640 };
function dusty(u, fat) { // an old tab, eating memory: a cartoon, nobody's real page
  const { x, y, w, h } = JUNK, cx = x + w / 2, b = 20 + fat * 30, chew = Math.exp(-((u % BEAT) * 9)), ink = '#2A2620';
  X.save(); X.translate(cx, y + h); X.scale(1 + .03 * chew, 1 - .03 * chew); X.translate(-cx, -y - h);
  X.save(); X.shadowColor = 'rgba(0,0,0,.6)'; X.shadowBlur = 60; X.shadowOffsetY = 26; X.fillStyle = '#D8CDB8'; X.beginPath(); X.moveTo(x + 30, y); X.lineTo(x + 300, y); X.lineTo(x + 320, y + 70); X.lineTo(x + w - 20, y + 70); X.bezierCurveTo(x + w + b, y + h * .35, x + w + b * 1.4, y + h * .8, x + w - 40, y + h); X.lineTo(x + 40, y + h); X.bezierCurveTo(x - b * 1.4, y + h * .8, x - b, y + h * .35, x + 10, y + 70); X.closePath(); X.fill(); X.restore();
  X.fillStyle = '#A8997D'; for (const [a, c, d] of [[110, 28, 150], [80, 112, 300]]) { rr(x + a, y + c, d, 18, 9); X.fill(); }
  for (const e of [-1, 1]) { X.fillStyle = ink; X.beginPath(); X.ellipse(cx + e * 92, y + 262, 24, 30, 0, 0, 7); X.fill(); X.strokeStyle = ink; X.lineWidth = 9; X.beginPath(); X.moveTo(cx + e * 60, y + 212); X.lineTo(cx + e * 126, y + 200); X.stroke(); X.fillStyle = '#B9AB8E'; X.beginPath(); X.ellipse(cx + e * 170, y + 344, 38, 24, 0, 0, 7); X.fill(); }
  X.fillStyle = ink; X.beginPath(); X.ellipse(cx, y + 372, 58, 14 + 34 * (1 - chew), 0, 0, 7); X.fill();
  X.strokeStyle = 'rgba(90,80,62,.55)'; X.lineWidth = 3; for (let i = 0; i < 4; i++) { const a = .1 + i * .42; X.beginPath(); X.moveTo(x + w - 24, y + 74); X.lineTo(x + w - 24 - Math.cos(a) * 170, y + 74 + Math.sin(a) * 170); X.stroke(); } for (const q of [60, 105, 150]) { X.beginPath(); X.arc(x + w - 24, y + 74, q, 1.7, 3.05); X.stroke(); }
  X.restore(); X.fillStyle = 'rgba(226,217,198,.5)'; for (let i = 0; i < 26; i++) { X.beginPath(); X.arc(150 + 780 * hash(i), 620 + ((hash(i + 9) * 800 + u * (14 + 22 * hash(i + 4))) % 800), 2 + 4 * hash(i + 2), 0, 7); X.fill(); }
}
const chip = (x, y, z, a) => { X.save(); X.translate(x, y); X.rotate(a); X.scale(z, z); X.fillStyle = '#2F6B4C'; rr(-105, -42, 210, 84, 12); X.fill(); X.fillStyle = '#D6B45A'; for (let i = 0; i < 9; i++) X.fillRect(-92 + i * 21, 42, 12, 14); X.fillStyle = '#17191D'; for (const q of [-78, 38]) { rr(q, -26, 40, 46, 5); X.fill(); } say(null, 'RAM', 0, -2, 34, '#fff'); X.restore(); };

/* ---------- the freeze ---------- */
const frostAt = (i) => (i === CLICK ? .02 : BEAT + Math.floor(i / COLS) * BEAT / 4 + hash(i) * .06);           // the recipe tab, then a row every quarter beat
const napping = [...Array(N).keys()].filter((i) => !used.has(i) && i !== CLICK).sort((a, b) => hash(a + 5) - hash(b + 5)).slice(0, 28).sort((a, b) => a - b), sleepAt = {};
napping.forEach((i, n) => { sleepAt[i] = (4 + Math.floor(n / 7)) * BEAT; });   // seven neighbours together on every beat of the second bar
const wallAt = (u, z = 1) => wall({ x: CX, y: H / 2, z }, (i) => { const f = used.has(i) ? 0 : ss(seg(u, frostAt(i), frostAt(i) + .12)), big = i === CLICK ? .5 * (1 - eio(seg(u, BEAT / 2, BEAT))) : 0; return { white: used.has(i), clock: f > .2 ? 6 + frostAt(i) : 6 + u, frost: f, sleep: sleepAt[i] !== undefined ? ss(seg(u, sleepAt[i], sleepAt[i] + .14)) : 0, s: 1 + big - .1 * Math.sin(Math.PI * seg(u, frostAt(i), frostAt(i) + .18)) * !used.has(i) + .16 * Math.sin(Math.PI * seg(u, (sleepAt[i] ?? 99) - .06, (sleepAt[i] ?? 99) + .14)) }; });
const slow = (u) => 1 + .03 * seg(u, 0, 3 * BAR);

/* ---------- the test and its figures ---------- */
const conditions = (n, light) => { for (let i = 0; i < n; i++) say('cond' + i, TEST.lines[i], CX, 390 + i * 64, fit(TEST.lines[i], 48, 930, 600, 'Inter'), light ? '#3A3F4A' : i ? '#C3C8D2' : COL.white, { wt: 600, fam: 'Inter' }); };
const BX = 90, BW = 800, BH = 66, rowY = (n) => 904 + n * 454;
const asleepLine = (light) => TEST.asleep.forEach((s, i) => say('asleep' + i, s, BX, 1498 + i * 52, 42, light ? '#3A3F4A' : '#C3C8D2', { wt: 600, fam: 'Inter', align: 'left' }));
const B = 84, G = 16, BC = 9, GRIDW = BC * B + (BC - 1) * G, LIT = [4, 11, 18, 25, 33, 41];                   // 45 blocks, 9 x 5; which six are lit is drawn
function blocks(x, y, k, shown, lit) { for (let i = 0; i < N; i++) { const a = shown(i); if (a <= 0) continue; const s = lerp(1.5, 1, eo(a)), on = LIT.includes(i) && lit > 0; X.save(); X.globalAlpha *= Math.min(1, a * 3); X.translate(x + (i % BC) * (B + G) * k + B * k / 2, y + Math.floor(i / BC) * (B + G) * k + B * k / 2); X.scale(k * s * (on ? 1 + .14 * Math.sin(Math.PI * seg(lit, 0, .25)) : 1), k * s); X.fillStyle = on ? COL.white : '#4A4E58'; rr(-B / 2, -B / 2, B, B, 16); X.fill(); X.restore(); } }
function laptop(cx, y, w, ram, shown, lit) { // a plain laptop: the blocks on its screen, and a gauge with no figure on it
  const h = w * .66, x = cx - w / 2, k = (w - w * .14) / GRIDW; X.fillStyle = '#101114'; rr(x, y, w, h, w * .035); X.fill(); X.strokeStyle = '#8B909A'; X.lineWidth = w * .008; X.stroke(); X.fillStyle = '#8B909A'; rr(x - w * .07, y + h + w * .012, w * 1.14, w * .035, w * .0175); X.fill();
  blocks(x + w * .07, y + w * .06, k, shown, lit); const gx = x + w * .2, gy = y + h - w * .115, gw = w * .73, gh = w * .055; say(null, 'RAM', x + w * .07, gy + gh / 2, w * .052, COL.white, { align: 'left' }); X.fillStyle = '#26292E'; rr(gx, gy, gw, gh, gh / 2); X.fill(); if (ram > 0) { X.fillStyle = '#C3C8D2'; rr(gx, gy, Math.max(gh, gw * ram), gh, gh / 2); X.fill(); }
}
const names = (light) => TEST.gb.forEach(([who], n) => say('who' + n, who, BX, rowY(n) - 290, 60, light ? COL.ink : COL.white, { align: 'left', wt: 600, pass: true }));
const track = (n, inset, fill, line) => { rr(BX + inset, rowY(n) + inset * .1, BW - 2 * inset, BH - inset * .2, BH / 2); if (fill) { X.fillStyle = fill; X.fill(); } if (line) { X.strokeStyle = line; X.lineWidth = 4; X.stroke(); } };
const SILENT = 3.5 * BEAT;   // the music stops for half a beat before the drop
// Two laptops, alike, standing where the two tracks will be.
const LAP = (n) => ({ x: BX + BW / 2 - 260, y: rowY(n) - 285, w: 520, h: 520 * .66 }), lands = (i) => (i % BC) * .008 + Math.floor(i / BC) * BEAT / 2;
const bothLaptops = (n, u, push) => { const L = LAP(n), cx = L.x + L.w / 2; grow(cx, L.y + L.h / 2, 1 + push * .03 * seg(u, 0, 2 * BAR), () => laptop(cx, L.y, L.w, .87 * eo(seg(u, BAR, BAR + .3)), (i) => seg(u, lands(i), lands(i) + .1), u + .01)); }

/* ---------- where things happen in the features ---------- */
const VA = { x: 300, y: 470, z: 1.68 }, VB = { x: 343, y: 455, z: 1.9 }, RC = [311, 278], videoV = (u) => lerpV(VA, VB, eio(seg(u, BEAT, BEAT + .24))), onVideo = (p) => (u) => frame(IMG['video-v'], PIC, videoV(u)).at(p);
const SH = { x: 70, y: 590, k: 1.86 }, onSheet = (p) => [SH.x + p[0] * SH.k, SH.y + p[1] * SH.k];
// The sign in the sample video, in the video's pixels: its words are read off the frame.
const SIGN = [['Ferry times', 385, 104, 500], ['First boat 06:40', 562, 68, 740], ['Every hour until 18:40', 666, 68, 740], ['Last boat 19:15', 770, 68, 740]], READ = (i) => i * BEAT / 2 + .1;
const volAt = (u) => [0, 1, 2, 3].reduce((v, n) => v + 20 * eo(seg(u, n * BEAT, n * BEAT + .14)), 100), VR = { x: 60, y: 430, w: 960, h: 170, r: 30 }, VV = { x: 190, y: 29.5, z: 2.53 };
const PV = { x: 310, y: 222, z: 2.5 }, SIGNV = { x: 300, y: 500, z: 1.72 }, DONEV = { x: 270, y: 555, z: 2.3 };
const DLV = { x: 300, y: 397, z: 1.66 }, DLN = { x: 248, y: 350, z: 2 };   // the narrow Downloads page: its box, its rows
// The question and its answers, two pieces of the real window with the lines between them left out: a phone can read these.
const ASKC = { x: 50, y: 610, w: 870, h: 480 }, ASKQ = { x: 96, y: 52, w: 396, h: 62, X: 84, Y: 670, z: 2.08 }, ASKA = { x: 32, y: 286, w: 338, h: 38, X: 78, Y: 920, z: 2.42 };
const GRID = [['guide-long', 'Full-page screenshot', 720, 520, .2], [['inbox-asha', 'inbox-ravi'], 'Two accounts, one site', 130, 190, .75], ['commandbar', 'Command bar', 127, 85, 1.1], ['security', 'Security check-up', 415, 110, .8], ['t-look', 'Four themes', 690, 440, .8], ['t-organize', 'PDF merge', 256, 240, .85], ['t-lock', 'PDF lock', 582, 370, .75], ['t-shortcuts', 'Shortcuts', 838, 312, 1.7], ['macro-8', 'Macros', 420, 640, 1.05], ['newtab-light', 'New Tab cards', 454, 200, .62], ['ti-shields', 'Ad blocking, by Brave', 655, 195, 1], ['x-compress', 'PDF compress', 66, 640, 2.2]];
const URL_ = 'github.com/JuteBags/Gamblium-open-source';

/* ---------- the shots: name, bars, picture ---------- */
const SHOTS = [
  ['hook', 1, (u) => { stage(false); say('h1', '45 tabs open.', CX, 330, 150, COL.white); opening(u, -1); }],
  ['six', 1, (u) => { stage(false); say('h2', 'You use 6.', CX, 330, 170, COL.white); opening(9, u); }],
  ['roast', 2, (u) => { stage(false); const n = Math.min(7, Math.floor(u / BEAT)), q = u - n * BEAT, f = seg(q, .16, BEAT); grow(CX, 1000, lerp(.24, 1, eo(seg(u, 0, .3))), () => dusty(u, n + eo(seg(q, 0, .12))));
    if (u > .3 && f > 0 && f < 1) chip(lerp(n % 2 ? 1180 : -100, CX, eio(f)), lerp(820, JUNK.y + 372, eio(f)), lerp(1, .3, f * f), (n % 2 ? -1 : 1) * f * 1.6);
    if (u < BAR) { ripple('r1', 'That recipe?', 300, 136, COL.white, u + .05); if (u > BEAT) ripple('r2', 'From March.', 440, 110, '#E9C98F', u - BEAT); } else { ripple('r3', 'It\'s still here', 300, 136, COL.white, u - BAR + .02); ripple('r4', 'for the RAM.', 440, 136, COL.white, u - BAR); } }],
  ['mark', 1, (u) => { stage(true); grow(CX, 860, lerp(.8, 1, back(seg(u, 0, .2), 1.3)) * (1 + .02 * seg(u, 0, BAR)), () => logo(IMG.light, CX, 860, 860)); if (u > BEAT / 2) ripple('m1', 'A Windows browser', 1060, 84, COL.ink, u - BEAT / 2); }],
  ['video', 2, (u) => { // right-click a video, keep it
    stage(true); const t1 = BEAT + .06, t2 = 3 * BEAT + .06, t3 = 5 * BEAT + .06; page(IMG[u >= t1 && u < t2 ? 'video-menu-v' : 'video-v'], PIC, videoV(u)); title('Built-in video downloader', true);
    if (u >= t2 && u < t3) { X.save(); rr(PIC.x, PIC.y, PIC.w, PIC.h, PIC.r); X.clip(); X.fillStyle = 'rgba(20,24,30,.45)'; X.fillRect(0, 0, W, H); X.restore(); grow(CX, 940, lerp(.8, 1, back(seg(u, t2, t2 + .14), 1.2)), () => { const w = 460 * SH.k, h = 384 * SH.k; card(SH.x, SH.y, w, h, 30, '#fff'); X.save(); rr(SH.x, SH.y, w, h, 30); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(IMG.save, 0, 0, 920, 768, SH.x, SH.y, w, h); X.restore(); }); }
    if (u >= t3) grow(CX, 940, back(seg(u, t3, t3 + .18), 1.4), () => { card(110, 850, 800, 180, 44, COL.ink, 'rgba(0,0,0,.5)'); tick(202, 940, 46); say(null, 'Lecture 4.mp4', 276, 912, 58, '#fff', { align: 'left' }); say(null, 'Saved to Downloads', 276, 974, 42, '#B9BEC9', { align: 'left', wt: 500, fam: 'Inter' }); });
    pointer(u, [[0, onVideo([330, 330])], [BEAT, onVideo(RC), 1], [3 * BEAT, onVideo([400, 435]), 1], [5 * BEAT, onSheet([413, 352]), 1], [6 * BEAT, null]]);
  }],
  ['words', 1, (u) => { // its words, as text: a line of the sign every half beat, so the whole card is read
    stage(true); const sc = 572 / 2560, f = page(IMG['video-v'], PIC, { x: 208, y: 440, z: 2.55 * (1 + .03 * seg(u, 0, BAR)) }); title('Copy text from video', true); card(100, 1015, 800, 395, 34, '#fff', 'rgba(0,0,0,.4)');
    SIGN.forEach(([s, y, h, w], i) => { const k = eo(seg(u, READ(i), READ(i) + .14)); if (!k) return; const p = f.at([14 + 372 * sc, 218 + (y + h * .1) * sc]); X.fillStyle = 'rgba(143,163,196,.6)'; rr(p[0], p[1], w * sc * f.z * k, h * 1.25 * sc * f.z, 8); X.fill(); X.save(); X.globalAlpha *= k; say(null, s, 150, 1082 + i * 86 + (i ? 10 : 0), i ? 54 : 68, COL.ink, { align: 'left', wt: i ? 500 : 700, fam: i ? 'Inter' : 'InterTight' }); X.restore(); });
  }],
  ['volume', 1, (u) => { // two tabs play; one goes past 100 %, the other stays
    stage(true); title('Volume per tab', true, 98); const vol = volAt(u);
    [['Lecture 4', vol], ['Night radio', 100]].forEach(([s, v0], n) => { const y = 650 + n * 400, loud = v0 > 105; card(60, y, 960, 370, 34, '#fff'); if (n) { X.fillStyle = '#4B3A6B'; rr(100, y + 40, 176, 99, 14); X.fill(); X.strokeStyle = '#fff'; X.lineWidth = 8; for (const q of [16, 32]) { X.beginPath(); X.arc(188, y + 89, q, 0, 7); X.stroke(); } } else { const p = SPOT.video; X.save(); rr(100, y + 40, 176, 99, 14); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(IMG.video, p.x * 2, p.y * 2, p.w * 2, p.h * 2, 100, y + 40, 176, 99); X.restore(); }
      say(null, s, 310, y + 90, 62, COL.ink, { align: 'left' }); say(null, Math.round(v0 / 20) * 20 + '%', 690, y + 90, 62, n ? '#555B66' : loud ? '#A87510' : COL.ink, { align: 'left', fam: 'Inter' });
      for (let i = 0; i < 24; i++) { const h = v0 * (.35 + .65 * Math.abs(Math.sin(u * (6 + 3 * hash(i + n * 40)) + i * 1.3))); X.fillStyle = n ? '#8FA3C4' : loud ? '#D09A22' : COL.deep; rr(100 + i * 34, y + 345 - h, 23, h, 10); X.fill(); } });
    const f = page(IMG['xv' + (100 + 20 * Math.round((vol - 100) / 20))], VR, VV, 5); pointer(u, [[.1, (w) => { const x = volAt(w); return f.at([72 + (x > 105 ? 157 : 204) * x / 300, 30]); }, 1]]);
  }],
  ['lyrics', 1, (u) => { // two looks, half a bar each
    stage(true); page(IMG['inbox-asha'], PIC, { x: 300, y: 330, z: 1.75 }); title('Floating lyrics', true, 98);
    const n = +(u >= 2 * BEAT), q = u - n * 2 * BEAT, im = IMG['song' + n], sw = [1240, 1240, 1340][n], w = 860, h = w * im.height / sw, x = CX - 40 - w / 2, y = 1100 - h / 2; grow(CX - 40, 1100, (1 + .03 * Math.exp(-((u % BEAT) * 10))) * lerp(.86, 1, back(seg(q, 0, .14), 1.4)), () => { card(x, y, w, h, 40, '#2A2C31', 'rgba(0,0,0,.5)'); X.save(); rr(x, y, w, h, 40); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(im, (im.width - sw) / 2, 0, sw, im.height, x, y, w, h); X.restore(); });
  }],
  ['race', 1, (u) => { // the README's own test: the same 421 MiB file, one run each; both stop on their values
    stage(true); title('Downloads', true, 108, true); under('line', 'About as fast as aria2'); card(60, 480, 960, 860, 34, '#fff');
    [['Gamblium', 8.6, COL.deep], ['aria2', 8.8, '#8FA3C4']].forEach(([who, v, col], n) => { const y = 580 + n * 330, w = 790 * v / 10 * eio(seg(u, .1, 2 * BEAT)); say(null, who, 110, y, 66, COL.ink, { align: 'left' }); alpha(seg(u, 2 * BEAT - .08, 2 * BEAT), () => say('mib' + n, v.toFixed(1) + ' MiB/s', 110, y + 190, 84, n ? '#5B6B86' : col, { align: 'left' }));
      X.fillStyle = '#E3E7EE'; rr(110, y + 56, 790, 70, 35); X.fill(); if (w > 70) { X.save(); rr(110, y + 56, w, 70, 35); X.clip(); X.fillStyle = col; X.fillRect(110, y + 56, w, 70); X.fillStyle = 'rgba(255,255,255,.2)'; for (let k = -1; k < 8; k++) { rr(110 + (k + (u * v / 6) % 1) * 130, y + 79, 70, 24, 12); X.fill(); } X.restore(); } });
    say('fair', 'Same file, same line, one run each.', 110, 1236, 40, '#555B66', { align: 'left', wt: 500, fam: 'Inter' }); say('fair2', 'aria2, a download tool, with 16 connections.', 110, 1288, 40, '#555B66', { align: 'left', wt: 500, fam: 'Inter' });
  }],
  ['magnet', 1, (u) => { // the real Downloads page with sample rows; the link joins the same list
    stage(true); title('Downloads', true, 108); under('line', 'Torrents and magnet links, built in'); const n = u < BEAT + .04 ? 1 : Math.min(10, 2 + Math.floor((u - BEAT) / .13)), f = page(IMG[`li-${n}-v`], PIC, lerpV(DLV, DLN, eio(seg(u, BEAT + .2, BEAT + .55)))); pointer(u, [[0, f.at([300, 200])], [BEAT, f.at(spot('li-go-v')), 1], [2 * BEAT, null]]);
  }],
  ['signed', 2, (u) => { // for real: a file only a signed-in member gets, stopped, continued, finished
    stage(true); title('Downloads', true, 108); if (u < 4 * BEAT) under('line', 'Behind a login?'); else under('line2', 'It still resumes.');
    const n = u < BEAT ? 'site' : u < 2 * BEAT ? (u < 1.5 * BEAT ? 'run-1' : 'run-2') : u < 4 * BEAT ? 'stop' : u < 7 * BEAT ? 'on-' + Math.min(4, 1 + Math.floor((u - 4 * BEAT) / (.75 * BEAT))) : 'done', site = n === 'site', f = page(IMG[`lg-${n}-v`], PIC, site ? { x: 300, y: 300, z: 1.75 } : DLV), g = frame(IMG['lg-stop-v'], PIC, DLV);
    pointer(u, [[.75 * BEAT, () => frame(IMG['lg-site-v'], PIC, { x: 300, y: 300, z: 1.75 }).at([138, 349]), 1], [2 * BEAT, g.at(spot('lg-pause-v')), 1], [4 * BEAT, g.at(spot('lg-resume-v')), 1], [5 * BEAT, null]]);
  }],
  ['frost', 2, (u) => { stage(false); wallAt(u, slow(u)); ripple('name', 'Tab pausing', 262, 108, COL.white, u); if (u > .4) star('Tab pausing', 262, 108, false);
    if (u > BEAT) ripple('line', 'Unused tabs pause, then sleep', 358, 58, '#C9D3E6', u - BEAT); if (u > BAR) say('nap', 'Sleeping tabs reload', CX, 424, 38, '#AEB4C0', { wt: 500, fam: 'Inter' }); }],
  ['question', 1, (u) => { stage(false); wallAt(2 * BAR + u, slow(2 * BAR + u)); X.fillStyle = `rgba(3,3,4,${.74 * eo(seg(u, 0, .12))})`; X.fillRect(0, 0, W, H); ripple('q1', 'Does it', 710, 180, COL.white, u + .08); ripple('q2', 'save RAM?', 905, 180, COL.white, u + .04); if (u > BEAT * 2) ripple('q3', 'We measured.', 1130, 124, '#8FA3C4', u - BEAT * 2 + .02); }],
  ['test', 2, (u) => { // the same laptop twice: the tabs in the first bar, the laptop and the runs in the second; the gauge is how full it was once the tabs had loaded, about 2 of 16 GB free
    stage(false); say('how', 'How we measured', CX, 280, 104, COL.white, { pass: true }); conditions(u < BAR ? 1 : u < BAR + BEAT ? 2 : 3); [0, 1].forEach((n) => bothLaptops(n, u, 1));
  }],
  ['tension', 1, (u) => { // each laptop flattens into its own empty track; the tracks are squeezed on every beat, never filled; black for the half beat the music is silent
    const k = Math.min(3, Math.floor(u / BEAT)), q = u - k * BEAT, inset = 38 * [1, 2, 3].reduce((a, n) => a + back(seg(u, n * BEAT, n * BEAT + .16), 2), 0), p = eio(seg(u, 0, .26)); if (u >= SILENT) { X.fillStyle = COL.black; X.fillRect(0, 0, W, H); return; } stage(false);
    say('name', 'RAM in use', CX, 280, 104, COL.white); conditions(3); alpha(seg(u, .16, .3), () => { names(false); asleepLine(false); });
    [0, 1].forEach((n) => { const y = rowY(n), dy = k ? (n ? 1 : -1) * 14 * Math.exp(-q * 12) * Math.cos(q * 50) : 0, d = k ? 30 * (1 - eo(seg(q, 0, .2))) : 0;
      if (p < 1) { const L = LAP(n), R = lerpR({ ...L, r: L.w * .035 }, { x: BX, y, w: BW, h: BH, r: BH / 2 }, p); X.strokeStyle = '#8B909A'; X.lineWidth = 4; rr(R.x, R.y, R.w, R.h, R.r); X.stroke(); const a = 1 - seg(p, 0, .7); if (a > 0) { X.save(); X.globalAlpha = a; X.translate(R.x, R.y); X.scale(R.w / L.w, R.h / L.h); X.translate(-L.x, -L.y); bothLaptops(n, 9, 0); X.restore(); } return; }
      X.save(); X.translate(0, dy); track(n, inset, null, `rgba(242,244,248,${.35 + .18 * k + hit(u, k * BEAT, .3)})`); if (d > 1) { X.strokeStyle = `rgba(143,163,196,${.8 * (1 - d / 30)})`; X.lineWidth = 5; rr(BX + inset - d, y - d, BW - 2 * inset + 2 * d, BH + 2 * d, BH / 2 + d); X.stroke(); } X.restore(); });
  }],
  ['figures', 2, (u) => { // both are there, whole, on the first frame of the drop; the flash is the ground turning white behind them. Then the picture keeps coming closer, with one bump on the second bar
    X.fillStyle = '#fff'; X.fillRect(0, 0, W, H); alpha(seg(u, 0, .12), () => stage(true)); const near = 1 + .05 * seg(u, 0, 2 * BAR) + (u < BAR ? 0 : .035 * Math.exp(-(u - BAR) * 9)); X.translate(480, 1420); X.scale(near, near); X.translate(-480, -1420); say('name', 'RAM in use', CX, 280, 104, COL.ink); conditions(3, true); names(true); asleepLine(true);
    TEST.gb.forEach(([, val], n) => { const y = rowY(n), g = eo(seg(u, 0, .15)), col = n ? COL.deep : '#D9542F'; track(n, 0, '#D9DEE7'); X.fillStyle = col; rr(BX, y, Math.max(BH, BW * val / TEST.scale * g), BH, BH / 2); X.fill();
      const z = lerp(1.05, 1, eo(seg(u, 0, .14))); X.save(); X.translate(BX - 12, y - 118); X.scale(z, z); say('gb' + n, val.toFixed(1) + ' GB', 0, 0, 268, col, { align: 'left' }); X.restore();
      for (let k = 0; k <= TEST.scale; k++) say(null, k + (k === TEST.scale ? ' GB' : ''), BX + 20 + (BW - 60) * k / TEST.scale, y + 94, 30, '#6A707C', { wt: 500, fam: 'Inter' }); });
  }],
  ['pdf', 2, (u) => { // type over a word, then sign
    stage(true); title('PDF editor', true, 104); const n = clamp(Math.floor((u - BEAT) / .1), 0, 6);
    if (u < BAR) page(IMG[u < BEAT + .8 ? `pdf-type-${n}-v` : 'pdf-edited-v'], PIC, lerpV(PV, { ...PV, z: 2.62 }, seg(u, 0, BAR))); else if (u < 6 * BEAT + .05) page(IMG['pdf-sign-v'], PIC, SIGNV); else page(IMG['pdf-signed-v'], PIC, lerpV({ ...DONEV, z: 1.8 }, DONEV, eo(seg(u, 6 * BEAT, 6 * BEAT + .3))));
    pointer(u, [[0, () => frame(IMG['pdf-type-0-v'], PIC, PV).at(spot('pdf-word-v')), 1], [BEAT, null], [BAR + .1, [620, 1300]], [6 * BEAT, () => frame(IMG['pdf-sign-v'], PIC, SIGNV).at(spot('pdf-ok-v')), 1], [7 * BEAT, null]]);
  }],
  ['phone', 2, (u) => { // scan, and the signed booking crosses to the phone
    stage(true); title('Send to phone', true, 104); under('line', 'No app, no account'); const on = u >= 2 * BEAT, L = { x: 60, y: 490, w: 560, h: 620 }, F = { x: 520, y: 640, w: 400, h: 780 };
    card(L.x, L.y, L.w, L.h, 30, '#fff'); X.fillStyle = '#E6EAF0'; X.beginPath(); X.roundRect(L.x, L.y, L.w, 56, [30, 30, 0, 0]); X.fill(); X.fillStyle = '#AEB4C0'; for (let i = 0; i < 3; i++) { X.beginPath(); X.arc(L.x + 38 + i * 28, L.y + 28, 8, 0, 7); X.fill(); }
    if (!on) { X.imageSmoothingEnabled = false; X.drawImage(IMG.qr, L.x + 40, L.y + 110, 380, 380); X.imageSmoothingEnabled = true; } else if (u < 3 * BEAT) grow(L.x + 230, L.y + 260, back(seg(u, 2 * BEAT, 2 * BEAT + .16), 1.4), () => { tick(L.x + 230, L.y + 220, 70); say(null, 'Connected', L.x + 230, L.y + 350, 62, COL.ink); });
    card(F.x, F.y, F.w, F.h, 60, '#101114', 'rgba(20,24,34,.45)'); X.fillStyle = '#F7F8FA'; rr(F.x + 16, F.y + 16, F.w - 32, F.h - 32, 46); X.fill();
    if (!on) { const m = seg(u, BEAT * .6, 2 * BEAT), z = 280, bx = F.x + 60, by = F.y + 230; X.imageSmoothingEnabled = false; X.drawImage(IMG.qr, bx + 30, by + 30, z - 60, z - 60); X.imageSmoothingEnabled = true; X.strokeStyle = COL.deep; X.lineWidth = 9; for (const [px, py, a, c] of [[bx, by, 1, 1], [bx + z, by, -1, 1], [bx, by + z, 1, -1], [bx + z, by + z, -1, -1]]) { X.beginPath(); X.moveTo(px + a * 46, py); X.lineTo(px, py); X.lineTo(px, py + c * 46); X.stroke(); } X.fillStyle = COL.deep; X.fillRect(bx, by + z * m, z, 6); }
    if (u >= 3 * BEAT) { const g = eio(seg(u, 4 * BEAT - .2, 4 * BEAT + .2)), R = lerpR({ x: L.x + 70, y: L.y + 90, w: 260, h: 520, r: 14 }, { x: F.x + 16, y: F.y + 16, w: F.w - 32, h: F.h - 32, r: 46 }, g); R.y -= Math.sin(Math.PI * g) * 90; const vw = 306, top = 56 * R.w / 368, vh = vw * (R.h - top) / R.w;
      grow(R.x + R.w / 2, R.y + R.h / 2, lerp(.7, 1, back(seg(u, 3 * BEAT, 3 * BEAT + .16), 1.2)), () => { card(R.x, R.y, R.w, R.h, R.r, '#fff', g < 1 ? undefined : 'transparent'); X.save(); rr(R.x, R.y, R.w, R.h, R.r); X.clip(); X.imageSmoothingQuality = 'high'; X.drawImage(IMG['pdf-sent-v'], 138 * 2, 114 * 2, vw * 2, vh * 2, R.x, R.y + top, R.w, R.h - top); X.restore(); }); }
    X.fillStyle = '#101114'; rr(F.x + F.w / 2 - 50, F.y + 32, 100, 24, 12); X.fill();
  }],
  ['watch', 1, (u) => { // a price falls while you do something else
    stage(true); title('Page watcher', true, 108); under('line', 'Tells you when it changes'); const k = eio(seg(u, BEAT - .04, BEAT + .16)), near = 1 + .03 * seg(u, 0, BAR), a = back(seg(u, 2 * BEAT - .03, 2 * BEAT + .15), 1.1); X.translate(CX, 900); X.scale(near, near); X.translate(-CX, -900); card(60, 640, 960, 640, 44, '#fff');
    say(null, 'The Monsoon Atlas', 116, 850, 74, COL.ink, { align: 'left', fam: 'Georgia', wt: 600 }); say(null, 'Paper Lane Books', 116, 935, 44, '#6A707C', { align: 'left', wt: 500, fam: 'Inter' }); X.save(); X.beginPath(); X.rect(100, 990, 860, 250); X.clip(); say(null, '₹2,999', 110, 1120 - k * 260, 230, COL.ink, { align: 'left' }); say(null, '₹2,499', 110, 1120 + (1 - k) * 260, 230, '#23603C', { align: 'left' }); X.restore();
    if (a > 0) { const x = W - 960 * a; card(x, 500, 880, 210, 34, COL.ink, 'rgba(0,0,0,.4)'); X.save(); X.fillStyle = '#C9D3E6'; X.translate(x + 96, 605); X.beginPath(); X.moveTo(0, -48); X.lineTo(36, 0); X.lineTo(0, 48); X.lineTo(-36, 0); X.closePath(); X.fill(); X.restore(); say(null, 'Changed: The Monsoon Atlas', x + 170, 572, 50, '#fff', { align: 'left' }); say(null, 'Now: ₹2,499', x + 170, 642, 44, '#B9BEC9', { align: 'left', wt: 500, fam: 'Inter' }); }
  }],
  ['darkweb', 1, (u) => { // the same page twice, really darkened by the browser; the film's ground turns with it
    const dark = u >= BEAT, k = seg(u, BEAT, BEAT + .1), vw = { x: 300, y: 420, z: 1.6 * (1 + .03 * seg(u, 0, BAR)) }; stage(!dark); title('Dark for light-only sites', !dark, 92); page(IMG['dk-light-v'], PIC, vw); if (dark) alpha(k, () => page(IMG['dk-dark-v'], PIC, vw));
  }],
  ['agent', 2, (u) => { // the person is asked, and answers
    stage(false); title('Built for AI agents', false, 92); ripple('line', 'Your AI asks first', 356, 58, '#C9D3E6', u + .1);
    const near = 1 + .035 * seg(u, 0, 2 * BAR), C = ASKC; X.translate(485, 850); X.scale(near, near); X.translate(-485, -850);
    X.save(); X.shadowColor = 'rgba(190,200,222,.35)'; X.shadowBlur = 90; X.fillStyle = '#fff'; rr(C.x, C.y, C.w, C.h, 40); X.fill(); X.restore();
    const piece = (p) => { X.save(); X.globalCompositeOperation = 'multiply'; X.filter = 'brightness(1.09)'; X.imageSmoothingQuality = 'high'; X.drawImage(IMG.ask, p.x * 2, p.y * 2, p.w * 2, p.h * 2, p.X, p.Y, p.w * p.z, p.h * p.z); X.restore(); }; piece(ASKQ); piece(ASKA);
    const b = SPOT['ask-1h'], z = ASKA.z, x = ASKA.X + (b.x - ASKA.x) * z, y = ASKA.Y + (b.y - ASKA.y) * z, w = b.w * z, h = b.h * z;
    if (u >= 4 * BEAT) grow(x + w / 2, y + h / 2, 1 + .1 * Math.sin(Math.PI * seg(u, 4 * BEAT, 4 * BEAT + .2)), () => { X.fillStyle = COL.ink; rr(x, y, w, h, 18); X.fill(); say(null, '1 hour', x + w / 2, y + h / 2 + 1, 15 * z, '#fff', { fam: 'Inter', wt: 600 }); });
    pointer(u, [[.3, [800, 1330]], [4 * BEAT, [x + w * .6, y + h * .6], 1]]);
  }],
  ['grid', 2, (u) => { // a row a beat, then all twelve hold for a bar
    stage(false); title('And more', false, 108); const gw = 280, gh = 262, gx = 18;
    GRID.forEach(([k, s, px, py, z], i) => { const t = Math.floor(i / 3) * BEAT + (i % 3) * .04 - .02, x = 50 + (i % 3) * (gw + gx), y = 356 + Math.floor(i / 3) * (gh + gx); if (u < t) return; grow(x + gw / 2, y + gh / 2, back(seg(u, t, t + .16), 1.3), () => { X.fillStyle = '#17191D'; rr(x, y, gw, gh, 22); X.fill(); X.save(); rr(x, y, gw, gh, 22); X.clip(); X.imageSmoothingQuality = 'high'; [k].flat().forEach((im, n, l) => { const R = { x: x + n * gw / l.length, y, w: gw / l.length - (n < l.length - 1 ? 4 : 0), h: gh - 62 }, f = frame(IMG[im], R, { x: px, y: py, z }); X.drawImage(IMG[im], f.sx * 2, f.sy * 2, f.vw * 2, f.vh * 2, R.x, R.y, R.w, R.h); }); X.restore(); X.strokeStyle = 'rgba(255,255,255,.22)'; X.lineWidth = 1.5; rr(x, y, gw, gh, 22); X.stroke(); say(null, s, x + gw / 2, y + gh - 30, fit(s, 33, gw - 24, 600), COL.white, { wt: 600 }); }); });
  }],
  ['end', 3, (u) => { stage(false);
    for (let i = 0; i < 18; i++) { const t0 = i * .05, q = ei(seg(u, t0, t0 + .7)); if (u < t0 || q >= 1) continue; const an = i / 18 * 6.283 * 5 + .4, l = 1000 * (1 - q), k = .16 + .9 * (1 - q); X.save(); X.globalAlpha = .85 * Math.min(1, (u - t0) * 8); X.translate(CX - 378 + Math.cos(an) * l * .8, 720 + Math.sin(an) * l); X.scale(k, k); X.fillStyle = '#24272D'; rr(-88, -66, 176, 132, 12); X.fill(); X.fillStyle = '#3A3F48'; X.fillRect(-70, -30, 140, 14); X.fillRect(-70, 0, 100, 14); X.restore(); }   // the tabs fold into the mark, as in the wide film
    grow(CX, 720, lerp(.7, 1, back(seg(u, 0, .22), 1.3)) * (1 + .03 * seg(u, 0, 3 * BAR)), () => logo(IMG.dark, CX, 720, 880));
    if (u > BEAT) ripple('e1', 'A Windows browser built on Brave', 930, fit('A Windows browser built on Brave', 84, 756), COL.white, u - BEAT); if (u > 2 * BEAT) ripple('e2', 'Free and open source', 1014, 48, '#AEB4C0', u - 2 * BEAT); if (u > 2 * BEAT) alpha(seg(u, 2 * BEAT, 2 * BEAT + .15), () => say('e3', URL_, CX - 20, 1150, fit(URL_, 46, 790, 600, 'Inter'), COL.white, { wt: 600, fam: 'Inter' }));
    say('star', '* Illustration, sample page or shortened', 70, 1436, 28, '#8B909A', { wt: 500, fam: 'Inter', align: 'left', pass: true }); say('credit', 'Music: "Ultra Lag" by Alex-Productions, CC BY 3.0, shortened', 70, 1482, 28, '#8B909A', { wt: 500, fam: 'Inter', align: 'left', pass: true }); }],
];

/* ---------- the cut ---------- */
// How a shot comes in, when it is not a hard cut. Both halves meet on the cut itself, so the beat is the moment of change.
const COMES = { mark: 'zoom', video: 'whip', words: 'whip', volume: 'whip', lyrics: 'whip', race: 'whip', pdf: 'whip', phone: 'whip', watch: 'whip', agent: 'zoom' }, HALF = { whip: .1, zoom: .15 };
const onFrame = (bar) => Math.round(bar * BAR * FPS) / FPS, CUT = []; { let b = 0; for (const [k, n, draw] of SHOTS) { CUT.push({ k, bar: b + 1, t0: onFrame(b), d: onFrame(b + n) - onFrame(b), draw }); b += n; } }
const DUR = CUT.reduce((a, c) => a + c.d, 0), S = Object.fromEntries(CUT.map((c) => [c.k, c.t0]));
const shot = (c, u) => { X.save(); c.draw(clamp(u, 0, c.d - 1e-4)); X.restore(); };
function draw(t) {
  const at = CUT.findIndex((q) => t < q.t0 + q.d - 1e-6), n = at < 0 ? CUT.length - 1 : at, c = CUT[n], next = CUT[n + 1], mine = COMES[c.k], its = next && COMES[next.k];
  const go = mine && t - c.t0 < HALF[mine] ? [CUT[n - 1], c, mine] : its && next.t0 - t < HALF[its] ? [c, next, its] : null; if (!go) return shot(c, t - c.t0);
  const [a, b, kind] = go, half = HALF[kind], p = eio(seg(t, b.t0 - half, b.t0 + half)), side = (s, u, dx) => { X.save(); X.translate(dx, 0); X.beginPath(); X.rect(0, 0, W, H); X.clip(); shot(s, u); X.restore(); };
  if (kind === 'whip') { side(a, t - a.t0, -p * W); side(b, t - b.t0, (1 - p) * W); }
  else if (t < b.t0) grow(CX, 960, 1 + 5 * ei(clamp(p * 2)), () => shot(a, t - a.t0));
  else { X.fillStyle = b.k === 'mark' ? COL.fog : COL.black; X.fillRect(0, 0, W, H); grow(CX, 960, lerp(.55, 1, eo(clamp(p * 2 - 1))), () => shot(b, t - b.t0)); }
  texts = [];                                                          // words on the move are not there to be read
}
window.DUR = DUR;
window.render = (t) => { texts = []; X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.shadowColor = 'transparent'; X.setLineDash([]); X.lineCap = 'butt'; X.lineJoin = 'miter'; X.imageSmoothingEnabled = true; draw(clamp(t, 0, DUR - 1e-4)); };
window.TEXTS = () => texts;
const on = (k, type, beats, o) => beats.map((b, n) => ({ t: S[k] + b * BEAT, type, n, ...o }));
window.EV = [...CUT.map((c) => ({ t: c.t0, type: 'shot', k: c.k, d: c.d, bar: c.bar, comes: COMES[c.k] })),
  ...on('hook', 'land', [1, 2, 3]), ...[0, 1, 2, 3, 4, 5].map((n) => ({ t: S.six + n * .07, type: 'light', n })), ...on('roast', 'gulp', [1, 2, 3, 4, 5, 6, 7]), ...on('video', 'click', [1, 3, 5]), ...on('video', 'done', [5.3]), ...on('words', 'step', [.23, .73, 1.23, 1.73]), ...on('volume', 'step', [0, 1, 2, 3]), ...on('lyrics', 'step', [2]), ...on('race', 'done', [2]), ...on('magnet', 'click', [1]), ...on('magnet', 'step', [1.3]), ...on('signed', 'click', [.75, 2, 4]), ...on('signed', 'done', [7]),
  { t: S.frost + .02, type: 'freeze', n: 9 }, ...on('frost', 'freeze', [...Array(9).keys()].map((n) => 1 + n / 4)), ...on('frost', 'sleep', [4, 5, 6, 7]),
  ...on('test', 'step', [0, .5, 1, 1.5, 2, 4, 5]), ...on('tension', 'tighten', [0, 1, 2, 3]), ...on('figures', 'drop', [0]),
  ...on('pdf', 'click', [.05, 6]), ...[1, 2, 3, 4, 5, 6].map((n) => ({ t: S.pdf + BEAT + n * .1, type: 'key', n })), ...on('phone', 'done', [2]), ...on('phone', 'step', [4]), ...on('watch', 'step', [1]), ...on('watch', 'done', [2]), ...on('darkweb', 'step', [1]), ...on('agent', 'click', [4]), ...on('grid', 'land', [0, 1, 2, 3])].sort((a, b) => a.t - b.t);
await Promise.all([...FILES.map(([k, f]) => load(k, f)), document.fonts.load('700 40px InterTight'), document.fonts.load('600 40px InterTight'), document.fonts.load('500 40px Inter'), document.fonts.load('600 40px Inter')]);
window.render(0); window.READY = true;
