// Which tabs our own code holds a debugger on, so that another program's can be told apart.
//
// A tab takes one debugger. Two of our checks could want the same tab at once: the second was
// refused, and its failure struck out the note that the first one was ours. The next look then took
// our own debugger for another program's, and nothing was frozen, trimmed or put to sleep for 10
// minutes (Dec 29 2026: 31 of 45 tabs kept running). So attachments are counted, a second one waits
// for the first, and a tab we just let go still counts as ours for a moment: the browser's list may
// have been made before we did.
export function attachBook({ attach, detach, now = Date.now, graceMs = 2000, waitMs = 5000 }) {
  const held = new Map(); // tabId -> { free: Promise, release }
  const letGoAt = new Map(); // tabId -> time
  const drop = (tabId) => {
    const h = held.get(tabId);
    if (!h) return;
    held.delete(tabId);
    letGoAt.set(tabId, now());
    h.release();
  };
  return {
    async attach(target, version) {
      const tabId = target && target.tabId;
      if (typeof tabId !== "number") return attach(target, version);
      const until = now() + waitMs;
      while (held.has(tabId) && now() < until) {
        let t;
        await Promise.race([held.get(tabId).free, new Promise((r) => { t = setTimeout(r, until - now()); })]);
        clearTimeout(t);
      }
      // Still ours after the wait: the browser refuses this one, and the holder's note stays.
      if (held.has(tabId)) return attach(target, version);
      const h = {};
      h.free = new Promise((r) => { h.release = r; });
      held.set(tabId, h);
      try {
        return await attach(target, version);
      } catch (e) {
        if (held.get(tabId) === h) { held.delete(tabId); h.release(); }
        throw e;
      }
    },
    async detach(target) {
      try {
        return await detach(target);
      } finally {
        drop(target && target.tabId);
      }
    },
    ours(tabId) {
      if (held.has(tabId)) return true;
      const at = letGoAt.get(tabId);
      if (at === undefined) return false;
      if (now() - at <= graceMs) return true;
      letGoAt.delete(tabId);
      return false;
    },
  };
}
