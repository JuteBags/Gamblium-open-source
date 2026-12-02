// The console of a page an agent watches (`gamblium ctl console`, owner, Nov 29 2026). Runs in the
// page's own world, only on the sites of tabs an agent asked about (registered for them by
// agent.js while they are watched, at document start), never in every page. Keeps the last 1000
// messages and uncaught errors of the current document; the extension reads them back.
(() => {
  const K = Symbol.for("gamblium.console");
  if (window[K]) return;
  const buf = [];
  const text = (a) => {
    if (typeof a === "string") return a;
    if (a instanceof Error) return a.stack || String(a);
    try { return JSON.stringify(a); } catch { return String(a); }
  };
  const push = (level, args) => {
    try {
      buf.push({ level, text: args.map(text).join(" ").slice(0, 2000), at: Date.now() });
      if (buf.length > 1000) buf.shift();
    } catch { /* never break the page */ }
  };
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const orig = console[level];
    console[level] = function (...a) { push(level, a); return orig.apply(this, a); };
  }
  addEventListener("error", (e) => { if (e instanceof ErrorEvent) push("exception", [e.error || e.message]); }, true);
  addEventListener("unhandledrejection", (e) => push("exception", ["Unhandled promise rejection:", e.reason]));
  Object.defineProperty(window, K, { value: buf });
})();
