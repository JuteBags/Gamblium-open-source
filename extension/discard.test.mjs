import test from 'node:test';
import assert from 'node:assert/strict';
import { ownPageTab } from './discard.js';

test("Gamblium's own pages are never discarded: they share the extension's process with its worker", () => {
  assert.equal(ownPageTab({ url: 'chrome://newtab/' }), true);
  assert.equal(ownPageTab({ url: 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/pdf/viewer.html?file=x' }), true);
  assert.equal(ownPageTab({ pendingUrl: 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/ui/settings.html', url: '' }), true);
  assert.equal(ownPageTab({ url: 'chrome://newtab/', incognito: true }), false); // Brave's own page there
  assert.equal(ownPageTab({ url: 'https://example.com/' }), false);
  assert.equal(ownPageTab(null), false);
});

test("a visible split partner survives bulk discard, even for split zero", async (t) => {
  const { discardTab, markSplitShown } = await import("./discard.js");
  const tabs = [
    { id: 1, windowId: 10, splitViewId: 0, active: true },
    { id: 2, windowId: 10, splitViewId: 0, active: false },
    { id: 3, windowId: 11, splitViewId: 0, active: false },
    { id: 4, windowId: 10, splitViewId: -1, active: false },
  ];
  const marked = markSplitShown(structuredClone(tabs));
  assert.deepEqual(marked.filter((tab) => tab.active).map((tab) => tab.id), [1, 2]);
  assert.equal(marked[1].splitPartner, true);
  const previous = globalThis.chrome;
  t.after(() => { if (previous) globalThis.chrome = previous; else delete globalThis.chrome; });
  const slept = [];
  globalThis.chrome = { tabs: {
    get: async (id) => tabs.find((tab) => tab.id === id),
    query: async ({ windowId }) => tabs.filter((tab) => tab.windowId === windowId && tab.active),
    discard: async (id) => slept.push(id),
  } };
  await assert.rejects(discardTab(1), /visible split/);
  await assert.rejects(discardTab(2), /visible split/);
  await discardTab(3);
  await discardTab(4);
  tabs[0].active = false;
  await discardTab(2);
  assert.deepEqual(slept, [3, 4, 2]);
});
