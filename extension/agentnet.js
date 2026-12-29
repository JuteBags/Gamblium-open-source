// What an agent does with a tab over time, not in one command: rules for its requests, bodies of
// answers, traces, video. Each needs a debugger that stays on the tab, so this is for an agent's own
// browser only (a named session, the agent profile), and only for as long as one of them is on: with
// none on, nothing is attached and tabs rest and sleep as before.
//
// Commands that attach for a moment (a click, a picture, the freezer) use the same attachment
// meanwhile: background.js passes them through when `holds` has the tab.

import { answerHeaders, bodyFor, cookieIn, cookieOut, makeRoute, preflightHeaders, routeFor, routeRow, stateError, takePicture, toHar, underDomain, utf8Base64 } from "./agentformats.js";
import { traceHtml } from "./tracepage.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (e) => String(e && e.message ? e.message : e);
const isWeb = (url) => /^https?:/i.test(url || "");

const BODY_MAX = 4 * 1024 * 1024; // one body
const BODIES_MAX = 48 * 1024 * 1024; // all of them; the oldest go first
const NO_BODY = new Set(["Image", "Media", "Font"]);
const TRACE_STEPS = 500;
const TRACE_ROWS = 3000;
const TRACE_PICTURES = 30 * 1024 * 1024;
const VIDEO_MS = 10 * 60 * 1000;
const ROUTES_MAX = 100;

// The browser's own pattern language: * and ? are wild, \ escapes.
const cdpPatterns = (r) => {
  const p = r.url.replace(/[\\?]/g, "\\$&");
  return (r.url.includes("*") ? [p] : [p, p + "/"]).map((urlPattern) => ({ urlPattern, requestStage: "Request" }));
};

/**
 * deps: raw { attach, detach } (the browser's own, not background.js's wrapped ones), holds (a Set
 * shared with background.js), touch(tabId) (wakes a tab), offscreen(), records(filter), version,
 * noWindow, tabId(id) (the tab an id means now).
 */
export function makeNet(deps) {
  const { raw, holds } = deps;
  const holding = new Map(); // tab -> the attach under way
  const setups = new Map(); // tab -> what was set up in it, as text
  const children = new Map(); // tab -> sessions of its frames from other sites
  const blanks = new Set(); // our own short-lived tabs of `state-*`
  const flights = new Map(); // "tab request" -> a request under way

  let routes = [];
  let nextRoute = 1;
  let bodies = [];
  let bodyBytes = 0;
  let wantBodies = null; // { tab } while capture keeps bodies
  let trace = null;
  let lastTrace = null;
  let video = null;

  const loaded = chrome.storage?.session
    ? chrome.storage.session.get({ agentRoutes: null }).then((s) => { if (s.agentRoutes) { routes = s.agentRoutes.routes; nextRoute = s.agentRoutes.next; } }).catch(() => {})
    : Promise.resolve();
  const saveRoutes = () => chrome.storage.session.set({ agentRoutes: { routes, next: nextRoute } }).catch(() => {});

  const send = (target, method, params = {}, ms = 8000) => {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${method} got no answer from the tab within ${ms / 1000} s`)), ms); });
    return Promise.race([chrome.debugger.sendCommand(typeof target === "number" ? { tabId: target } : target, method, params), late]).finally(() => clearTimeout(timer));
  };

  // ---- Which tabs are held, and for what
  const forTab = (x, id) => !!x && (x.tab === null || x.tab === id);
  const routesOf = (id) => routes.filter((r) => forTab(r, id));
  const tracing = (id) => !!trace && forTab(trace, id);
  const needed = (id) => routesOf(id).length > 0 || forTab(wantBodies, id) || tracing(id) || video?.tab === id;
  /** Is anything on that may concern a tab not opened yet? */
  const active = () => routes.length > 0 || !!wantBodies || !!trace;

  async function hold(id) {
    if (holds.has(id)) return;
    if (!holding.has(id)) {
      holding.set(id, (async () => {
        // A command may be on the tab for a moment: its turn first.
        for (let i = 0; ; i++) {
          try {
            await raw.attach({ tabId: id }, "1.3");
            holds.add(id);
            return;
          } catch (e) {
            if (i >= 40 || !/already attached/i.test(errText(e))) throw e;
            await sleep(250);
          }
        }
      })().finally(() => holding.delete(id)));
    }
    return holding.get(id);
  }

  function forget(id) {
    holds.delete(id);
    setups.delete(id);
    children.delete(id);
    for (const k of flights.keys()) if (k.startsWith(id + " ")) flights.delete(k);
  }

  async function release(id) {
    if (!holds.has(id)) return;
    forget(id);
    await raw.detach({ tabId: id }).catch(() => {});
  }

  // One tab, or one of its frames from another site (which the browser counts as a target of its own).
  async function setUp(target, id) {
    const rules = routesOf(id);
    if (rules.length) {
      // From the network each time: an answer out of the cache or a service worker passes no rule.
      await send(target, "Network.setCacheDisabled", { cacheDisabled: true }).catch(() => {});
      await send(target, "Network.setBypassServiceWorker", { bypass: true }).catch(() => {});
      await send(target, "Fetch.enable", { patterns: rules.flatMap(cdpPatterns) });
    } else {
      await send(target, "Fetch.disable").catch(() => {});
      await send(target, "Network.setCacheDisabled", { cacheDisabled: false }).catch(() => {});
      await send(target, "Network.setBypassServiceWorker", { bypass: false }).catch(() => {});
    }
    if (forTab(wantBodies, id) || tracing(id)) await send(target, "Network.enable", { maxTotalBufferSize: 64 * 1024 * 1024, maxResourceBufferSize: 8 * 1024 * 1024 });
    if (tracing(id)) await send(target, "Runtime.enable");
    await send(target, "Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }).catch(() => {});
  }

  /** Makes a tab ready if something is on for it, lets it go if not. */
  async function ensure(id) {
    await loaded;
    if (blanks.has(id)) return;
    if (!needed(id)) return release(id);
    await hold(id);
    const setup = JSON.stringify([routesOf(id).map((r) => r.url), forTab(wantBodies, id), tracing(id)]);
    if (setups.get(id) === setup) return;
    setups.set(id, setup);
    try {
      await setUp(id, id);
      for (const sessionId of children.get(id) || []) await setUp({ tabId: id, sessionId }, id).catch(() => {});
    } catch (e) {
      setups.delete(id);
      throw e;
    }
  }

  /** Every open page; returns the tabs that could not be reached. */
  async function sync() {
    const missed = [];
    await Promise.all((await chrome.tabs.query({})).filter((t) => !t.discarded && (isWeb(t.url || t.pendingUrl) || holds.has(t.id))).map((t) => ensure(t.id).catch((e) => missed.push({ tab: t.id, error: errText(e) }))));
    return missed;
  }
  const missedNote = (missed) => (missed.length ? { notCovered: missed } : {});

  // A command that borrowed the attachment is done: what it changed on the page is taken back, as
  // letting go of the debugger would have done.
  function returned(id) {
    if (video?.tab === id && video.view) send(id, "Emulation.setDeviceMetricsOverride", video.view).catch(() => {});
    else send(id, "Emulation.clearDeviceMetricsOverride").catch(() => {});
    send(id, "Emulation.setFocusEmulationEnabled", { enabled: video?.tab === id }).catch(() => {});
  }

  // ---- What the held tabs report
  async function paused(target, id, p) {
    const { requestId, request } = p;
    const go = (params = {}) => send(target, "Fetch.continueRequest", { requestId, ...params }, 60000);
    try {
      if (blanks.has(id)) {
        if (p.resourceType !== "Document") return await send(target, "Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
        return await send(target, "Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: "" });
      }
      const preflight = preflightHeaders(request);
      const r = routeFor(routes, { url: request.url, method: request.method, tab: id, preflight: !!preflight });
      if (!r) return await go();
      if (preflight) return r.action === "answer" ? await send(target, "Fetch.fulfillRequest", { requestId, responseCode: 204, responseHeaders: preflight }) : await go();
      r.hits++;
      if (r.delay) await sleep(r.delay);
      if (r.action === "block") return await send(target, "Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      if (r.action === "answer") return await send(target, "Fetch.fulfillRequest", { requestId, responseCode: r.status, responseHeaders: answerHeaders(r, request), body: r.body });
      const mine = new Set(r.headers.map((h) => h.name.toLowerCase()));
      const headers = [...Object.entries(request.headers).filter(([n]) => !mine.has(n.toLowerCase())).map(([name, value]) => ({ name, value: String(value) })), ...r.headers];
      return await go({ ...(r.to ? { url: r.to } : {}), ...(r.headers.length ? { headers } : {}) });
    } catch {
      // The page went away, or the request did: never leave one hanging.
      await go().catch(() => {});
    }
  }

  function keepBody(b) {
    bodies.push(b);
    bodyBytes += b.data ? b.data.length : 0;
    while (bodyBytes > BODIES_MAX || bodies.length > 2000) bodyBytes -= (bodies.shift().data || "").length;
  }

  async function bodyDone(target, id, requestId, f, size) {
    const b = { url: f.url, method: f.method, tab: id, at: f.wall, mime: f.mime, size, data: null, base64: false };
    if (NO_BODY.has(f.type)) return;
    if (size > BODY_MAX) b.why = `larger than ${BODY_MAX / 1024 / 1024} MB`;
    else {
      try {
        const r = await send(target, "Network.getResponseBody", { requestId });
        b.data = r.body;
        b.base64 = !!r.base64Encoded;
        b.size = b.base64 ? Math.floor((r.body.replace(/=+$/, "").length * 3) / 4) : new TextEncoder().encode(r.body).length;
        if (b.data.length > BODY_MAX * 1.4) { b.data = null; b.why = `larger than ${BODY_MAX / 1024 / 1024} MB`; }
      } catch (e) {
        b.why = "the page had moved on before it could be read (" + errText(e) + ")";
      }
    }
    if (wantBodies) keepBody(b);
  }

  const events = {
    "Fetch.requestPaused": (target, id, p) => void paused(target, id, p),
    "Network.requestWillBeSent": (target, id, p) => {
      const key = `${id} ${p.requestId}`;
      const before = flights.get(key);
      if (before?.row && p.redirectResponse) Object.assign(before.row, { status: p.redirectResponse.status, ms: Math.round((p.timestamp - before.t) * 1000) });
      const f = { url: p.request.url, method: p.request.method, wall: p.wallTime * 1000, t: p.timestamp, type: p.type, mime: "", row: null };
      if (tracing(id)) {
        if (trace.requests.length < TRACE_ROWS) trace.requests.push(f.row = { at: Math.round(f.wall - trace.started), tab: id, method: f.method, url: f.url.slice(0, 2000), status: 0, ms: null });
        else trace.cut = "Later requests or messages were left out.";
      }
      flights.set(key, f);
    },
    "Network.responseReceived": (target, id, p) => {
      const f = flights.get(`${id} ${p.requestId}`);
      if (!f) return;
      f.mime = p.response.mimeType;
      f.type = p.type;
      if (f.row) f.row.status = p.response.status;
    },
    "Network.loadingFinished": (target, id, p) => {
      const f = flights.get(`${id} ${p.requestId}`);
      if (!f) return;
      flights.delete(`${id} ${p.requestId}`);
      if (f.row) f.row.ms = Math.round((p.timestamp - f.t) * 1000);
      if (forTab(wantBodies, id)) void bodyDone(target, id, p.requestId, f, p.encodedDataLength || 0);
    },
    "Network.loadingFailed": (target, id, p) => {
      const f = flights.get(`${id} ${p.requestId}`);
      flights.delete(`${id} ${p.requestId}`);
      if (f?.row) Object.assign(f.row, { ms: Math.round((p.timestamp - f.t) * 1000), error: p.blockedReason || p.errorText || "failed" });
    },
    "Runtime.consoleAPICalled": (target, id, p) => message(id, p.timestamp, p.type === "assert" ? "error" : p.type, (p.args || []).map((a) => String(a.value ?? a.description ?? a.type)).join(" ")),
    "Runtime.exceptionThrown": (target, id, p) => message(id, p.timestamp, "error", p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "uncaught error"),
    "Target.attachedToTarget": (target, id, p) => {
      const child = { tabId: id, sessionId: p.sessionId };
      (async () => {
        if (p.targetInfo.type === "iframe") {
          if (!children.has(id)) children.set(id, new Set());
          children.get(id).add(p.sessionId);
          await setUp(child, id);
        }
      })().catch(() => {}).finally(() => send(child, "Runtime.runIfWaitingForDebugger").catch(() => {}));
    },
    "Target.detachedFromTarget": (target, id, p) => void children.get(id)?.delete(p.sessionId),
  };
  function message(id, when, kind, text) {
    // Switching this on repeats what the page said before: not part of the trace.
    if (!tracing(id) || when < trace.started) return;
    if (trace.console.length < TRACE_ROWS) trace.console.push({ at: Math.round(when - trace.started), tab: id, kind, text: text.slice(0, 2000) });
    else trace.cut = "Later requests or messages were left out.";
  }

  if (chrome.debugger?.onEvent) {
    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (holds.has(source.tabId) && Object.hasOwn(events, method)) events[method](source, source.tabId, params || {});
    });
    chrome.debugger.onDetach.addListener((source) => { if (!source.sessionId) forget(source.tabId); });
    // Tabs a page opens, and tabs that come back: as early as the browser says so.
    const early = (id) => { if (active() || holds.has(id)) ensure(id).catch(() => {}); };
    chrome.tabs.onCreated.addListener((t) => { if (isWeb(t.pendingUrl || t.url)) early(t.id); });
    chrome.tabs.onUpdated.addListener((id, change, t) => { if (change.status === "loading" && isWeb(t.url || t.pendingUrl)) early(id); });
    chrome.tabs.onRemoved.addListener((id) => { forget(id); if (video?.tab === id) video.on = false; });
  }

  // ---- route
  async function route(c) {
    await loaded;
    if (routes.length >= ROUTES_MAX) return { ok: false, error: `there are ${ROUTES_MAX} rules already: route-remove takes some away` };
    if (c.to !== undefined && !isWeb(c.to)) return { ok: false, error: "to= must be an http or https address" };
    let r;
    try { r = makeRoute(c, "r" + nextRoute); } catch (e) { return { ok: false, error: errText(e) }; }
    nextRoute++;
    routes.push(r);
    await saveRoutes();
    return { ok: true, route: routeRow(r), rules: routes.length, ...missedNote(await sync()) };
  }
  const routeList = async () => { await loaded; return { ok: true, routes: routes.map(routeRow) }; };
  async function routeRemove(id) {
    await loaded;
    const left = id === undefined ? [] : routes.filter((r) => r.id !== String(id));
    if (id !== undefined && left.length === routes.length) return { ok: false, error: `no rule ${id}: route-list shows them` };
    const removed = routes.length - left.length;
    routes = left;
    await saveRoutes();
    await sync();
    return { ok: true, removed, rules: routes.length };
  }

  // ---- Bodies and HAR
  async function bodiesOn(tab) {
    wantBodies = { tab: typeof tab === "number" ? tab : null };
    return missedNote(await sync());
  }
  async function bodiesOff() {
    if (!wantBodies) return;
    await sleep(150); // the last answers are still being read
    wantBodies = null;
    await sync();
  }
  const bodiesClear = () => { bodies = []; bodyBytes = 0; };

  /** The body kept for a recorded request, as capture-get gives it. */
  function bodyOf(record, { max = 20000, file = false } = {}) {
    const b = bodyFor(bodies, record);
    if (!b) return { bodyNote: wantBodies ? "no body was kept for this one (pictures, fonts and media are left out)" : "bodies are kept only after capture-start bodies=true" };
    if (b.data === null) return { bodyBytes: b.size, bodyNote: "not kept: " + b.why };
    if (file) return { bodyBytes: b.size, dataUrl: "data:application/octet-stream;base64," + (b.base64 ? b.data : utf8Base64(b.data)) };
    if (b.base64) return { bodyBytes: b.size, bodyNote: "not text: save it with out=<file>" };
    return { bodyBytes: b.size, body: b.data.slice(0, max), ...(b.data.length > max ? { bodyTruncated: true, bodyNote: `the first ${max} of ${b.data.length} characters: max=<n>, or out=<file> for all of it` } : {}) };
  }

  async function har(filter) {
    const records = await deps.records(filter);
    const text = JSON.stringify(toHar(records, bodies, deps.version));
    return { ok: true, requests: records.length, bodies: records.filter((r) => bodyFor(bodies, r)?.data != null).length, dataUrl: "data:application/json;base64," + utf8Base64(text) };
  }

  // ---- Trace
  async function traceStart(c) {
    trace = { started: Date.now(), tab: typeof c.tab === "number" ? c.tab : null, pictures: c.pictures !== false, bytes: 0, steps: [], requests: [], console: [], cut: "" };
    lastTrace = null;
    return { ok: true, tracing: true, ...(trace.tab !== null ? { tab: trace.tab } : {}), note: "every command from now on is a step; trace-stop out=<file.html> writes them down", ...missedNote(await sync()) };
  }
  const traceOn = () => !!trace;
  /** One command done. `shoot` takes the page's picture, or gives null. */
  async function traceStep({ label, at, ms, ok, error, tab, picture }, shoot) {
    const t = trace;
    if (!t || (t.tab !== null && tab !== t.tab)) return;
    if (t.steps.length >= TRACE_STEPS) { t.cut = `Steps after the first ${TRACE_STEPS} were left out.`; return; }
    const step = { label, at: Math.max(0, at - t.started), ms, ok, ...(error ? { error: String(error).slice(0, 1000) } : {}) };
    t.steps.push(step);
    if (typeof tab !== "number") return;
    const now = await chrome.tabs.get(tab).catch(() => null);
    if (now) Object.assign(step, { tab, title: now.title || "", url: now.url || "" });
    if (picture && t.pictures && isWeb(step.url)) {
      if (t.bytes > TRACE_PICTURES) { t.cut = "Later pictures were left out: the trace was full."; return; }
      const shot = await shoot(tab).catch(() => null);
      if (shot) { step.shot = shot; t.bytes += shot.length; }
    }
  }
  async function traceStop() {
    if (!trace && !lastTrace) return { ok: false, error: "nothing is being traced: trace-start first" };
    if (trace) {
      await sleep(150);
      lastTrace = { started: trace.started, ms: Date.now() - trace.started, steps: trace.steps, requests: trace.requests, console: trace.console, cut: trace.cut };
      trace = null;
      await sync();
    }
    const t = lastTrace;
    return { ok: true, steps: t.steps.length, failed: t.steps.filter((s) => !s.ok).length, requests: t.requests.length, messages: t.console.length, dataUrl: "data:text/html;base64," + utf8Base64(traceHtml(t)) };
  }

  // ---- Video
  const toEncoder = (msg) => chrome.runtime.sendMessage({ type: "agent-video", ...msg });
  async function videoStart(t, c) {
    if (video) return { ok: false, error: `a video of tab ${video.tab} is being made: video-stop out=<file.webm> first` };
    const fps = c.fps === undefined ? 8 : Number(c.fps);
    if (!(fps >= 1 && fps <= 15)) return { ok: false, error: "fps must be 1 to 15" };
    let size = null;
    if (c.viewport !== undefined) {
      const m = /^(\d{3,4})x(\d{3,4})$/i.exec(String(c.viewport));
      if (!m || m[1] < 200 || m[1] > 1920 || m[2] < 200 || m[2] > 1920) return { ok: false, error: "viewport must be WIDTHxHEIGHT, each 200 to 1920, such as 1280x720" };
      size = { width: Number(m[1]), height: Number(m[2]) };
    }
    const v = video = { tab: t.id, on: true, started: 0, fps, view: null, last: "", ms: 0, sent: 0, error: null, loop: null };
    try {
      await deps.touch(t.id);
      await ensure(t.id);
      const m = await send(t.id, "Page.getLayoutMetrics");
      const now = m.cssLayoutViewport || m.layoutViewport;
      if (!size && (deps.noWindow || !(now.clientWidth > 0 && now.clientHeight > 0))) size = { width: 1280, height: 720 };
      if (size) {
        v.view = { ...size, deviceScaleFactor: 1, mobile: false };
        await send(t.id, "Emulation.setDeviceMetricsOverride", v.view);
      }
      // With no window a page thinks nobody looks and draws nothing.
      await send(t.id, "Emulation.setFocusEmulationEnabled", { enabled: true });
      const w = size ? size.width : now.clientWidth;
      const h = size ? size.height : now.clientHeight;
      const k = Math.min(1, 1920 / w);
      v.width = Math.round((w * k) / 2) * 2;
      v.height = Math.round((h * k) / 2) * 2;
      await deps.offscreen();
      let ready = null;
      for (let i = 0; i < 20 && !ready?.ok; i++) {
        ready = await toEncoder({ do: "start", width: v.width, height: v.height }).catch((e) => ({ ok: false, error: errText(e) }));
        if (!ready) ready = { ok: false, error: "the encoder did not answer" };
        if (!ready.ok) await sleep(150);
      }
      if (!ready.ok) throw new Error(ready.error);
    } catch (e) {
      video = null;
      await ensure(t.id).catch(() => {});
      return { ok: false, error: "the video could not start: " + errText(e) };
    }
    v.started = Date.now();
    v.loop = (async () => {
      while (v.on) {
        const at = Date.now();
        if (at - v.started > VIDEO_MS) { v.full = true; v.on = false; break; }
        await frame(v, false);
        await sleep(Math.max(10, 1000 / fps - (Date.now() - at)));
      }
    })();
    return { ok: true, recording: true, tab: t.id, size: `${v.width}x${v.height}`, fps, note: "the tab stays awake while it is filmed (10 minutes at most); video-stop out=<file.webm> ends it" };
  }
  async function frame(v, always) {
    const ms = Date.now() - v.started;
    const shot = await takePicture((method, params) => send(v.tab, method, params, 4000), { format: "jpeg", quality: 75 }).catch(() => null);
    const data = shot ? shot.data : always ? v.last : "";
    // Nothing changed: the picture before it simply stays longer.
    if (!data || (data === v.last && !always)) return;
    v.last = data;
    v.ms = ms;
    const r = await toEncoder({ do: "frame", dataUrl: "data:image/jpeg;base64," + data, ms }).catch((e) => ({ ok: false, error: errText(e) }));
    if (r?.ok) v.sent++;
    else v.error = r?.error || "the encoder did not answer";
  }
  async function videoStop() {
    if (!video) return { ok: false, error: "no video is being made: video-start first" };
    const v = video;
    v.on = false;
    await v.loop;
    await frame(v, true); // the end, so the film is as long as the work was
    const r = await toEncoder({ do: "finish", ms: Date.now() - v.started }).catch((e) => ({ ok: false, error: errText(e) }));
    video = null;
    if (holds.has(v.tab)) returned(v.tab);
    await ensure(v.tab).catch(() => {});
    if (!r?.ok || !v.sent) return { ok: false, error: "the video could not be made: " + (r?.error || v.error || "no pictures were taken") };
    return { ok: true, tab: v.tab, frames: r.frames, ms: v.ms, size: `${v.width}x${v.height}`, ...(v.full ? { note: "it stopped at 10 minutes" } : {}), dataUrl: "data:video/webm;base64," + r.data };
  }

  // ---- Sign-in state
  // A site's localStorage can be reached only from one of its pages. An empty page of our own is
  // given in its place (no request leaves the browser), in a tab that is closed again.
  async function onSites(origins, work) {
    if (!origins.length) return [];
    const t = await chrome.tabs.create({ url: "about:blank", active: false });
    blanks.add(t.id);
    const failed = [];
    try {
      await hold(t.id);
      await send(t.id, "Network.setBypassServiceWorker", { bypass: true }).catch(() => {});
      await send(t.id, "Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
      for (const origin of origins) {
        try {
          await send(t.id, "Page.navigate", { url: origin + "/" });
          const run = async (expression) => {
            const r = await send(t.id, "Runtime.evaluate", { expression, returnByValue: true });
            if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text);
            return r.result.value;
          };
          let here = "";
          for (let i = 0; i < 20 && here !== origin; i++) { here = await run("location.origin").catch(() => ""); if (here !== origin) await sleep(50); }
          if (here !== origin) throw new Error("its page did not open");
          await work(origin, run);
        } catch (e) {
          failed.push({ origin, error: errText(e) });
        }
      }
    } finally {
      await release(t.id);
      blanks.delete(t.id);
      await chrome.tabs.remove(t.id).catch(() => {});
    }
    return failed;
  }
  const originOf = (s) => { try { const u = new URL(String(s)); return isWeb(u.href) ? u.origin : null; } catch { return null; } };

  async function stateSave(c) {
    const domain = c.domain === undefined ? null : String(c.domain).trim();
    const named = String(c.origins || "").split(",").map((s) => s.trim()).filter(Boolean);
    const wrong = named.find((s) => !originOf(s));
    if (wrong) return { ok: false, error: `origins= takes addresses such as https://example.com, not '${wrong.slice(0, 60)}'` };
    const cookies = (await chrome.cookies.getAll({ partitionKey: {} })).filter((k) => !domain || underDomain(k.domain, domain)).map(cookieOut);
    const open = (await chrome.tabs.query({})).map((t) => originOf(t.url)).filter((o) => o && (!domain || underDomain(new URL(o).hostname, domain)));
    const origins = [];
    const failed = await onSites([...new Set([...open, ...named.map(originOf)])], async (origin, run) => {
      const localStorage = JSON.parse(await run("JSON.stringify(Object.keys(localStorage).map((name) => ({ name, value: localStorage.getItem(name) })))"));
      if (localStorage.length) origins.push({ origin, localStorage });
    });
    return {
      ok: true, cookies: cookies.length, origins: origins.length, ...(failed.length ? { failed } : {}),
      note: "this file signs in whoever has it: keep it out of git. It is Playwright's storageState format",
      dataUrl: "data:application/json;base64," + utf8Base64(JSON.stringify({ cookies, origins }, null, 2)),
    };
  }

  async function stateLoad(state) {
    const wrong = stateError(state);
    if (wrong) return { ok: false, error: wrong };
    let set = 0;
    const refused = [];
    for (const k of state.cookies || []) {
      const d = cookieIn(k);
      if (d && (await chrome.cookies.set(d).catch(() => null))) set++;
      else refused.push(String(k?.name || "?").slice(0, 60) + " for " + String(k?.domain || "?").slice(0, 80));
    }
    const store = new Map((state.origins || []).filter((o) => originOf(o?.origin) && Array.isArray(o.localStorage)).map((o) => [originOf(o.origin), o.localStorage.filter((i) => i && typeof i.name === "string")]));
    const failed = await onSites([...store.keys()], (origin, run) => run(`for (const { name, value } of ${JSON.stringify(store.get(origin))}) localStorage.setItem(name, String(value))`));
    return { ok: true, cookies: set, origins: store.size - failed.length, ...(refused.length ? { refused: refused.slice(0, 20), refusedCount: refused.length } : {}), ...(failed.length ? { failed } : {}), note: "reload pages that are already open" };
  }

  return {
    active, ensure, returned, keepAwake: (id) => video?.tab === id || blanks.has(id),
    route, routeList, routeRemove, bodiesOn, bodiesOff, bodiesClear, bodyOf, har,
    traceStart, traceStop, traceStep, traceOn, videoStart, videoStop, stateSave, stateLoad,
  };
}
