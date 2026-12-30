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

export const inSplit = (t) => Number.isInteger(t?.splitViewId) && t.splitViewId >= 0;

// Only one pane has focus, but both panes of the active split are visible.
export function markSplitShown(tabs) {
  const key = (t) => t.windowId + "/" + t.splitViewId;
  const shown = new Set(tabs.filter((t) => t.active && inSplit(t)).map(key));
  for (const t of tabs) {
    if (!t.active && inSplit(t) && shown.has(key(t))) {
      t.active = true;
      t.splitPartner = true;
    }
  }
  return tabs;
}

export async function onScreen(t) {
  if (t?.active) return true;
  if (!inSplit(t)) return false;
  const active = await chrome.tabs.query({ windowId: t.windowId, active: true });
  return active.some((a) => a.splitViewId === t.splitViewId);
}

/** Refuse to discard our own pages or either pane of a visible split. */
export async function discardTab(tabId) {
  const t = await chrome.tabs.get(tabId);
  if (ownPageTab(t)) throw new Error("one of Gamblium's own pages: not discarded (it would stop the extension)");
  if (inSplit(t) && await onScreen(t)) throw new Error("a visible split pane cannot sleep");
  return chrome.tabs.discard(tabId);
}
