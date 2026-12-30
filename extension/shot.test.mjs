import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PX, PART_PX, partsForScroller, planParts } from "./shot.js";

test("a tall region is taken in parts no taller than the limit, covering it exactly", () => {
  const { parts, truncated } = planParts({ x: 0, y: 100, width: 1200, height: 10000 }, 2);
  assert.equal(truncated, false);
  assert.ok(parts.every((p) => p.height * 2 <= PART_PX));
  assert.equal(parts.reduce((h, p) => h + p.height, 0), 10000);
  assert.deepEqual(parts.map((p) => p.at), [0, 4000, 8000]);
  assert.equal(parts[1].y, 4100);
});

test("a region taller than the picture limit is cut and says so", () => {
  const { parts, truncated } = planParts({ x: 0, y: 0, width: 800, height: 50000 }, 1);
  assert.equal(truncated, true);
  assert.equal(parts.reduce((h, p) => h + p.height, 0), MAX_PX);
});

test("an inner box is scrolled by its visible height and each step adds the next rows", () => {
  const steps = partsForScroller(0, 2500, 1000, 4000);
  assert.deepEqual(steps.map((s) => [s.scroll, s.start, s.end]), [[0, 0, 1000], [1000, 1000, 2000], [2000, 2000, 2500]]);
  // Near the end the box cannot scroll further: the last rows come from lower in the view.
  const end = partsForScroller(0, 1800, 1000, 500);
  assert.deepEqual(end.map((s) => [s.scroll, s.start, s.end, s.offset]), [[0, 0, 1000, 0], [500, 1000, 1800, 500]]);
});

test("an interrupted scrolling capture restores the view and returns no partial picture", async (t) => {
  const scrolls = [];
  let detached = 0, released = 0, shots = 0;
  const box = { width: 120, height: 100, scrollHeight: 300, scrollTop: 34, maxScroll: 200, left: 0, top: 0 };
  const globals = {
    chrome: {
      scripting: { executeScript: async ({ func, args }) => {
        if (func.name === "pageFacts") return [{ result: { dpr: 1 } }];
        if (func.name === "scrollerFacts") return [{ result: box }];
        scrolls.push(args[1]);
        return [{ result: args[1] }];
      } },
      debugger: {
        attach: async () => {},
        detach: async () => { detached++; },
        sendCommand: async () => {
          if (++shots === 2) throw new Error("capture cancelled");
          return { data: "AA==" };
        },
      },
    },
    OffscreenCanvas: class {
      getContext() { return { drawImage() {} }; }
    },
    createImageBitmap: async () => ({ height: 100, close() { released++; } }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
    globalThis[key] = value;
  }
  const { screenshot } = await import("./shot.js");
  const take = (y) => screenshot({ id: 1, url: "https://example.test/" }, { mode: "area", scroller: "#box", rect: { y, height: 300 } });
  const empty = await take(350);
  assert.equal(empty.ok, false);
  assert.equal(shots, 0);
  const result = await take(0);
  assert.equal(result.ok, false);
  assert.equal(result.error, "capture cancelled");
  assert.equal(result.dataUrl, undefined);
  assert.deepEqual(scrolls, [0, 100, 34]);
  assert.equal(detached, 1);
  assert.equal(released, 1);
});
