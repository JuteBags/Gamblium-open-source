import test from "node:test";
import assert from "node:assert/strict";
import { attachBook } from "./attachbook.js";

// A browser that takes one debugger per tab, as Chromium does.
function browser() {
  const on = new Set();
  const tick = () => new Promise((r) => setTimeout(r, 2));
  return {
    on,
    attach: async ({ tabId }) => { await tick(); if (on.has(tabId)) throw new Error("Another debugger is already attached to the tab with id: " + tabId); on.add(tabId); },
    detach: async ({ tabId }) => { await tick(); if (!on.delete(tabId)) throw new Error("not attached"); },
  };
}

test("two of our own checks on one tab: both get it in turn, and it stays ours", async () => {
  const b = browser(), book = attachBook(b);
  await book.attach({ tabId: 1 });
  let second = false;
  const p = book.attach({ tabId: 1 }).then(() => { second = true; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(second, false);
  assert.equal(book.ours(1), true);
  await book.detach({ tabId: 1 });
  await p;
  assert.equal(b.on.has(1), true);
  assert.equal(book.ours(1), true);
  await book.detach({ tabId: 1 });
});

test("a second attachment refused after its wait does not strike out the first", async () => {
  const b = browser(), book = attachBook({ ...b, waitMs: 10 });
  await book.attach({ tabId: 1 });
  await assert.rejects(book.attach({ tabId: 1 }), /already attached/);
  assert.equal(book.ours(1), true);
});

test("many at once are never on the tab together", async () => {
  const b = browser(), book = attachBook(b);
  await Promise.all([1, 2, 3, 4, 5].map(async () => { await book.attach({ tabId: 7 }); await book.detach({ tabId: 7 }); }));
  assert.equal(b.on.size, 0);
});

test("a tab let go a moment ago is still ours, later it is not", async () => {
  let t = 1000;
  const book = attachBook({ ...browser(), now: () => t });
  await book.attach({ tabId: 1 });
  await book.detach({ tabId: 1 });
  t += 1500;
  assert.equal(book.ours(1), true);
  t += 1000;
  assert.equal(book.ours(1), false);
});

test("another program's tab is not ours, also after we were refused it", async () => {
  const b = browser(), book = attachBook(b);
  b.on.add(3);
  await assert.rejects(book.attach({ tabId: 3 }), /already attached/);
  assert.equal(book.ours(3), false);
});

test("a tab closed while we held it is let go", async () => {
  const b = browser(), book = attachBook(b);
  await book.attach({ tabId: 4 });
  b.on.delete(4);
  await assert.rejects(book.detach({ tabId: 4 }));
  await book.attach({ tabId: 4 });
  assert.equal(b.on.has(4), true);
});
