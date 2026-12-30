// Per-tab volume, 0 to 300% (owner, Dec 18 2026). Chrome has no per-tab volume; this is done in
// the page itself, only in tabs where the person set a level:
// - at or below 100% each media element's own volume is scaled (the page's own slider keeps
//   working: we remember what the page asked for and apply our share on top);
// - above 100% the element goes through Web Audio (gain, then a limiter so a boosted clip does
//   not clip). Media from another site without CORS plays silent through Web Audio, so such an
//   element is never routed: it stays at 100% and the page reports it as "not boostable".
// Nothing runs in a tab that was never given a level, so idle CPU is untouched.

export const VOLUME_MAX = 3;

/** A level from the slider: 0..3 in steps of 0.05, with a small detent at 100%. */
export function volumeLevel(v) {
  let n = Number(v);
  if (!Number.isFinite(n)) n = 1;
  n = Math.min(VOLUME_MAX, Math.max(0, n));
  if (Math.abs(n - 1) < 0.04) n = 1;
  return Math.round(n * 20) / 20;
}

/** What the popup shows for a level: "140%", and whether it is a boost. */
export function volumeLabel(level) {
  return { text: `${Math.round(level * 100)}%`, boosted: level > 1 };
}

/**
 * The level map after a tab closes: drop only that tab's own level, keep every
 * other tab's. Returns the same object (unchanged) when the tab had no level.
 * Levels are keyed by tab id, so one tab closing must never reset another's.
 */
export function volumeAfterClose(levels, tabId) {
  const all = levels || {};
  if (!(tabId in all)) return all;
  const { [tabId]: _gone, ...rest } = all;
  return rest;
}

/**
 * Runs in the page's own world (chrome.scripting, MAIN, every frame). Applies `level` to every
 * <video>/<audio> now and later, and answers what it could do.
 */
export function volumeInPage(level) {
  const g = (window.__gambliumVolume ||= { level: 1, ctx: null, routed: new WeakMap(), own: new WeakMap(), seen: new Set(), hooked: false });
  g.level = level;

  const sameSite = (el) => {
    const src = el.currentSrc || el.src || '';
    if (!src || src.startsWith('blob:') || src.startsWith('data:')) return true;
    try { return new URL(src, location.href).origin === location.origin || !!el.crossOrigin; } catch { return false; }
  };

  const apply = (el) => {
    g.seen.add(el);
    const routed = g.routed.get(el);
    if (routed) {
      routed.gain.gain.value = g.level;
      return 'boost';
    }
    if (g.level > 1 && sameSite(el)) {
      try {
        g.ctx ||= new AudioContext();
        const src = g.ctx.createMediaElementSource(el);
        const gain = g.ctx.createGain();
        const limit = g.ctx.createDynamicsCompressor();
        limit.threshold.value = -1; limit.knee.value = 0; limit.ratio.value = 20;
        limit.attack.value = 0.003; limit.release.value = 0.1;
        src.connect(gain).connect(limit).connect(g.ctx.destination);
        gain.gain.value = g.level;
        // Our own volume share no longer applies once Web Audio carries the level.
        if (g.own.has(el)) setVol(el, g.own.get(el));
        g.routed.set(el, { gain });
        if (g.ctx.state === 'suspended') g.ctx.resume().catch(() => {});
        return 'boost';
      } catch { /* already routed by the page itself: fall through to volume */ }
    }
    // At or below 100% (or a boost that cannot attach): our share of the page's own volume.
    if (!g.own.has(el)) g.own.set(el, el.volume);
    setVol(el, g.own.get(el) * Math.min(1, g.level));
    return g.level > 1 ? 'capped' : 'volume';
  };

  // The page's own volume changes are kept as "what the page wants"; ours is applied on top.
  // The browser's own accessor, kept from the first run (later runs would find ours).
  g.desc ||= Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const desc = g.desc;
  function setVol(el, v) { desc.set.call(el, Math.min(1, Math.max(0, v))); }
  if (!g.hooked) {
    g.hooked = true;
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
      configurable: true,
      enumerable: desc.enumerable,
      get() {
        const w = window.__gambliumVolume;
        return w && w.own.has(this) && !w.routed.has(this) ? w.own.get(this) : desc.get.call(this);
      },
      set(v) {
        const w = window.__gambliumVolume;
        if (!w || w.routed.has(this)) return desc.set.call(this, v);
        w.own.set(this, Math.min(1, Math.max(0, Number(v))));
        desc.set.call(this, w.own.get(this) * Math.min(1, w.level));
      },
    });
    // Media that starts later (and media not in the document, e.g. new Audio()) is caught on play.
    document.addEventListener('play', (e) => { if (e.target instanceof HTMLMediaElement) apply(e.target); }, true);
  }

  const results = [];
  for (const el of document.querySelectorAll('video, audio')) results.push(apply(el));
  for (const el of g.seen) if (!el.isConnected) results.push(apply(el));
  const audible = results.length > 0;
  return { audible, capped: results.includes('capped'), boosted: results.includes('boost') };
}
