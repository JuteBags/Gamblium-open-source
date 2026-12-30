// One call to the helper (chrome.runtime.sendNativeMessage starts a program for each).
// Seen Dec 30 2026: with three browsers busy, helper programs that did not start piled up to 250,
// each poll adding more, and pages waited on "Reading..." for minutes. So:
// - a question that is answered at once normally gets a time limit, and says so when it passes;
// - the same question asked again while the first is waiting shares its answer.
// Work that takes its time (a download, a scan, a person's yes) has no limit here.

export const QUICK_MS = 8000;
/** After this long a shared call is given up on, so a new one can be tried. */
export const STUCK_MS = 10000;

/** Answered from what is at hand: no network, no person. */
const QUICK = new Set([
  "ping", "code-stamp", "stats", "freeze", "thaw", "trim", "cpu-cap", "lift-extension", "brand-get", "dl-list",
  "update-status", "permit-get", "scope-list", "vpn-status", "phone-status",
]);
/** Only read: two callers may have one answer. */
const SHARED = new Set(["ping", "code-stamp", "stats", "brand-get", "dl-list", "update-status", "permit-get", "scope-list", "vpn-status", "phone-status"]);

const LATE = { ok: false, late: true, error: "Gamblium's helper is busy and did not answer in time." };

/** send: (request) => Promise of the reply. Returns the same, with the rules above. */
export function helperCaller(send, { quickMs = QUICK_MS, stuckMs = STUCK_MS, now = Date.now } = {}) {
  const waiting = new Map(); // the question -> { call, since }
  return async function call(request) {
    if (!QUICK.has(request.type)) return send(request);
    const key = SHARED.has(request.type) ? JSON.stringify(request) : null;
    const same = key && waiting.get(key);
    let running;
    if (same && now() - same.since < stuckMs) running = same.call;
    else {
      running = Promise.resolve().then(() => send(request));
      if (key) {
        const entry = { call: running, since: now() };
        waiting.set(key, entry);
        const done = () => { if (waiting.get(key) === entry) waiting.delete(key); };
        running.then(done, done);
      }
    }
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r({ ...LATE }), quickMs); });
    return Promise.race([running, late]).finally(() => clearTimeout(timer));
  };
}
