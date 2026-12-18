// Does the extension's freezer do what the owner asked ("0 Kelvin")?
//   - a hidden tab is frozen within about a minute and stops working
//   - a tab marked "keep awake" keeps working while hidden
//   - a site on the always-awake list keeps working while hidden
//   - a frozen tab comes back when it is shown
//   - marking a frozen tab "keep awake" wakes it while it stays hidden
// Each test page calls the local server once a second, so the server can see
// which pages are running without touching them.
//
// The browser is driven over a raw debugging socket that attaches to two targets only: our
// background worker (to open and show tabs) and an offscreen document of ours (to send the
// extension its messages). Neither is a tab. A tool such as puppeteer attaches to every page,
// and the freezer rightly stands down while another program holds a page (issue #29).
//
//   node tools/freeze-check.mjs
//
// Fresh throwaway folder, no window (headless); the browser is closed and the folder removed
// when done, pass or fail. Takes about two minutes.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const GAMBLIUM = path.resolve("target/release/gamblium.exe");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const last = {}; // page id -> time of its last call
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/tick") {
    last[u.searchParams.get("id")] = Date.now();
    res.writeHead(204);
    return res.end();
  }
  const id = u.searchParams.get("id") || "?";
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><title>page ${id}</title><h1>page ${id}</h1><script>setInterval(() => fetch("/tick?id=${id}").catch(() => {}), 1000);</script>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const quietFor = (id) => (last[id] ? (Date.now() - last[id]) / 1000 : Infinity);

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push(!!ok);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + String(detail).slice(0, 140) : ""}`);
};

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "gamblium-freeze-"));
const debug = 9300 + Math.floor(Math.random() * 200);

// A tiny debugging-socket client: one browser connection, flat sessions per target.
let ws, nextId = 1;
const waiting = new Map();
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = nextId++;
  waiting.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const connect = async () => {
  let url = null;
  for (let i = 0; i < 40 && !url; i++) {
    url = await fetch(`http://127.0.0.1:${debug}/json/version`).then((r) => r.json()).then((j) => j.webSocketDebuggerUrl).catch(() => null);
    if (!url) await sleep(500);
  }
  if (!url) throw new Error("could not reach the browser's debugging port");
  ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    const w = m.id && waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    m.error ? w.rej(new Error(m.error.message)) : w.res(m.result);
  };
};
const targetWhere = async (test, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    const t = (await send("Target.getTargets")).targetInfos.find(test);
    if (t) return t;
  }
  throw new Error("target not found");
};
const attach = async (t) => {
  const session = (await send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
  await send("Runtime.enable", {}, session);
  await send("Runtime.runIfWaitingForDebugger", {}, session).catch(() => {});
  return session;
};
// Runs an expression in a target and returns its value.
const run = async (session, expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text) + " in: " + expression.slice(0, 80));
  return r.result.value;
};

try {
  const out = execFileSync(GAMBLIUM, ["launch", "--preset", "lean", "--no-debloat", "--user-data-dir", prof, "--debug-port", String(debug), "--", "--headless=new", "about:blank"],
    { env: { ...process.env, GAMBLIUM_HOME: path.resolve(".") }, encoding: "utf8" });
  check("the launcher hands freezing to the extension", /silent-debugger-extension-api/.test(out) && !/InfiniteTabsFreezing/.test(out), out.split("\n").find((l) => /brave/i.test(l)) || "");

  await connect();
  const worker = await targetWhere((t) => t.type === "service_worker" && t.url === "chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/background.js");
  const id = new URL(worker.url).host;
  const bg = await attach(worker);
  for (let i = 0; i < 40 && (await run(bg, "typeof chrome").catch(() => "")) !== "object"; i++) await sleep(250);
  // An offscreen document of ours sends the messages the popup would (a worker cannot message itself).
  await run(bg, `chrome.offscreen.createDocument({ url: "ui/sessions.html?raw", reasons: ["DOM_PARSER"], justification: "freeze-check" }).then(() => true)`);
  const doc = await attach(await targetWhere((t) => t.url.startsWith(`chrome-extension://${id}/ui/sessions.html?raw`)));
  for (let i = 0; i < 40 && (await run(doc, "typeof chrome === 'object' && !!chrome.runtime && document.readyState").catch(() => false)) !== "complete"; i++) await sleep(250);
  const ask = (msg) => run(doc, `chrome.runtime.sendMessage(${JSON.stringify(msg)})`);

  // a: plain. b: marked "keep awake". c: on the always-awake site list (localhost). d: plain, marked awake later.
  const urls = { a: `http://127.0.0.1:${port}/?id=a`, b: `http://127.0.0.1:${port}/?id=b`, c: `http://localhost:${port}/?id=c`, d: `http://127.0.0.1:${port}/?id=d` };
  const ids = {};
  // Each opened in front, as a person would (tabs opened behind wait their turn to load), then the
  // blank tab is brought back to the front so all four are hidden.
  const blank = await run(bg, `chrome.tabs.query({ active: true }).then((t) => t[0].id)`);
  for (const [k, u] of Object.entries(urls)) {
    ids[k] = await run(bg, `chrome.tabs.create({ url: ${JSON.stringify(u)}, active: true }).then((t) => t.id)`);
    for (let i = 0; i < 20 && !last[k]; i++) await sleep(250);
  }
  await run(bg, `chrome.tabs.update(${blank}, { active: true }).then(() => true)`);
  const tabOf = (k) => ids[k];
  check("all four pages are running", ["a", "b", "c", "d"].every((k) => quietFor(k) < 3), ["a", "b", "c", "d"].map((k) => `${k} ${quietFor(k).toFixed(1)} s`).join(", "));

  const b = await ask({ type: "awake-set", tabId: tabOf("b"), tab: true });
  check("a tab can be marked keep awake", b.ok && b.tab === true && b.freezing === true, JSON.stringify(b));
  const c = await ask({ type: "awake-set", tabId: tabOf("c"), site: true });
  check("a site can be put on the always-awake list", c.ok && c.site === true && c.host === "localhost", JSON.stringify(c));
  check("the background knows the launcher set freezing up", (await run(bg, `chrome.storage.local.get("launchFreeze").then((r) => r.launchFreeze)`)) === true);
  check("no outside program is seen holding a tab", (await run(bg, `chrome.debugger.getTargets().then((ts) => ts.filter((t) => t.attached && t.type === "page" && typeof t.tabId === "number").length)`)) === 0);

  console.log("     waiting 80 s for hidden tabs to freeze…");
  await sleep(80000);

  // Headless Chromium stops a hidden page's timers by itself (checked with no extension at all: a
  // hidden page's once-a-second timer ran once, then never), so whether a hidden page keeps
  // calling says nothing here. The browser's own lifecycle state says what our freezer did.
  const lifecycle = (k) => run(bg, `chrome.tabs.get(${ids[k]}).then((t) => ({ frozen: t.frozen, discarded: t.discarded }))`);
  const st = {};
  for (const k of ["a", "b", "c", "d"]) st[k] = await lifecycle(k);
  const say = (k) => `${k}: ${st[k].frozen ? "frozen" : "running"}${st[k].discarded ? ", asleep" : ""}`;
  check("a hidden tab is frozen", st.a.frozen === true && !st.a.discarded, say("a"));
  check("another hidden tab is frozen too", st.d.frozen === true && !st.d.discarded, say("d"));
  check("the tab marked keep awake is neither frozen nor put to sleep", st.b.frozen === false && !st.b.discarded, say("b"));
  check("the always-awake site is neither frozen nor put to sleep", st.c.frozen === false && !st.c.discarded, say("c"));

  const stateA = await ask({ type: "awake-get", tabId: tabOf("a") });
  check("the extension reports the tab as frozen", stateA.ok && stateA.frozen === true, JSON.stringify(stateA));

  // Mark frozen tab d "keep awake": it must be thawed while still hidden.
  await ask({ type: "awake-set", tabId: tabOf("d"), tab: true });
  await sleep(3000);
  st.d = await lifecycle("d");
  check("marking a frozen tab keep awake thaws it, still hidden", st.d.frozen === false && !st.d.discarded, say("d"));

  // Show frozen tab a: it must come back by itself.
  const t0 = Date.now();
  await run(bg, `chrome.tabs.update(${tabOf("a")}, { active: true }).then(() => true)`);
  let back = null;
  for (let i = 0; i < 50 && back === null; i++) {
    await sleep(100);
    if (last.a && last.a > t0) back = last.a - t0;
  }
  check("a frozen tab comes back when it is shown", back !== null, back === null ? "no call within 5 s" : `first call ${back} ms after showing it (pages call once a second)`);
  ws.close();
} catch (e) {
  check("the run finished", false, String(e && e.stack ? e.stack : e).slice(0, 500));
} finally {
  try {
    console.log(execFileSync(GAMBLIUM, ["close", "--user-data-dir", prof], { encoding: "utf8" }).trim());
  } catch (e) {
    console.log("close failed:", e.message);
  }
  server.close();
  for (let i = 0; i < 5; i++) {
    try {
      fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
      break;
    } catch {
      await sleep(700);
    }
  }
}

const failed = checks.filter((c) => !c).length;
console.log(`\n${checks.length - failed} of ${checks.length} passed.`);
process.exit(failed ? 1 : 0);
