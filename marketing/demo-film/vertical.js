// The vertical film: fast, on the beat, planned in bars. Its own film, not a cut of the wide one. 1080x1920 (?fmt=v).
// ROUGH: only bars 17 to 28 exist, the freeze through to the figures. The tempo is set here and nowhere else.
import * as K from './kit.js';
const { W, H, X, COL, rr, font, mix, alpha, stage, N, COLS, TW, TH, pos, USED, used, CLICK, wall, clamp, lerp, seg, ss, eio, eo, ei, back, hash } = K;
const BPM = 174, BEAT = 60 / BPM, BAR = 4 * BEAT, CX = W / 2;
// The measured test (docs/features-diff.md). Brave's tab states were not recorded: nothing here says anything about them.
const TEST = { gb: [['Brave', 4.4], ['Gamblium', 1.8]], scale: 5, big: [['Same 45 tabs.', '6 in use.', '8 minutes.'], ['16 GB laptop,', 'memory', 'nearly full.'], ['Both as', 'installed. Median', 'of 3 runs.']], small: ['Same 45 tabs. 6 in use. 8 minutes.', '16 GB laptop, memory nearly full.', 'Both as installed. Median of 3 runs.'] };
let texts = [];
const say = (id, s, x, y, px, col, o = {}) => { font(px, o.wt || 700, o.fam); X.textAlign = o.align || 'center'; X.textBaseline = 'middle'; X.fillStyle = col; X.fillText(s, x, y); const w = X.measureText(s).width, x0 = o.align === 'left' ? x : x - w / 2; if (id) { const m = X.getTransform(), at = (p, q) => [m.a * p + m.e, m.d * q + m.f], [a, b] = at(x0, y - px / 2), [c, d] = at(x0 + w, y + px / 2); texts.push({ id, text: s, pass: o.pass, x0: a, x1: c, y0: b, y1: d }); } return w; };
// Ripple: words arrive letter by letter, each a little after the last. Never used on figures or on the interface.
function ripple(id, s, y, px, col, u) { font(px, 700); const w = X.measureText(s).width; let x = CX - w / 2; X.textAlign = 'left'; X.textBaseline = 'middle'; [...s].forEach((c, i) => { const q = seg(u, i * .008, i * .008 + .15), cw = X.measureText(c).width; if (q > 0) { X.save(); X.fillStyle = col; X.translate(x + cw / 2, y + (1 - eo(q)) * px * .5); const z = lerp(1.35, 1, eo(q)); X.scale(z, z); X.globalAlpha *= eo(q); X.fillText(c, -cw / 2, 0); X.restore(); } x += cw; }); if (u > 0) texts.push({ id, text: s, x0: CX - w / 2, x1: CX + w / 2, y0: y - px / 2, y1: y + px / 2 }); }
const thump = (u, amt = .03) => 1 + amt * Math.exp(-(u % BEAT) * 14);  // a small push on each beat, of the thing itself, never the whole screen
const frostAt = (i) => (i === CLICK ? .02 : BEAT * 2 + Math.floor(i / COLS) * BEAT / 2 + hash(i) * .12);
const asleep = [...Array(N).keys()].filter((i) => !used.has(i) && i !== CLICK).sort((a, b) => hash(a + 5) - hash(b + 5)).slice(0, 28), sleepAt = {}; asleep.forEach((i, n) => { sleepAt[i] = 2 * BAR + n * .028; });
const wallAt = (u, view = {}) => wall({ x: CX, y: H / 2, z: 1, ...view }, (i) => { const f = used.has(i) ? 0 : ss(seg(u, frostAt(i), frostAt(i) + .12)); return { white: used.has(i), clock: f > .2 ? 6 + frostAt(i) : 6 + u, frost: f, sleep: sleepAt[i] !== undefined ? ss(seg(u, sleepAt[i], sleepAt[i] + .14)) : 0, s: 1 - .1 * Math.sin(Math.PI * seg(u, frostAt(i), frostAt(i) + .18)) * !used.has(i) }; });
const stack = (n, px) => { for (let i = 0; i < n; i++) say('small' + i, TEST.small[i], CX, 270 + i * 62, px, i ? '#AEB4C0' : COL.white, { wt: 600, fam: 'Inter' }); };
const BX = 90, BW = 840, rowY = (n) => 860 + n * 480;
const tracks = (k) => TEST.gb.forEach(([who], n) => { const y = rowY(n); say('who' + n, who, BX, y - 290, 64, COL.white, { align: 'left', wt: 600, pass: true }); X.fillStyle = '#26292E'; rr(BX, y, BW * (k ?? 1), 64, 32); X.fill(); });
const SHOTS = [
  ['frost', 3, (u) => { // the music falls; one tab freezes, then the wall row by row; the oldest go to sleep
    stage(false); wallAt(u, { z: 1 + .03 * seg(u, 0, 3 * BAR) }); ripple('name', 'Tab pausing', 220, 132, COL.white, u);
    if (u > BEAT * 2) ripple('line', 'Unused tabs pause, then sleep', 338, 60, '#C9D3E6', u - BEAT * 2); if (u > 2 * BAR) say('note', 'Sleeping tabs reload', CX, 1560, 36, '#9DA1AA', { wt: 500, fam: 'Inter', pass: true });
  }],
  ['question', 1, (u) => { stage(false); wallAt(9); X.fillStyle = `rgba(3,3,4,${.78 * eo(seg(u, 0, .2))})`; X.fillRect(0, 0, W, H); ripple('q1', 'Does it', 720, 190, COL.white, u); ripple('q2', 'save RAM?', 920, 190, COL.white, u - .05); if (u > BEAT * 2) ripple('q3', 'We measured.', 1160, 120, '#8FA3C4', u - BEAT * 2); }],
  ['test', 4, (u) => { // each condition lands big for a bar, then joins the stack
    stage(false); const n = Math.min(3, Math.floor(u / BAR)), q = u - n * BAR; stack(n, 44);
    if (n < 3) { const o = ei(seg(q, BAR - .16, BAR)); X.save(); X.translate(CX, lerp(960, 270 + n * 62, o)); const z = lerp(1, .3, o) * lerp(1.12, 1, eo(seg(q, 0, .12))); X.scale(z, z); X.translate(-CX, 0); TEST.big[n].forEach((s, i) => say(`big${n}${i}`, s, CX, (i - 1) * 170, 124, COL.white, { pass: i > 0 })); X.restore(); }
    else { stack(3, 44); tracks(eo(seg(q, 0, BEAT))); }
  }],
  ['figures', 4, (u) => { // both land together on the drop, with the film's one flash
    stage(false); stack(3, 44); tracks(); say('name', 'RAM in use', CX, 170, 92, COL.white);
    TEST.gb.forEach(([, val], n) => { const y = rowY(n), g = back(seg(u, 0, .14), 1.1), col = n ? '#8FA3C4' : mix(COL.ember, COL.red, .35), x = BW * val / TEST.scale; X.fillStyle = col; rr(BX, y, Math.max(64, x * g), 64, 32); X.fill();
      const z = lerp(1.25, 1, eo(seg(u, 0, .16))) * (u < 2 * BAR ? thump(u, .025) : 1); X.save(); X.translate(BX + BW, y - 130); X.scale(z, z); say('gb' + n, val.toFixed(1) + ' GB', -font0(val.toFixed(1) + ' GB', 250), 0, 250, n ? COL.white : col, { align: 'left' }); X.restore();
      if (u > BAR) for (let k = 0; k <= TEST.scale; k++) alpha(seg(u, BAR + k * BEAT / 4, BAR + k * BEAT / 4 + .1), () => say(null, k + (k === TEST.scale ? ' GB' : ''), BX + 14 + (BW - 28) * k / TEST.scale, y + 98, 30, '#9DA1AA', { wt: 500, fam: 'Inter' }));
      if (u > 2 * BAR) { const s = ((u - 2 * BAR) / (2 * BAR)) * (x + 200) - 200; X.save(); rr(BX, y, x, 64, 32); X.clip(); const l = X.createLinearGradient(BX + s, 0, BX + s + 200, 0); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(.5, 'rgba(255,255,255,.35)'); l.addColorStop(1, 'rgba(255,255,255,0)'); X.fillStyle = l; X.fillRect(BX, y, x, 64); X.restore(); } });
    const fl = 1 - seg(u, 0, .13); if (fl > 0) { X.fillStyle = `rgba(255,255,255,${.85 * fl})`; X.fillRect(0, 0, W, H); }
  }],
];
function font0(s, px) { font(px, 700); return X.measureText(s).width; }
const CUT = []; { let b = 0; for (const [k, n, draw] of SHOTS) { CUT.push({ k, t0: b * BAR, d: n * BAR, draw }); b += n; } }
const DUR = CUT.reduce((a, c) => a + c.d, 0);
window.DUR = DUR;
window.render = (t) => { t = clamp(t, 0, DUR - 1e-4); texts = []; X.setTransform(1, 0, 0, 1, 0, 0); X.globalAlpha = 1; X.shadowColor = 'transparent'; X.setLineDash([]); const c = CUT.find((q) => t < q.t0 + q.d) || CUT[CUT.length - 1]; c.draw(t - c.t0); };
window.TEXTS = () => texts;
window.EV = CUT.map((c) => ({ t: c.t0, type: 'shot', k: c.k, d: c.d }));
await Promise.all([document.fonts.load('700 40px InterTight'), document.fonts.load('600 40px InterTight'), document.fonts.load('500 40px Inter'), document.fonts.load('600 40px Inter')]);
window.render(0); window.READY = true;
