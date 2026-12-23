// Record and replay (owner, Dec 18 2026: "set up macros, that is record and replay"). A recording
// is a list of steps in the agent command language (docs/agent-cli.md), so a macro replays in the
// browser through the same command path agents use, and the same list runs from the command line:
// gamblium-cli <session> run file=<macro>.json.
//
// Steps recorded: navigate (the start page), click (selector or visible text), fill (a field's
// final value), press (Enter / Escape / Tab in a field), login (a password field: never its value;
// replay signs in with the owner's saved login through its own permission).

export const MACRO_MAX_STEPS = 150;

/** Tidies a raw recording: one fill per field in a row (typing gives many), no click on a field
 *  right before filling it, no repeated identical clicks, a single login per page. */
export function cleanSteps(raw) {
  const out = [];
  for (const s of raw || []) {
    if (!s || typeof s.op !== 'string') continue;
    const last = out[out.length - 1];
    const sameTarget = (a, b) => a && b && (a.selector || '') === (b.selector || '') && (a.text || '') === (b.text || '');
    if (s.op === 'fill' && last && last.op === 'fill' && sameTarget(last, s)) { out[out.length - 1] = s; continue; }
    // Enter in a field also reports the field as changed: that value is already a step.
    const before = out[out.length - 2];
    if (s.op === 'fill' && last && last.op === 'press' && before && before.op === 'fill' && sameTarget(before, s) && before.value === s.value) continue;
    if (s.op === 'fill' && last && last.op === 'click' && sameTarget(last, s)) { out[out.length - 1] = s; continue; }
    if (s.op === 'click' && last && last.op === 'click' && sameTarget(last, s) && (s.at || 0) - (last.at || 0) < 400) continue;
    if (s.op === 'login' && out.some((x) => x.op === 'login' && x.page === s.page)) continue;
    if (s.op === 'navigate' && last && last.op === 'navigate') { out[out.length - 1] = s; continue; }
    out.push(s);
  }
  return out.slice(0, MACRO_MAX_STEPS).map(({ at, page, ...step }) => step);
}

/** The steps a replay runs: each action waits for its element first (pages load at their own
 *  pace), and a click that leaves the page is given time to load the next one. */
export function replaySteps(steps) {
  const out = [];
  for (const s of steps) {
    if (s.op === 'navigate') { out.push({ op: 'navigate', url: s.url, wait: true }); continue; }
    if (s.selector) out.push({ op: 'wait', selector: s.selector, ms: 15000 });
    else if (s.op === 'click' && s.text) out.push({ op: 'wait', text: s.text, ms: 15000 });
    out.push(s);
  }
  return out;
}

/** A name for a new macro from its first page: "example.com, 3 steps". */
export function macroName(steps) {
  const first = steps.find((s) => s.op === 'navigate');
  let host = '';
  try { host = new URL(first?.url || '').hostname.replace(/^www\./, ''); } catch {}
  return `${host || 'Macro'}, ${steps.length} step${steps.length === 1 ? '' : 's'}`;
}

/** What a step does, said for a person (the replay list and the recording bar). */
export function stepLabel(s) {
  switch (s.op) {
    case 'navigate': try { return `Open ${new URL(s.url).hostname.replace(/^www\./, '')}`; } catch { return 'Open the page'; }
    case 'click': return `Click ${s.text ? `"${s.text}"` : s.label ? `"${s.label}"` : 'an element'}`;
    case 'fill': return `Fill ${s.label ? `"${s.label}"` : 'a field'}${s.value !== undefined ? ` with "${String(s.value).slice(0, 40)}"` : ''}`;
    case 'press': return `Press ${s.key}`;
    case 'login': return 'Sign in with your saved login';
    case 'wait': return `Wait for ${s.text ? `"${s.text}"` : 'the page'}`;
    default: return s.op;
  }
}

/** A schedule checked and turned into its alarm: { schedule, alarm }, or null when it makes no
 *  sense (25:99). every: minutes, 15 or more; at: "HH:MM", daily. */
export function schedulePlan(input, now = new Date()) {
  const every = Number(input?.every);
  if (every >= 15) {
    const n = Math.min(Math.round(every), 7 * 1440);
    return { schedule: { every: n }, alarm: { periodInMinutes: n } };
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(input?.at || ''));
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const next = new Date(now);
  next.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return { schedule: { at: `${m[1].padStart(2, '0')}:${m[2]}` }, alarm: { when: next.getTime(), periodInMinutes: 1440 } };
}

/** A macro checked before it is kept: steps of the known kinds, addresses on the web only. */
export function macroError(steps) {
  if (!Array.isArray(steps) || !steps.length) return 'A macro needs at least one step.';
  if (steps.length > MACRO_MAX_STEPS) return `At most ${MACRO_MAX_STEPS} steps.`;
  const ok = new Set(['navigate', 'click', 'fill', 'press', 'login', 'wait', 'pause', 'scroll', 'select', 'check']);
  for (const [i, s] of steps.entries()) {
    if (!s || !ok.has(s.op)) return `Step ${i + 1} is not a step a macro can hold.`;
    if (s.op === 'navigate' && !/^https?:\/\//i.test(String(s.url || ''))) return `Step ${i + 1} opens something that is not a web address.`;
  }
  return null;
}
