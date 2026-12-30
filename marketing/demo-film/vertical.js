// The vertical film: fast, on the beat, planned in bars. Its own film, not a cut of the wide one. 1080x1920 (?fmt=v).
// ROUGH: only bars 13 to 22 of 35 exist, the freeze through to the figures. Tempo and first bar are set here and nowhere else.
// Every time is worked out from its bar number, so nothing drifts from the music.
import * as K from './kit.js';
const { W, H, X, COL, rr, font, mix, alpha, stage, N, COLS, USED, used, CLICK, wall, clamp, lerp, seg, ss, eio, eo, ei, back, hash } = K;
const BPM = 140, BEAT = 60 / BPM, BAR = 4 * BEAT, FIRST = 13, CX = W / 2;
// The measured test (docs/features-diff.md). Brave's tab states were not recorded: nothing here says anything about them.
const TEST = { gb: [['Brave', 4.4], ['Gamblium', 1.8]], scale: 5, big: [['Same 45 tabs.', '6 in use.', '8 minutes.'], ['16 GB laptop,', 'memory nearly full.'], ['Both as installed.', 'Median of 3 runs.']], small: ['Same 45 tabs. 6 in use. 8 minutes.', '16 GB laptop, memory nearly full.', 'Both as installed. Median of 3 runs.'], asleep: ['28 of Gamblium\'s tabs were asleep.', 'They reload when opened.'] };
let texts = [];
const say = (id, s, x, y, px, col, o = {}) => { font(px, o.wt || 700, o.fam); X.textAlign = o.align || 'center'; X.textBaseline = 'middle'; X.fillStyle = col; X.fillText(s, x, y); const w = X.measureText(s).width, x0 = o.align === 'left' ? x : o.align === 'right' ? x - w : x - w / 2; if (id) { const m = X.getTransform(), at = (p, q) => [m.a * p + m.e, m.d * q + m.f], [a, b] = at(x0, y - px / 2), [c, d] = at(x0 + w, y + px / 2); texts.push({ id, text: s, pass: o.pass, x0: a, x1: c, y0: b, y1: d }); } return w; };
// Ripple: words arrive letter by letter, each a little after the last. Never used on figures or on the interface.
function ripple(id, s, y, px, col, u) { font(px, 700); const w = X.measureText(s).width; let x = CX - w / 2; X.textAlign = 'left'; X.textBaseline = 'middle'; [...s].forEach((c, i) => { const q = seg(u, i * .008, i * .008 + .15), cw = X.measureText(c).width; if (q > 0) { X.save(); X.fillStyle = col; X.translate(x + cw / 2, y + (1 - eo(q)) * px * .5); const z = lerp(1.35, 1, eo(q)); X.scale(z, z); X.globalAlpha *= eo(q); X.fillText(c, -cw / 2, 0); X.restore(); } x += cw; }); if (u > 0) texts.push({ id, text: s, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 }); }
const hit = (u, t, amt) => (u < t ? 0 : amt * Math.exp(-(u - t) * 14));

/* ---------- the freeze ---------- */
const frostAt = (i) => (i === CLICK ? .02 : BEAT * 2 + Math.floor(i / COLS) * BEAT / 2 + hash(i) * .1);           // the recipe tab, then a row every half beat
const napping = [...Array(N).keys()].filter((i) => !used.has(i) && i !== CLICK).sort((a, b) => hash(a + 5) - hash(b + 5)).slice(0, 28), sleepAt = {};
napping.forEach((i, n) => { sleepAt[i] = n < 20 ? 2 * BAR + Math.floor(n / 5) * BEAT + (n % 5) * .03 : 3 * BAR + Math.floor((n - 20) / 2) * BEAT + (n % 2) * .05; });   // five a beat, the last ones behind the question
const wallAt = (u, z = 1) => wall({ x: CX, y: H / 2, z }, (i) => { const f = used.has(i) ? 0 : ss(seg(u, frostAt(i), frostAt(i) + .12)), big = i === CLICK ? .5 * (1 - eio(seg(u, BEAT, 2 * BEAT))) : 0; return { white: used.has(i), clock: f > .2 ? 6 + frostAt(i) : 6 + u, frost: f, sleep: sleepAt[i] !== undefined ? ss(seg(u, sleepAt[i], sleepAt[i] + .14)) : 0, s: 1 + big - .1 * Math.sin(Math.PI * seg(u, frostAt(i), frostAt(i) + .18)) * !used.has(i) }; });

/* ---------- the test ---------- */
const STACK = (i) => 384 + i * 58, stack = (n, light) => { for (let i = 0; i < n; i++) say('small' + i, TEST.small[i], CX, STACK(i), 42, light ? '#3A3F4A' : i ? '#AEB4C0' : COL.white, { wt: 600, fam: 'Inter' }); };
const fit = (s, px, w) => { font(px, 700); return Math.min(px, px * w / X.measureText(s).width); };
function bigWords(n, q) { // each line lands on its own beat, holds, then the three shrink into the small stack
  const L = TEST.big[n], gap = L.length === 3 ? 128 : 138, o = ei(seg(q, BAR - .14, BAR));
  X.save(); X.translate(CX, lerp(660, STACK(n), o)); X.scale(lerp(1, .3, o), lerp(1, .3, o)); X.translate(-CX, 0); L.forEach((s, i) => { const t = i * BEAT; if (q < t) return; const z = lerp(1.18, 1, eo(seg(q, t, t + .12))), y = (i - (L.length - 1) / 2) * gap; X.save(); X.translate(CX, y); X.scale(z, z); X.translate(-CX, -y); say(`big${n}${i}`, s, CX, y, fit(s, 122, 940), COL.white, { pass: true }); X.restore(); }); X.restore();
}
const B = 84, G = 16, BC = 9, GRIDW = BC * B + (BC - 1) * G;                    // 45 blocks, 9 x 5
const LIT = [4, 11, 18, 25, 33, 41];
function blocks(x, y, k, shown, lit) { for (let i = 0; i < N; i++) { const a = shown(i); if (a <= 0) continue; const s = lerp(1.5, 1, eo(a)), bx = x + (i % BC) * (B + G) * k + B * k / 2, by = y + Math.floor(i / BC) * (B + G) * k + B * k / 2, n = LIT.indexOf(i), on = n >= 0 && lit > 0; X.save(); X.globalAlpha *= Math.min(1, a * 3); X.translate(bx, by); X.scale(k * s * (on ? 1 + .14 * Math.sin(Math.PI * seg(lit, 0, .25)) : 1), k * s); X.fillStyle = on ? COL.white : '#4A4E58'; rr(-B / 2, -B / 2, B, B, 16); X.fill(); X.restore(); } }
function laptop(cx, y, w, ram, lineA = 1) { // a plain laptop: the blocks in its screen, and a gauge with no figure on it
  const h = w * .66, x = cx - w / 2, k = (w - w * .14) / GRIDW; X.save(); X.fillStyle = '#101114'; rr(x, y, w, h, w * .035); X.fill(); X.strokeStyle = '#8B909A'; X.lineWidth = Math.max(4, w * .008); X.stroke(); X.fillStyle = '#8B909A'; rr(x - w * .07, y + h + w * .012, w * 1.14, w * .035, w * .0175); X.fill(); X.restore();
  blocks(x + w * .07, y + w * .06, k, () => 1, 9); const gx = x + w * .2, gy = y + h - w * .115, gw = w * .73, gh = w * .055;
  alpha(lineA, () => { say(null, 'RAM', x + w * .07, gy + gh / 2, w * .052, COL.white, { align: 'left', wt: 700 }); X.fillStyle = '#26292E'; rr(gx, gy, gw, gh, gh / 2); X.fill(); X.fillStyle = mix(COL.ember, COL.red, ram); rr(gx, gy, Math.max(gh, gw * ram), gh, gh / 2); X.fill(); });
}
const beats = (q, v, d = .14) => { let r = v[0]; for (let i = 1; i < v.length; i++) r = lerp(r, v[i], eo(seg(q, (i - 1) * BEAT, (i - 1) * BEAT + d))); return r; };   // steps from v[n] to v[n+1] on beat n

/* ---------- the figures ---------- */
const BX = 90, BW = 900, TH = 66, rowY = (n) => 930 + n * 410;
const names = (light) => TEST.gb.forEach(([who], n) => say('who' + n, who, BX, rowY(n) - 96, 62, light ? COL.ink : COL.white, { align: 'left', wt: 600, pass: true }));
const track = (n, inset, fill, line) => { const y = rowY(n); X.fillStyle = fill; rr(BX + inset, y + inset * .25, BW - 2 * inset, TH - inset * .5, TH / 2); X.fill(); if (line) { X.strokeStyle = line; X.lineWidth = 4; X.stroke(); } };
const BREATH = [33.11 - 19 * BAR, 33.26 - 19 * BAR], EXTRA = [34.97, 35.44, 35.87, 36.26].map((t) => t - 20 * BAR);   // hits in the track that fall between the beats

const SHOTS = [
  ['frost', 3, (u) => { stage(false); wallAt(u, 1 + .03 * seg(u, 0, 4 * BAR)); ripple('name', 'Tab pausing', 300, 136, COL.white, u);
    if (u > BEAT * 2) ripple('line', 'Unused tabs pause, then sleep', 414, 64, '#C9D3E6', u - BEAT * 2); if (u > BAR) say('note', 'Sleeping tabs reload', CX, 482, 38, '#AEB4C0', { wt: 500, fam: 'Inter' }); }],
  ['question', 1, (u) => { stage(false); wallAt(3 * BAR + u, 1 + .03 * seg(3 * BAR + u, 0, 4 * BAR)); X.fillStyle = `rgba(3,3,4,${.74 * eo(seg(u, 0, .12))})`; X.fillRect(0, 0, W, H); ripple('q1', 'Does it', 710, 180, COL.white, u + .08); ripple('q2', 'save RAM?', 905, 180, COL.white, u + .04); if (u > BEAT * 2) ripple('q3', 'We measured.', 1130, 124, '#8FA3C4', u - BEAT * 2 + .02); }],
  ['test', 3, (u) => { // one picture that keeps changing, one line of the conditions a bar
    stage(false); const n = Math.min(2, Math.floor(u / BAR)), q = u - n * BAR; stack(n);
    if (n === 0) blocks((W - GRIDW) / 2, 900, 1, (i) => seg(q, Math.min(2, Math.floor(i / 15)) * BEAT + (i % 15) * .008, Math.min(2, Math.floor(i / 15)) * BEAT + (i % 15) * .008 + .12), q - 3 * BEAT);
    if (n === 1) { const s = eio(seg(q, 0, .3)), w = lerp(1180, 820, s); alpha(s, () => laptop(CX, 900, w, beats(q, [.1, .3, .55, .78, .93]))); if (s < 1) alpha(1 - s, () => blocks((W - GRIDW * lerp(1, .8, s)) / 2, lerp(900, 950, s), lerp(1, .8, s), () => 1, 9)); }
    if (n === 2) { const s = eio(seg(q, 0, .28)), w = lerp(820, 430, s); if (s < 1) alpha(1 - s, () => laptop(CX, 900, w, .93)); alpha(Math.min(1, s * 2), () => [-1, 1].forEach((d) => laptop(CX + d * 245 * s, lerp(900, 960, s), w, .93)));
      for (let i = 0; i < 3; i++) { const t = (i + 1) * BEAT; if (q < t) continue; const mid = i === 1, last = q >= 3 * BEAT, z = lerp(1.6, 1, eo(seg(q, t, t + .12))) * (mid && last ? 1.12 : 1); X.fillStyle = mid && last ? COL.white : last ? '#4A4E58' : '#8B909A'; X.beginPath(); X.arc(CX + (i - 1) * 96, 1410, 26 * z, 0, 7); X.fill(); } }
    bigWords(n, q);
  }],
  ['tension', 1, (u) => { // two empty tracks, tighter on every beat; the picture takes its breath with the music
    const out = u >= BREATH[0] && u < BREATH[1]; stage(false, out ? 0 : 1); const k = Math.min(3, Math.floor(u / BEAT)), inset = beats(u, [0, 0, 14, 28, 42]);
    if (out) { X.fillStyle = COL.black; X.fillRect(0, 0, W, H); [0, 1].forEach((n) => { X.strokeStyle = 'rgba(143,163,196,.28)'; X.lineWidth = 2; rr(BX + inset, rowY(n), BW - 2 * inset, TH, TH / 2); X.stroke(); }); return; }
    stack(3); names(false); const g = eo(seg(u, 0, .16)); X.save(); X.translate(CX, 0); X.scale(lerp(.5, 1, g), 1); X.translate(-CX, 0); [0, 1].forEach((n) => track(n, inset, '#26292E', `rgba(242,244,248,${.12 + .2 * k + hit(u, k * BEAT, .3)})`)); X.restore();
  }],
  ['figures', 2, (u) => { // both land together on the drop; the one flash turns the picture white, and it stays white
    stage(true); say('name', 'RAM in use', CX, 290, 104, COL.ink); stack(3, true); names(true);
    TEST.gb.forEach(([, val], n) => { const y = rowY(n), g = back(seg(u, 0, .12), 1.1), col = n ? COL.deep : '#D9542F'; track(n, 0, '#D9DEE7');
      X.fillStyle = col; rr(BX, y, Math.max(TH, BW * val / TEST.scale * g), TH, TH / 2); X.fill();
      const e = EXTRA.filter((t) => u >= t).pop(); if (e !== undefined) { const p = seg(u, e, e + .32), d = 6 + 26 * eo(p); if (p < 1) { X.strokeStyle = col; X.globalAlpha = .55 * (1 - p); X.lineWidth = 6; rr(BX - d, y - d, BW + 2 * d, TH + 2 * d, TH / 2 + d); X.stroke(); X.globalAlpha = 1; } }   // the extra hits move the edges, never the figures
      const z = lerp(1.2, 1, eo(seg(u, 0, .14))); X.save(); X.translate(BX + BW, y - 112); X.scale(z, z); say('gb' + n, val.toFixed(1) + ' GB', 0, 0, 204, col, { align: 'right' }); X.restore();
      for (let k = 0; k <= TEST.scale; k++) say(null, k + (k === TEST.scale ? ' GB' : ''), BX + 20 + (BW - 60) * k / TEST.scale, y + 100, 30, '#6A707C', { wt: 500, fam: 'Inter' }); });
    TEST.asleep.forEach((s, i) => say('asleep' + i, s, CX, 1492 + i * 58, 42, '#3A3F4A', { wt: 600, fam: 'Inter' }));
    const fl = 1 - seg(u, 0, .12); if (fl > 0) { X.fillStyle = `rgba(255,255,255,${fl})`; X.fillRect(0, 0, W, H); }
  }],
];
const CUT = []; { const at = (q) => Math.round((FIRST - 1 + q) * BAR * 30) / 30 - Math.round((FIRST - 1) * BAR * 30) / 30; let b = 0; for (const [k, n, draw] of SHOTS) { CUT.push({ k, t0: at(b), d: at(b + n) - at(b), draw }); b += n; }   /* each cut on the frame nearest its beat */ }
const DUR = CUT.reduce((a, c) => a + c.d, 0), START = Object.fromEntries(CUT.map((c) => [c.k, c.t0]));
window.DUR = DUR;
window.render = (t) => { t = clamp(t, 0, DUR - 1e-4); texts = []; X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.shadowColor = 'transparent'; X.setLineDash([]); const c = CUT.find((q) => t < q.t0 + q.d - 1e-6) || CUT[CUT.length - 1]; c.draw(Math.max(0, t - c.t0)); };
window.TEXTS = () => texts;
const T = START.test, Z = START.tension, ROWS = [...Array(Math.ceil(N / COLS)).keys()];
window.EV = [...CUT.map((c) => ({ t: c.t0, type: 'shot', k: c.k, d: c.d, bar: FIRST + Math.round(c.t0 / BAR) })), { t: .02, type: 'freeze', n: 9 }, ...ROWS.map((n) => ({ t: BEAT * 2 + n * BEAT / 2, type: 'freeze', n })), ...[0, 1, 2, 3].map((n) => ({ t: 2 * BAR + n * BEAT, type: 'sleep', n })),
  ...[0, 1, 2].map((n) => ({ t: T + n * BEAT, type: 'land', n })), { t: T + 3 * BEAT, type: 'light' }, ...[0, 1, 2, 3].map((n) => ({ t: T + BAR + n * BEAT, type: 'step', n })), ...[1, 2, 3].map((n) => ({ t: T + 2 * BAR + n * BEAT, type: 'mark', n })),
  ...[0, 1, 2, 3].map((n) => ({ t: Z + n * BEAT, type: 'tighten', n })), { t: START.figures, type: 'drop' }].sort((a, b) => a.t - b.t);
await Promise.all([document.fonts.load('700 40px InterTight'), document.fonts.load('600 40px InterTight'), document.fonts.load('500 40px Inter'), document.fonts.load('600 40px Inter')]);
window.render(0); window.READY = true;
