// The per-site CPU limit in a real browser: held on a hidden tab, lifted for every tab in view,
// the unfocused half of a split included. Headless, fresh profile, a loopback-only site.
//
//   node tools/cpulimit-check.mjs      (needs puppeteer-core and an installed Gamblium)
//   PUPPETEER_FROM=<folder with node_modules>  GAMBLIUM_BIN=<gamblium.exe>
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const require = createRequire(path.join(process.env.PUPPETEER_FROM || process.cwd(), "package.json"));
const puppeteer = require("puppeteer-core");
const exe = process.env.GAMBLIUM_BIN || path.join(process.env.LOCALAPPDATA, "Gamblium/app/gamblium.exe");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "gamblium-cpucheck-"));
const profile = path.join(root, "profile");
const env = { ...process.env, LOCALAPPDATA: root, GAMBLIUM_HOME: path.resolve(process.env.GAMBLIUM_HOME || ".") };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer((_q, s) => { s.setHeader("content-type", "text/html"); s.end("<title>busy</title><script>setInterval(()=>{const t=performance.now();while(performance.now()-t<20);},25)</script>"); }).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const port = 9700 + Math.floor(Math.random() * 200);
let browser, failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); };
try {
  execFileSync(exe, ["launch", "--user-data-dir", profile, "--debug-port", String(port), "--", "--headless=new", `--host-resolver-rules=MAP *.example 127.0.0.1:${server.address().port}`, "about:blank"], { env, stdio: "pipe" });
  for (let i = 0; i < 60 && !browser; i++) { await wait(400); browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null); }
  const worker = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/background.js"), { timeout: 20000 });
  const panel = await browser.newPage();
  await panel.goto(worker.url().replace("background.js", "ui/dashboard.html?raw"));
  const inPage = (fn, ...a) => panel.evaluate(fn, ...a);
  const limit = (host, percent) => inPage((h, p) => chrome.runtime.sendMessage({ type: "cpu-limit-set", host: h, percent: p }), host, percent);
  const [one, two] = await inPage(async () => {
    const out = [];
    for (const u of ["http://one.example/", "http://two.example/"]) out.push((await chrome.tabs.create({ url: u, active: false })).id);
    return out;
  });
  const capped = () => inPage(async () => Object.values((await chrome.storage.session.get({ cpuCapped: {} })).cpuCapped));
  const settles = async (n) => { let c; for (let i = 0; i < 40; i++) { c = await capped(); if (c.length === n) return c; await wait(250); } return c; };
  for (const h of ["one.example", "two.example"]) await limit(h, 10);
  let c = await settles(2);
  if (c.length !== 2) console.log(JSON.stringify(await inPage(async (ids) => ({ limits: (await chrome.storage.local.get("cpuLimits")).cpuLimits, tabs: await Promise.all(ids.map(async (i) => { const t = await chrome.tabs.get(i); return { url: t.url, status: t.status, discarded: t.discarded, frozen: t.frozen, pid: (await chrome.webNavigation.getAllFrames({ tabId: i }))?.[0]?.processId }; })), stats: ((r) => ({ ok: r?.ok, error: r?.error, ids: r?.processes?.map((p) => p.client_id) }))(await chrome.runtime.sendMessage({ type: "native", request: { type: "stats" } })) }), [one, two])));
  check("two hidden tabs of limited sites are held to 10%", c.length === 2 && c.every((x) => x === 10), JSON.stringify(c));
  await inPage((id) => chrome.tabs.update(id, { active: true }), one);
  c = await settles(1);
  check("the one brought to the front is free", c.length === 1, JSON.stringify(c));
  const splits = await inPage(() => typeof chrome.tabs.createSplit === "function");
  if (!splits) console.log("skip split view: this browser has none");
  else {
    await inPage((a, b) => chrome.tabs.createSplit([a, b]), one, two);
    c = await settles(0);
    const tabs = await inPage((ids) => Promise.all(ids.map((i) => chrome.tabs.get(i))), [one, two]);
    check("the two halves are one split, one of them without focus", tabs[0].splitViewId >= 0 && tabs[0].splitViewId === tabs[1].splitViewId && tabs.filter((t) => t.active).length === 1);
    check("both halves of the split in view are free", c.length === 0, JSON.stringify(c));
    await inPage((id) => chrome.tabs.unsplit(id), tabs[0].splitViewId);
    c = await settles(1);
    check("taken apart, the hidden one is held again", c.length === 1, JSON.stringify(c));
  }
  for (const h of ["one.example", "two.example"]) await limit(h, null);
  c = await settles(0);
  check("with the limits taken off, nothing is held", c.length === 0, JSON.stringify(c));
} catch (e) {
  failed++;
  console.log("FAIL", e.message);
} finally {
  await browser?.close().catch(() => {});
  try { execFileSync(exe, ["close", "--user-data-dir", profile], { env, stdio: "pipe", timeout: 20000 }); } catch { /* closed already */ }
  server.closeAllConnections();
  server.close();
  await wait(2000);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
