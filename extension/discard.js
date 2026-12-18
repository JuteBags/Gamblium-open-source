// Every tab discard goes through here (Dec 18 2026). A tab that shows one of Gamblium's own pages
// (the New Tab page, Gamblium PDF, Settings, ...) is never discarded: those pages run in the
// extension's own process, with its background worker, and the browser ends that process when the
// last of them is discarded. The worker and its link to the helper went with it, and came back
// only at the next 1-minute alarm: every new agent session refused commands for a minute (found by
// Fable's review; proven by discarding the New Tab page of a fresh session).

// Asked when needed: this module is also loaded by tests, which have no chrome object.
const own = () => (globalThis.chrome?.runtime?.getURL ? chrome.runtime.getURL("") : "chrome-extension://");

/** A tab showing one of our pages (our New Tab page is chrome://newtab/ in a normal window). */
export function ownPageTab(t) {
  const u = String(t?.pendingUrl || t?.url || "");
  return u.startsWith(own()) || (!t?.incognito && /^chrome:\/\/newtab\b/.test(u));
}

/** chrome.tabs.discard, except for our own pages (refused, like a discard the browser declines). */
export async function discardTab(tabId) {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t && ownPageTab(t)) throw new Error("one of Gamblium's own pages: not discarded (it would stop the extension)");
  return chrome.tabs.discard(tabId);
}
