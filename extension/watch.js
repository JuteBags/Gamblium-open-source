// Page watcher (owner, Dec 18 2026: "tell me when this page, or this part of it, changes"). The
// pure part: what counts as a change, when a watch is due, and how a change is said. The worker
// fetches (background.js, watch*), an offscreen document reads the page (watch/read.html), and
// The Repeat page (ui/macros.html) lists them. No browser APIs here.

/** How often a watch may be checked, in minutes, and how the choice reads. */
export const WATCH_EVERY = [
  { min: 1, label: 'Every minute' },
  { min: 5, label: 'Every 5 minutes' },
  { min: 15, label: 'Every 15 minutes' },
  { min: 60, label: 'Every hour' },
  { min: 360, label: 'Every 6 hours' },
  { min: 1440, label: 'Once a day' },
];
export const WATCH_DEFAULT_MIN = 60;
export const WATCH_MAX = 50;
/** Any number of minutes from 1 to a week; the default for what is no number. */
export const watchMinutes = (n) => (Number(n) >= 1 ? Math.min(Math.round(Number(n)), 7 * 1440) : WATCH_DEFAULT_MIN);
/** How often the list must be looked at: as often as its most eager watch, 5 minutes at most; 0, never. */
export const watchPeriod = (watches) => {
  const live = (watches || []).filter((w) => !w.paused).map((w) => watchMinutes(w.every));
  return live.length ? Math.min(5, ...live) : 0;
};
/** Kept of the text for the "what changed" view: enough to read, never a whole site. */
export const WATCH_KEEP_CHARS = 4000;

/** Text as compared: runs of spaces made one, so whitespace-only edits are no change. */
export function normalizeText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/** A short, stable fingerprint of the text (FNV-1a, 32 bit, hex). */
export function textHash(text) {
  let h = 0x811c9dc5;
  const s = normalizeText(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Watches due now, oldest check first; at most `max` at a time. */
export function dueWatches(watches, now, max = 3) {
  return (watches || [])
    .filter((w) => !w.paused && now - (w.checkedAt || 0) >= (w.every || WATCH_DEFAULT_MIN) * 60000 - 5000)
    .sort((a, b) => (a.checkedAt || 0) - (b.checkedAt || 0))
    .slice(0, max);
}

/**
 * What changed between two texts, in words: the first place they differ, with a little of what
 * was there and what is there now. -> { before, after } (each at most `n` characters) or null.
 */
export function changeSnippet(oldText, newText, n = 160) {
  const a = normalizeText(oldText);
  const b = normalizeText(newText);
  if (a === b) return null;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  // Whole words at both ends, where one ends within a dozen characters.
  let start = Math.max(0, i - 30);
  const gap = start ? a.slice(start, Math.min(i, start + 12)).indexOf(' ') : -1;
  if (gap >= 0) start += gap + 1;
  const cut = (s, end) => {
    let stop = Math.min(end + 30, start + n);
    if (stop < s.length) { const sp = s.lastIndexOf(' ', stop); if (sp >= Math.max(end, stop - 12)) stop = sp; }
    return (start > 0 ? '…' : '') + s.slice(start, stop) + (stop < s.length ? '…' : '');
  };
  return { before: cut(a, a.length - j), after: cut(b, b.length - j) };
}

/** A new watch from what was asked: a web address, a part of the page (selector) and a name. */
export function makeWatch({ url, selector = '', label = '', every = WATCH_DEFAULT_MIN }, now, id) {
  if (!/^https?:\/\//i.test(String(url || ''))) return { error: 'Only web pages can be watched.' };
  const min = watchMinutes(every);
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return { error: 'Not a web address.' }; }
  return {
    watch: {
      id, url: String(url), selector: String(selector || '').slice(0, 400), label: String(label || host).slice(0, 120),
      every: min, v: 2, createdAt: now, checkedAt: 0, hash: null, text: '', changedAt: 0, change: null, unseen: false, error: null,
    },
  };
}

/** A watch after a check. `read`: { text } or { error }. Returns { watch, changed }. */
export function afterCheck(w, read, now) {
  if (read.error) return { watch: { ...w, checkedAt: now, error: read.error }, changed: false };
  const text = normalizeText(read.text).slice(0, WATCH_KEEP_CHARS);
  const hash = textHash(read.text);
  // A watch from before 1.5: the page's text was put together with fewer spaces then.
  if (!w.v && w.hash != null && read.old !== undefined) {
    const next = { ...w, v: 2, checkedAt: now, hash, text, error: null };
    if (textHash(read.old) === w.hash) return { watch: next, changed: false };
    return { watch: { ...next, changedAt: now, change: changeSnippet(w.text, normalizeText(read.old).slice(0, WATCH_KEEP_CHARS)), unseen: true }, changed: true };
  }
  if (w.hash === null || w.hash === undefined) return { watch: { ...w, checkedAt: now, hash, text, error: null }, changed: false };
  if (hash === w.hash) return { watch: { ...w, checkedAt: now, error: null }, changed: false };
  return { watch: { ...w, checkedAt: now, hash, text, error: null, changedAt: now, change: changeSnippet(w.text, text), unseen: true }, changed: true };
}
