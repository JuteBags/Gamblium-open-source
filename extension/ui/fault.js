// What a person reads when something fails (overhaul batch 2): what happened, in their words,
// then the one thing to do; the raw text stays available, folded, as Details. Pure: no chrome.*,
// so the pages, the popup and the tests share it.

// A user folder in a path or message, with its owner's name: C:\Users\<name>\ or /Users/<name>/.
const USER_DIR = /([A-Za-z]:\\+Users\\+|\/Users\/|\/home\/)[^\\/\s"']+/gi;

/** The text with every user folder's name replaced by <you>. */
export function withoutNames(text) {
  return String(text ?? '').replace(USER_DIR, (_, head) => `${head}<you>`);
}

// Known failures, first match wins: [test, what happened, what to do, where Fix it helps].
const KNOWN = [
  [/native messaging host|host not found|native host has exited|helper (did not|didn't) answer|helper is not (running|connected)|not reachable/i,
    "Gamblium's helper isn't running.", 'Open Settings > Gamblium > Fix it.', true],
  [/extension did not answer|receiving end does not exist|could not establish connection|message port closed|extension context invalidated/i,
    "Gamblium's background part didn't answer.", 'Reload this page and try again.', false],
  [/net::|failed to fetch|networkerror|err_(name|connection|internet|address|timed)|econn|enotfound|eai_again|getaddrinfo/i,
    "The site couldn't be reached.", 'Check the address and the connection, then try again.', false],
  [/timed? ?out|timeout|did not answer within/i,
    'It took too long and was stopped.', 'Try again in a moment.', false],
  [/cannot access|cannot be scripted|chrome:\/\/|brave:\/\/|extensions gallery|not allowed to access|permission/i,
    "Gamblium can't do that on this page.", "Browser pages and the web store are off limits; try it on a website.", false],
];

// Text written for a machine, not a person: an exception, a stack, code or a status dump.
function technical(text) {
  const t = text.trim();
  return t.length > 200 || /^[a-z_$][\w$]*(\.[\w$]+)+/.test(t) || /^[A-Z][A-Z_]{3,}\b/.test(t)
    || /\b\w*(Error|Exception)\b:|::|=>|\bat \S+:\d+|[{}]|\[object|\bundefined\b|\bnull\b|\bNaN\b|0x[0-9a-f]{4,}|\bstatus \d{3}\b|\bHTTP \d{3}\b/i.test(t);
}

/**
 * Turns a failure into words. `err` may be an Error, a string, or an answer such as
 * { ok: false, error }. `fallback` is the page's own sentence for this action ("The macro could
 * not be saved."). Returns { what, todo, details, fix }: show `what` and `todo`, fold `details`,
 * and link Fix it when `fix` is true.
 */
export function fault(err, fallback = "That didn't work.") {
  const raw = withoutNames(
    typeof err === 'string' ? err : err?.error ?? err?.message ?? (err == null ? '' : String(err)),
  ).trim();
  for (const [test, what, todo, fix] of KNOWN) {
    if (test.test(raw)) return { what, todo, details: raw, fix };
  }
  // A thrown Error was written for programmers even when it reads like a sentence; an answer's
  // `error` from our own helper or worker is written for people.
  if (raw && !(err instanceof Error) && !technical(raw)) return { what: raw, todo: '', details: '', fix: false };
  return { what: fallback, todo: raw ? '' : 'Try again.', details: raw, fix: false };
}

/** The whole message as one line, for places that show plain text only (a toast, a title). */
export function faultLine(err, fallback) {
  const f = fault(err, fallback);
  return [f.what, f.todo].filter(Boolean).join(' ');
}
