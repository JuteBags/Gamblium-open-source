// The Pentest workbench view (owner, Nov 30 2026: "give it its own window, our own interface, not
// the dev-tools menu"). One view, fed by a capture ADAPTER so the same UI serves any source:
//   - the standalone Pentest window (ui/pentest.js) captures with the debugger's Network domain;
//   - a preview/test can feed requests by hand.
// Every detector's output flows into one session Issue store; each screen (Requests, a request's
// Findings, the session Issues list, the exported report) is a projection of it (Fable's review).
// All analysis is in lib.js (tested). Active actions (resend, audit) are gated to the scope file.

import { readJwt, weakSecret } from "../decode.js";
import { listEmptyText, hostOf, b64urlDecode, looksLikeJwt, parseJwt, idHints, headerFindings, cookieFindings, toCurl, requestPairs, secretFindings, leakFindings, collectIssues, mergeIssues, rankedIssues, reportMarkdown, applyVars, endpointKey, FUZZ_PAYLOADS, fuzzTargets, fuzzPlan, fuzzFindings, booleanDiff, setParam, SQLI_TIME_PAYLOADS, timingFinding, unionColumnPlan, unionFindings, sqliVerdict, xssMarker, xssProbeValue, xssFinding, domXssSinks, xssVerdict, REDIRECT_CANARY, openRedirectFinding, corsFinding, csrfFinding, PATH_TRAVERSAL_PAYLOADS, pathTraversalFinding, CMD_PAYLOADS, cmdInjectionFinding, SSTI_PAYLOADS, sstiFinding, SSRF_PAYLOADS, ssrfFinding, injectionVerdict, UPLOAD_PAYLOADS, isFileUpload, setUploadName, uploadFinding, isXmlBody, xxePayloads, xxeFinding, NOSQL_OPS, nosqlInject, nosqlFinding, GRAPHQL_INTROSPECTION, isGraphqlRequest, graphqlFinding, protoInject, protoPollutionFinding, deserPayloads, deserFinding, CACHE_MARKER, CACHE_UNKEYED_HEADERS, cacheFinding, AUTH_RATE_ATTEMPTS, rateLimitFinding, resetTokenFinding } from "./lib.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of [].concat(kids)) if (k != null) n.append(k);
  return n;
};

function midTruncate(s, n = 52) {
  s = String(s);
  if (s.length <= n) return s;
  const head = Math.ceil((n - 1) / 2);
  return s.slice(0, head) + "…" + s.slice(s.length - (n - 1 - head));
}
function hostPathCell(url) {
  const span = el("span");
  try {
    const u = new URL(url);
    const path = (u.pathname === "/" ? "/" : u.pathname) + (u.search ? "?" + u.search.slice(1) : "");
    span.append(el("span", { className: "u-host", textContent: u.hostname }), el("span", { className: "u-path", textContent: midTruncate(path, 46) }));
  } catch {
    span.textContent = midTruncate(url, 52);
  }
  return span;
}
const statusClass = (s) => (!s ? "st-0" : "st-" + String(s)[0]);
const fmtSize = (n) => (n == null ? "" : n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB");
const scopeLabel = { in: "In scope", out: "Out", "?": "Unknown" };

let adapter = null; // the capture source: { onRequest, onNavigated?, getBody(har,cb), origin() }
let entries = [];
let historyVersion = 0; // goes up on Clear: an answer asked for before it is dropped
let selected = null;
let recording = true;
let sourceLost = ""; // why no request can arrive (not attached, the tab closed)
let nextId = 1;
let view = "requests";
let endpointFilter = null; // when set (from the Endpoints view), the list shows only this endpoint
const scopeCache = new Map();
const issueStore = {};
const IDENTITIES_LABEL = "pentest-identities";
let identitiesLocked = ""; // why a kept list could not be opened
let identities = []; // [{ label, fields: { user, pass, cookie, auth } }] — $1, $2, … for resend

async function loadIdentities() {
  // They hold passwords and session cookies: kept sealed for this Windows account by the helper.
  // A list from an older version, stored readable, is sealed here and its readable copy removed.
  try {
    const got = await chrome.storage.local.get({ pentestIdentitiesSealed: null, pentestIdentities: null });
    if (got.pentestIdentitiesSealed) {
      const r = await send({ type: "native", request: { type: "open", label: IDENTITIES_LABEL, sealed: got.pentestIdentitiesSealed } });
      if (!r?.ok) { identitiesLocked = r?.error || "the helper did not answer"; return; }
      identities = JSON.parse(r.text);
    } else if (Array.isArray(got.pentestIdentities) && got.pentestIdentities.length) {
      identities = got.pentestIdentities;
      await saveIdentities();
    }
    if (!Array.isArray(identities)) identities = [];
  } catch { identities = []; }
}
/** "" once kept, or why it was not: then they last only as long as this window. */
async function saveIdentities() {
  const r = await send({ type: "native", request: { type: "seal", label: IDENTITIES_LABEL, text: JSON.stringify(identities) } });
  if (!r?.ok || typeof r.sealed !== "string") return r?.error || "the helper did not answer";
  try {
    await chrome.storage.local.set({ pentestIdentitiesSealed: r.sealed });
    await chrome.storage.local.remove("pentestIdentities");
    identitiesLocked = "";
    return "";
  } catch (e) { return String(e?.message || e); }
}

// A request/response body via the adapter, decoded to text.
function harBody(har) {
  return new Promise((resolve) => {
    try { adapter.getBody(har, (text) => resolve(text || "")); } catch { resolve(""); }
  });
}
// At most this much of each response body is kept, so Edit & resend can still diff a request after
// the page has moved on and the debugger has dropped the live body (the headline BOLA check needs
// the original). Bodies are fetched once here, for the Issues scan, so keeping them costs no fetch.
const KEEP_BODY_MAX = 1_000_000;
async function harvest(rec, version) {
  const body = await harBody(rec.har);
  if (version !== historyVersion) return;
  // The snapshot: the text if it is not huge, else just its length (the diff can still say "changed").
  rec.body = body.length <= KEEP_BODY_MAX ? body : null;
  rec.bodyLen = body.length;
  mergeIssues(issueStore, collectIssues(rec.har, body, rec.id));
  updateIssuesCount();
  if (view === "issues") renderIssues();
}
function updateIssuesCount() {
  const n = Object.keys(issueStore).length;
  const chip = $("issuesCount");
  if (n) { chip.style.display = "inline-block"; chip.textContent = n; }
  else { chip.style.display = "none"; }
}

const send = (msg) => new Promise((res) => chrome.runtime.sendMessage(msg, (r) => res(r || { ok: false, error: chrome.runtime.lastError?.message || "no reply" })));

async function scopeOf(host) {
  if (!host) return "?";
  // The answer being fetched is shared: a page's many requests to one host ask once and all get
  // it (only the first did, the others stayed "Unknown"). A failed ask is not remembered.
  if (!scopeCache.has(host)) {
    scopeCache.set(host, send({ type: "native", request: { type: "scope-check", host } }).then((r) => {
      if (r && r.ok !== false) return r.inScope ? "in" : "out";
      scopeCache.delete(host);
      return "?";
    }));
  }
  return scopeCache.get(host);
}

async function addRequest(har) {
  if (!recording) return;
  const version = historyVersion;
  const rec = { id: nextId++, har, scope: "?", hints: idHints(requestPairs(har)) };
  entries.push(rec);
  if (entries.length > 3000) entries.shift();
  renderSoon();
  rec.scope = await scopeOf(hostOf(har.request?.url || ""));
  if (version !== historyVersion) return;
  renderSoon();
  if (selected === rec.id) showScope(rec); // opened before the answer came
  harvest(rec, version).catch(() => {});
  if (view === "endpoints") renderEndpoints();
  else updateEndpointsCount();
}
// A page loading fires hundreds of requests: the list is drawn once a frame, not twice a request.
let renderWaiting = false;
function renderSoon() {
  if (renderWaiting) return;
  renderWaiting = true;
  requestAnimationFrame(() => { renderWaiting = false; renderList(); });
}
function updateEndpointsCount() {
  const keys = new Set();
  for (const rec of entries) if (!rec.nav) keys.add(endpointKey(rec.har.request?.method, rec.har.request?.url || ""));
  const chip = $("endpointsCount");
  if (keys.size) { chip.style.display = "inline-block"; chip.textContent = keys.size; } else { chip.style.display = "none"; }
}
function onNavigated() {
  if (entries.length && entries[entries.length - 1].nav !== true) entries.push({ id: nextId++, nav: true, url: "" });
  renderList();
}

// ---- the list -------------------------------------------------------------
function passesFilter(rec) {
  if (rec.nav) return true;
  const f = $("filter").value.trim().toLowerCase();
  const url = (rec.har.request?.url || "").toLowerCase();
  if (f && !url.includes(f)) return false;
  const sc = $("scope").value;
  if (sc === "in" && rec.scope !== "in") return false;
  if (sc === "out" && rec.scope !== "out") return false;
  const m = $("method").value;
  if (m && (rec.har.request?.method || "") !== m) return false;
  if (endpointFilter && endpointKey(rec.har.request?.method, rec.har.request?.url || "") !== endpointFilter) return false;
  return true;
}
function renderList() {
  const rows = $("rows");
  rows.replaceChildren();
  let shown = 0;
  for (const rec of entries) {
    if (!passesFilter(rec)) continue;
    if (rec.nav) {
      const tr = el("tr");
      tr.append(el("td", { colSpan: 4, className: "muted m", textContent: "— navigated —", style: "text-align:center;cursor:default" }));
      rows.append(tr);
      continue;
    }
    shown++;
    const req = rec.har.request || {};
    const res = rec.har.response || {};
    const method = req.method || "";
    const status = res.status || 0;
    const tr = el("tr");
    if (selected === rec.id) tr.className = "sel";
    tr.tabIndex = 0;
    tr.append(el("td", {}, el("span", { className: "method " + method, textContent: method })));
    tr.append(el("td", { className: "m num " + statusClass(status), textContent: status || "…" }));
    const urlTd = el("td", { className: "m", title: req.url || "" });
    urlTd.append(hostPathCell(req.url || ""));
    if (rec.hints.length) urlTd.append(el("span", { className: "flag", textContent: "⚠", title: "params that look swappable: " + rec.hints.map((h) => h.name).join(", ") }));
    tr.append(urlTd);
    const cls = rec.scope === "in" ? "badge in" : rec.scope === "out" ? "badge out" : "badge unknown";
    tr.append(el("td", {}, el("span", { className: cls, textContent: scopeLabel[rec.scope] || "Unknown" })));
    const open = () => select(rec.id);
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    rows.append(tr);
  }
  $("listEmpty").style.display = shown ? "none" : "block";
  $("listEmpty").textContent = listEmptyText({ held: entries.some((e) => !e.nav), recording, lost: sourceLost });
  // Opened from the Endpoints view: the list says so, and one click shows everything again.
  const only = $("onlyEndpoint");
  if (only) {
    only.hidden = !endpointFilter;
    only.textContent = endpointFilter ? `Only ${endpointFilter}  ×` : "";
  }
}

// ---- the detail -----------------------------------------------------------
function select(id) {
  selected = id;
  if (view !== "requests") setView("requests");
  renderList();
  const rec = entries.find((e) => e.id === id);
  if (!rec || rec.nav) return;
  $("detailEmpty").style.display = "none";
  $("detailBody").style.display = "block";
  const req = rec.har.request || {};
  const res = rec.har.response || {};
  $("dMethod").textContent = req.method || "";
  $("dMethod").className = "chip " + (req.method || "");
  $("dUrl").replaceChildren(hostPathCell(req.url || ""));
  $("dUrl").onclick = () => navigator.clipboard.writeText(req.url || "").catch(() => {});
  const size = (res.content && res.content.size) || 0;
  const ms = rec.har.time != null ? Math.round(rec.har.time) : null;
  $("dMeta").replaceChildren(
    el("span", { className: "code " + statusClass(res.status), textContent: res.status ? `${res.status}` : "" }),
    document.createTextNode(size ? `  ·  ${fmtSize(size)}` : ""),
    document.createTextNode(ms != null ? `  ·  ${ms} ms` : "")
  );
  showScope(rec);
  showPane("req");
  renderReq(rec);
  renderRes(rec);
  renderFindings(rec);
  renderDecode(rec);
}
function showScope(rec) {
  const state = $("scopeState");
  const host = hostOf(rec.har.request?.url || "");
  if (rec.scope === "in") {
    state.className = "muted";
    state.textContent = "in scope";
    $("resend").disabled = false;
    $("resend").title = "Edit and send this request again";
    raceFuzzEnabled(rec, true);
  } else if (rec.scope === "out") {
    state.className = "";
    state.replaceChildren(el("span", { className: "oos-banner" }, [el("span", { textContent: `⚠ ${host} is out of scope — resend blocked` }), addToScopeBtn(host)]));
    $("resend").disabled = true;
    $("resend").title = `${host} is not in your test scope`;
    raceFuzzEnabled(rec, false);
  } else {
    state.className = "muted";
    state.textContent = "checking scope…";
    $("resend").disabled = true;
    raceFuzzEnabled(rec, false);
  }
}
function raceFuzzEnabled(rec, on) {
  const titles = { race: "Fire many identical requests together to find a race", fuzz: "Try a small safe payload set against one parameter", xss: "Check a parameter for reflected XSS and scan the page for DOM-XSS sinks", checks: "Check this request for open redirect, CORS misconfiguration and CSRF", inject: "Probe one parameter for path traversal, command injection, SSTI and SSRF", upload: "Re-send a captured file upload with dangerous extensions to test the type filter", xxe: "Re-send a captured XML request with an external-entity payload (XXE)", nosql: "Inject NoSQL query operators ($ne/$gt/$regex) into a parameter to test for auth bypass", graphql: "Send a GraphQL introspection query to check whether the full schema is exposed", proto: "Inject a __proto__ key into a JSON body to test for prototype pollution", deser: "Send serialized-object gadgets (Java/PHP/Python markers) to test for insecure deserialization", cache: "Inject an unkeyed header (X-Forwarded-Host) and check whether a poisoned response would be cached", auth: "Check a login for a missing rate limit and a password reset for a weak token" };
  for (const id of ["race", "fuzz", "xss", "checks", "inject", "upload", "xxe", "nosql", "graphql", "proto", "deser", "cache", "auth"]) {
    const b = $(id);
    if (!b) continue;
    b.disabled = !on;
    b.title = on ? titles[id] : `${hostOf(rec.har.request?.url || "")} is not in your test scope`;
  }
}

// ---- Burst / race and guided fuzz (owner, Dec 29 2026) ----------------------
// Both act on the selected request and only when it is in scope. The helper does the scope check
// again on every send, so a host that leaves scope between setup and fire is refused there too.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// The request's headers as the tester would resend them (drop the ones the wire owns).
function resendHeaders(req) {
  return (req.headers || []).filter((h) => !String(h.name).startsWith(":") && !/^(host|content-length|connection)$/i.test(h.name)).map((h) => ({ name: h.name, value: h.value }));
}
function authBanner(host) {
  return el("div", { className: "scope-ok" }, el("span", { textContent: `Authorised targets only — ${host} is in your test scope.` }));
}
function backBtn(rec) {
  const b = el("button", { textContent: "Back" });
  b.addEventListener("click", () => select(rec.id));
  return b;
}

function openRace(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Burst / race (in-scope target)" }), authBanner(host));
  pane.append(el("div", { className: "muted", textContent: "Fires N identical requests released together (last-byte sync) to find a check-then-act race — a single-use code redeemed twice, a double-spend." }));
  const count = el("input", { type: "number", value: "20", min: "1", max: "50", style: "width:80px" });
  const fire = el("button", { className: "primary", textContent: "Fire burst" });
  const result = el("div", { style: "margin-top:10px" });
  pane.append(el("div", { className: "row" }, [el("span", { className: "muted", textContent: "How many:" }), count]), el("div", { className: "row" }, [fire, backBtn(rec)]), result);
  let armed = false;
  fire.addEventListener("click", async () => {
    const n = Math.max(1, Math.min(50, Number(count.value) || 20));
    if (!armed) {
      armed = true;
      fire.className = "danger";
      fire.textContent = `Confirm: fire ${n} REAL ${req.method || "GET"} requests at ${host}`;
      result.replaceChildren(el("div", { className: "muted", textContent: (req.method && req.method !== "GET") ? `A burst of a ${req.method} is ${n} real actions on ${host}.` : "" }));
      setTimeout(() => { if (armed) { armed = false; fire.className = "primary"; fire.textContent = "Fire burst"; } }, 6000);
      return;
    }
    armed = false; fire.className = "primary"; fire.textContent = "Fire burst"; fire.disabled = true;
    result.replaceChildren(el("div", { className: "muted", textContent: `Firing ${n} together…` }));
    const r = await send({ type: "pentest-burst", request: { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "", count: n } });
    fire.disabled = false;
    if (!r || r.ok === false) { result.replaceChildren(el("div", { className: "sendfail", textContent: (r && r.error) || "the burst failed" })); return; }
    renderBurst(result, r);
  });
}

function renderBurst(box, r) {
  const kids = [];
  if (r.status2xx >= 2) kids.push(el("div", { className: "finding", textContent: `${r.status2xx} of ${r.fired} requests succeeded (2xx). A single-use action accepted more than once is a race condition — the sync beat the check-then-act window.` }));
  else kids.push(el("div", { className: "muted", textContent: `${r.status2xx} of ${r.sent} answered requests were 2xx. No multiple-success tell this run — try a few more times, or a tighter target.` }));
  const spread = (r.statusSpread || []).map((s) => `${s.status}×${s.count}`).join("  ·  ");
  kids.push(el("div", { className: "muted", textContent: `Fired ${r.fired}, ${r.sent} answered  ·  ${spread}  ·  arrivals within ${r.spreadMs} ms` }));
  const table = el("table", { className: "kv" });
  table.append(el("tr", {}, [el("th", { textContent: "#" }), el("th", { textContent: "status" }), el("th", { textContent: "ms" }), el("th", { textContent: "bytes" }), el("th", { textContent: "body" })]));
  (r.results || []).slice(0, 50).forEach((x, i) => {
    table.append(el("tr", {}, [
      el("td", { textContent: String(i + 1) }),
      el("td", {}, el("span", { className: "code " + statusClass(x.status || 0), textContent: x.ok === false ? "—" : String(x.status) })),
      el("td", { textContent: x.ms != null ? String(x.ms) : "" }),
      el("td", { textContent: x.bodyLen != null ? fmtSize(x.bodyLen) : "" }),
      el("td", { textContent: x.ok === false ? (x.error || "failed") : String(x.body || "").replace(/\s+/g, " ").slice(0, 80) }),
    ]));
  });
  kids.push(table);
  box.replaceChildren(...kids);
}

function fuzzRow(step, info) {
  const cls = info.sqlError ? "finding bad" : info.error ? "muted" : "";
  const tell = info.error ? info.error : `${info.status}${info.sqlError ? "  · SQL error" : info.bigLen ? `  · ${info.lenDelta > 0 ? "+" : ""}${info.lenDelta} bytes` : ""}`;
  return el("div", { className: "fuzz-row " + cls }, [el("code", { textContent: step.payload }), el("span", { className: "muted", textContent: `  ${step.kind}  ` }), el("span", { textContent: tell })]);
}

function openFuzz(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  const targets = fuzzTargets(base);
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Guided fuzz — one parameter (in-scope target)" }), authBanner(host));
  if (!targets.length) { pane.append(el("div", { className: "muted", textContent: "No query or form parameter to fuzz here. Pick a request with ?name=… or a urlencoded body." }), backBtn(rec)); return; }
  const pick = el("select", {}, targets.map((t, i) => el("option", { value: String(i), textContent: t.label })));
  const rate = el("input", { type: "number", value: "1", min: "1", max: "10", style: "width:70px" });
  const stopOnHit = el("input", { type: "checkbox" });
  stopOnHit.checked = true;
  pane.append(
    el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Parameter:" }), pick]),
    el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Requests per second:" }), rate]),
    el("label", { className: "row" }, [stopOnHit, el("span", { textContent: " Stop at the first SQL error" })]),
    el("div", { className: "muted", textContent: `The quick fuzz tries ${FUZZ_PAYLOADS.length} safe payloads (quote-breakers, comments, boolean pairs) one at a time — nothing time-based, stacked or destructive. "Deepen" adds the slower oracles: a timed sleep and a UNION column-count sweep.` }),
  );
  const run = el("button", { id: "fuzzRun", className: "primary", textContent: "Run fuzz" });
  const deepen = el("button", { id: "fuzzDeepen", textContent: "Deepen: time + UNION", title: "Slower SQLi oracles: a timed sleep, and a UNION column-count sweep. Run the quick fuzz first." });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, deepen, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  let lastQuick = {}; // error/boolean results of the most recent quick run, folded into the deep verdict
  run.addEventListener("click", async () => {
    const loc = targets[Number(pick.value)];
    if (!armed) {
      armed = true; run.className = "danger";
      run.textContent = `Confirm: fuzz ${loc.label} at ${host} — up to ${FUZZ_PAYLOADS.length} real requests`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Run fuzz"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Run fuzz";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Baseline…" }));
    const delay = 1000 / Math.max(1, Math.min(10, Number(rate.value) || 1));
    const baseRes = await send({ type: "pentest-resend", request: base });
    if (!baseRes || baseRes.ok === false) { out.replaceChildren(el("div", { className: "sendfail", textContent: (baseRes && baseRes.error) || "the baseline request failed" })); running = false; run.disabled = false; return; }
    out.replaceChildren(el("div", { className: "muted", textContent: `Baseline ${baseRes.status}, ${fmtSize((baseRes.body || "").length)}. Running…` }));
    const baseline = { status: baseRes.status, bodyLen: (baseRes.body || "").length };
    const plan = fuzzPlan(base, loc);
    let strongHit = null; const byKind = {};
    for (const step of plan) {
      let res = await send({ type: "pentest-resend", request: step.req });
      if (res && (res.status === 429 || res.status === 503)) { await wait(2000); res = await send({ type: "pentest-resend", request: step.req }); }
      if (!res || res.ok === false) { rows.append(fuzzRow(step, { error: (res && res.error) || "failed" })); await wait(delay); continue; }
      const f = fuzzFindings(baseline, res);
      byKind[step.kind] = res;
      rows.append(fuzzRow(step, { status: res.status, lenDelta: f.lenDelta, sqlError: f.sqlError, bigLen: f.bigLen }));
      if (f.strong && !strongHit) strongHit = step;
      if (f.strong && stopOnHit.checked) break;
      await wait(delay);
    }
    const bd = booleanDiff(byKind["bool-true"], byKind["bool-false"]);
    const verdicts = [];
    if (strongHit) verdicts.push(el("div", { className: "finding bad", textContent: `SQL error leaked on ${JSON.stringify(strongHit.payload)} — ${loc.label} reaches a query unescaped. This parameter is injectable.` }));
    if (bd && bd.differ) verdicts.push(el("div", { className: "finding", textContent: `Boolean tell: ' OR '1'='1 returned ${bd.trueLen} bytes, ' AND '1'='2 returned ${bd.falseLen} — the parameter changes the query's logic.` }));
    if (!verdicts.length) verdicts.push(el("div", { className: "muted", textContent: "No SQL error or boolean difference this run — not conclusive. Try another parameter or a manual Edit & resend." }));
    out.replaceChildren(...verdicts);
    lastQuick = { error: { sqlError: !!strongHit }, boolean: bd };
    send({ type: "pentest-log", entry: { action: "fuzz", host, count: plan.length } });
    running = false; run.disabled = false;
  });

  // Deepen: the slower oracles — a timed sleep, then a UNION column-count sweep. Each payload is
  // one scope-gated request; the time payloads wait on purpose, so this is opt-in and confirmed.
  let armed2 = false;
  deepen.addEventListener("click", async () => {
    const loc = targets[Number(pick.value)];
    const UNION_MAX = 10;
    if (!armed2) {
      armed2 = true; deepen.className = "danger";
      deepen.textContent = `Confirm: deep SQLi on ${loc.label} — timed sleeps + up to ${UNION_MAX} UNION probes`;
      setTimeout(() => { if (armed2) { armed2 = false; deepen.className = ""; deepen.textContent = "Deepen: time + UNION"; } }, 6000);
      return;
    }
    armed2 = false; deepen.className = ""; deepen.textContent = "Deepen: time + UNION";
    if (running) return;
    running = true; deepen.disabled = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Baseline…" }));
    const delay = 1000 / Math.max(1, Math.min(10, Number(rate.value) || 1));
    const baseRes = await send({ type: "pentest-resend", request: base });
    if (!baseRes || baseRes.ok === false) { out.replaceChildren(el("div", { className: "sendfail", textContent: (baseRes && baseRes.error) || "the baseline request failed" })); running = false; deepen.disabled = false; run.disabled = false; return; }
    const baseline = { status: baseRes.status, ms: Number(baseRes.ms) || 0 };
    out.replaceChildren(el("div", { className: "muted", textContent: `Baseline ${baseRes.status}, ${baseline.ms} ms. Timing…` }));

    // Time-based: try each dialect; a slow one is confirmed by a second run before it counts.
    let timing = null, timeDb = "";
    for (const p of SQLI_TIME_PAYLOADS) {
      const res = await send({ type: "pentest-resend", request: setParam(base, loc, p.v) });
      if (!res || res.ok === false) { rows.append(fuzzRow({ payload: p.v, kind: `time · ${p.db}` }, { error: (res && res.error) || "failed" })); await wait(delay); continue; }
      const t = timingFinding(baseline, res);
      rows.append(fuzzRow({ payload: p.v, kind: `time · ${p.db}` }, { status: res.status, lenDelta: t.delta, bigLen: t.slow }));
      if (t.slow) {
        const again = await send({ type: "pentest-resend", request: setParam(base, loc, p.v) });
        if (again && again.ok !== false && timingFinding(baseline, again).slow) { timing = timingFinding(baseline, again); timeDb = p.db; break; }
        rows.append(el("div", { className: "fuzz-row muted" }, [el("span", { textContent: "  (first delay did not repeat — ignored as jitter)" })]));
      }
      await wait(delay);
    }

    // UNION column-count: grow NULLs until the query balances (error → clean 200).
    out.append(el("div", { className: "muted", textContent: "UNION column count…" }));
    const uRows = [];
    for (const step of unionColumnPlan(base, loc, UNION_MAX)) {
      let res = await send({ type: "pentest-resend", request: step.req });
      if (res && (res.status === 429 || res.status === 503)) { await wait(2000); res = await send({ type: "pentest-resend", request: step.req }); }
      if (!res || res.ok === false) { rows.append(fuzzRow({ payload: step.payload, kind: `union · ${step.columns}` }, { error: (res && res.error) || "failed" })); await wait(delay); continue; }
      uRows.push({ columns: step.columns, status: res.status, body: res.body || "" });
      const sqlErr = leakFindings(res.body || "").some((f) => f.kind === "SQL error");
      rows.append(fuzzRow({ payload: step.payload, kind: `union · ${step.columns} col` }, { status: res.status, sqlError: sqlErr, lenDelta: 0 }));
      if (unionFindings(uRows).found) break;
      await wait(delay);
    }
    const union = unionFindings(uRows);

    const verdict = sqliVerdict({ error: lastQuick.error, boolean: lastQuick.boolean, timing, union });
    const lines = [];
    if (timing) lines.push(el("div", { className: "finding bad", textContent: `Time-based SQLi (${timeDb}): a sleep payload delayed the response by ${timing.delta} ms (baseline ${timing.baseMs} ms → ${timing.ms} ms), confirmed twice.` }));
    if (union.found) lines.push(el("div", { className: "finding bad", textContent: `UNION-based SQLi: the query balances at ${union.columns} columns — a UNION injection point.` }));
    lines.push(el("div", { className: verdict.injectable ? (timing || union.found ? "finding bad" : "finding") : "muted", textContent: verdict.injectable ? `Verdict — ${verdict.label}` : "No time-based delay and no UNION column count this run. Not conclusive; run the quick fuzz too, or try another parameter." }));
    out.replaceChildren(...lines);
    send({ type: "pentest-log", entry: { action: "fuzz-deep", host, count: uRows.length + SQLI_TIME_PAYLOADS.length } });
    running = false; deepen.disabled = false; run.disabled = false;
  });
}

// XSS: one reflected probe against a chosen parameter (did the break-out survive unescaped?), plus a
// static DOM-sink scan of the response body. One scope-gated send; the DOM scan sends nothing.
function openXss(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  const targets = fuzzTargets(base);
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "XSS — reflected probe + DOM-sink scan (in-scope target)" }), authBanner(host));
  let pick = null;
  if (targets.length) {
    pick = el("select", {}, targets.map((t, i) => el("option", { value: String(i), textContent: t.label })));
    pane.append(el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Parameter:" }), pick]));
  } else {
    pane.append(el("div", { className: "muted", textContent: "No query or form parameter here — only the DOM-sink scan of the page runs." }));
  }
  const names = () => (targets.length ? "Probe for reflected XSS" : "Scan for DOM sinks");
  const probeBtn = el("button", { id: "xssProbe", className: "primary", textContent: names() });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [probeBtn, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  probeBtn.addEventListener("click", async () => {
    if (!armed) {
      armed = true; probeBtn.className = "danger";
      probeBtn.textContent = targets.length ? `Confirm: send one XSS probe to ${host}` : `Scan the page at ${host} for DOM sinks`;
      setTimeout(() => { if (armed) { armed = false; probeBtn.className = "primary"; probeBtn.textContent = names(); } }, 6000);
      return;
    }
    armed = false; probeBtn.className = "primary"; probeBtn.textContent = names();
    if (running) return;
    running = true; probeBtn.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Baseline…" }));
    const baseRes = await send({ type: "pentest-resend", request: base });
    if (!baseRes || baseRes.ok === false) { out.replaceChildren(el("div", { className: "sendfail", textContent: (baseRes && baseRes.error) || "the baseline request failed" })); running = false; probeBtn.disabled = false; return; }
    const dom = domXssSinks(baseRes.body || "");
    let reflected = null;
    if (pick) {
      const loc = targets[Number(pick.value)];
      const marker = xssMarker();
      const probe = xssProbeValue(marker);
      const res = await send({ type: "pentest-resend", request: setParam(base, loc, probe) });
      if (res && res.ok !== false) {
        reflected = xssFinding(res.body || "", marker);
        const tell = reflected.dangerous ? "  · broke out" : reflected.reflected ? "  · reflected, encoded" : "  · not reflected";
        rows.append(el("div", { className: "fuzz-row " + (reflected.dangerous ? "finding bad" : "") }, [el("code", { textContent: probe }), el("span", { className: "muted", textContent: `  xss · ${loc.label}  ` }), el("span", { textContent: `${res.status}${tell}` })]));
      } else {
        rows.append(el("div", { className: "fuzz-row muted" }, [el("code", { textContent: probe }), el("span", { textContent: `  ${(res && res.error) || "failed"}` })]));
      }
    }
    const verdict = xssVerdict({ reflected, dom });
    const lines = [];
    if (reflected && reflected.dangerous) lines.push(el("div", { className: "finding bad", textContent: `Reflected XSS: the probe came back unescaped in a ${reflected.context} context (${reflected.broke.join("+")} survived) — this parameter is injectable.` }));
    else if (reflected && reflected.reflected) lines.push(el("div", { className: "muted", textContent: "The parameter is reflected, but the dangerous characters came back encoded — not injectable here." }));
    for (const d of dom) lines.push(el("div", { className: "finding", textContent: `DOM-XSS sink: ${d.source} flows to ${d.sink} in a page script — ${d.snippet}` }));
    lines.push(el("div", { className: verdict.vulnerable ? (reflected && reflected.dangerous ? "finding bad" : "finding") : "muted", textContent: verdict.vulnerable ? `Verdict — ${verdict.label}` : "No reflected break-out and no DOM source→sink this run. Not conclusive; try another parameter, or check stored XSS by hand." }));
    out.replaceChildren(...lines);
    send({ type: "pentest-log", entry: { action: "xss", host, count: pick ? 1 : 0 } });
    running = false; probeBtn.disabled = false;
  });

  // Stored XSS: submit the probe through the chosen parameter, then GET a view URL and check whether
  // the marker is rendered unescaped THERE (source endpoint and sink endpoint differ). Needs a param.
  if (pick) {
    const renderUrl = el("input", { id: "xssViewUrl", type: "text", value: req.url || "", style: "width:min(520px,90%)" });
    const storedBtn = el("button", { id: "xssStored", textContent: "Stored: submit probe, then re-fetch" });
    const storedOut = el("div", { style: "margin-top:8px" });
    pane.append(
      el("h4", { textContent: "Stored XSS — submit, then re-fetch a view", style: "margin-top:16px" }),
      el("div", { className: "muted", textContent: "Injects the probe into the parameter above, sends this request, then GETs the view URL and checks whether the marker is rendered unescaped there. The view URL must also be in scope." }),
      el("div", { className: "row" }, [el("span", { className: "muted", textContent: "View URL:" }), renderUrl]),
      el("div", { className: "row" }, [storedBtn]),
      storedOut,
    );
    const resetS = () => { storedBtn.className = ""; storedBtn.textContent = "Stored: submit probe, then re-fetch"; };
    let armedS = false;
    storedBtn.addEventListener("click", async () => {
      const loc = targets[Number(pick.value)];
      if (!armedS) {
        armedS = true; storedBtn.className = "danger";
        storedBtn.textContent = `Confirm: submit a probe to ${host} (a stored write) and re-fetch`;
        setTimeout(() => { if (armedS) { armedS = false; resetS(); } }, 6000);
        return;
      }
      armedS = false; resetS();
      if (running) return;
      running = true; storedBtn.disabled = true; probeBtn.disabled = true;
      storedOut.replaceChildren(el("div", { className: "muted", textContent: "Submitting…" }));
      const marker = xssMarker();
      const probe = xssProbeValue(marker);
      const submit = await send({ type: "pentest-resend", request: setParam(base, loc, probe) });
      if (!submit || submit.ok === false) { storedOut.replaceChildren(el("div", { className: "sendfail", textContent: (submit && submit.error) || "the submit failed" })); running = false; storedBtn.disabled = false; probeBtn.disabled = false; return; }
      storedOut.replaceChildren(el("div", { className: "muted", textContent: `Submitted (${submit.status}). Re-fetching the view…` }));
      const view = await send({ type: "pentest-resend", request: { url: renderUrl.value || req.url, method: "GET", headers: resendHeaders(req), body: "" } });
      if (!view || view.ok === false) { storedOut.replaceChildren(el("div", { className: "sendfail", textContent: (view && view.error) || "the view fetch failed (is the view URL in scope?)" })); running = false; storedBtn.disabled = false; probeBtn.disabled = false; return; }
      const stored = xssFinding(view.body || "", marker);
      const lines = [];
      if (stored.dangerous) {
        lines.push(el("div", { className: "finding bad", textContent: `Stored XSS: the probe is rendered unescaped by the view (${stored.context} context; ${stored.broke.join("+")} survived) — stored input reaches the page as live markup.` }));
        lines.push(el("div", { className: "finding bad", textContent: `Verdict — ${xssVerdict({ stored }).label}` }));
      } else if (stored.reflected) {
        lines.push(el("div", { className: "muted", textContent: "The marker is stored and shown, but encoded on the way out — not stored XSS here." }));
      } else {
        lines.push(el("div", { className: "muted", textContent: "The marker was not found in the view response — wrong view URL, or the store did not keep it." }));
      }
      storedOut.replaceChildren(...lines);
      send({ type: "pentest-log", entry: { action: "xss-stored", host, count: 2 } });
      running = false; storedBtn.disabled = false; probeBtn.disabled = false;
    });
  }
}

// Checks: open redirect (probe params with a canary), CORS (one foreign-Origin re-send), and CSRF
// (a static read of the request). Each send is scope-gated and arm-to-confirm.
function openChecks(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  const targets = fuzzTargets(base);
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Checks — open redirect · CORS · CSRF (in-scope target)" }), authBanner(host));

  // CSRF — a static read of the captured request (no send).
  const csrf = csrfFinding(base);
  const csrfText = csrf.dangerous
    ? `CSRF: this ${base.method} changes state, carries a cookie, and has no anti-CSRF token${csrf.sameSiteMissing === null ? " (confirm the session cookie's SameSite) " : " and the session cookie has no SameSite"} — likely forgeable.`
    : csrf.stateChanging
      ? `CSRF: ${csrf.hasToken ? "an anti-CSRF token is present" : !csrf.hasCookie ? "not cookie-authenticated" : "looks protected"} — no obvious CSRF.`
      : "CSRF: not a state-changing request (GET/HEAD).";
  pane.append(el("h4", { textContent: "CSRF", style: "margin-top:12px" }), el("div", { id: "csrfOut", className: "fuzz-row " + (csrf.dangerous ? "finding" : "muted") }, [el("span", { textContent: csrfText })]));

  // CORS — one re-send with a foreign Origin.
  const corsBtn = el("button", { id: "corsBtn", textContent: "Test CORS (foreign Origin)" });
  const corsOut = el("div", { className: "fuzz-row muted" });
  pane.append(el("h4", { textContent: "CORS", style: "margin-top:12px" }), el("div", { className: "row" }, [corsBtn]), corsOut);

  // Open redirect — probe each parameter with the canary host.
  const redirBtn = el("button", { id: "redirBtn", textContent: targets.length ? "Test open redirect (probe params)" : "No parameter to redirect", disabled: !targets.length });
  const redirOut = el("div", { className: "fuzz-row muted" });
  pane.append(el("h4", { textContent: "Open redirect", style: "margin-top:12px" }), el("div", { className: "row" }, [redirBtn, backBtn(rec)]), redirOut);

  let running = false, armedC = false, armedR = false;
  corsBtn.addEventListener("click", async () => {
    if (!armedC) {
      armedC = true; corsBtn.className = "danger"; corsBtn.textContent = `Confirm: one request to ${host} with Origin evil.example`;
      setTimeout(() => { if (armedC) { armedC = false; corsBtn.className = ""; corsBtn.textContent = "Test CORS (foreign Origin)"; } }, 6000);
      return;
    }
    armedC = false; corsBtn.className = ""; corsBtn.textContent = "Test CORS (foreign Origin)";
    if (running) return;
    running = true; corsBtn.disabled = true; corsOut.textContent = "Sending…";
    const origin = "https://evil.example";
    const r = { ...base, headers: [...base.headers.filter((h) => h.name.toLowerCase() !== "origin"), { name: "Origin", value: origin }] };
    const res = await send({ type: "pentest-resend", request: r });
    if (!res || res.ok === false) { corsOut.className = "fuzz-row sendfail"; corsOut.textContent = (res && res.error) || "failed"; running = false; corsBtn.disabled = false; return; }
    const c = corsFinding(res.headers, origin);
    corsOut.className = "fuzz-row " + (c.dangerous ? "finding bad" : "muted");
    corsOut.textContent = c.dangerous
      ? `CORS misconfiguration: the server reflected Origin ${origin} in Access-Control-Allow-Origin AND set Allow-Credentials: true — any site could read this origin's authenticated responses.`
      : c.wildcard ? "CORS: Access-Control-Allow-Origin: * — credentials can't be read this way; informational."
        : c.reflectsOrigin ? "CORS: the Origin is reflected but Allow-Credentials is not set — low risk."
          : `CORS: Access-Control-Allow-Origin = ${c.acao || "(none)"} — the foreign Origin was not reflected.`;
    send({ type: "pentest-log", entry: { action: "cors", host } });
    running = false; corsBtn.disabled = false;
  });

  redirBtn.addEventListener("click", async () => {
    if (!targets.length) return;
    if (!armedR) {
      armedR = true; redirBtn.className = "danger"; redirBtn.textContent = `Confirm: probe ${targets.length} parameter(s) at ${host}`;
      setTimeout(() => { if (armedR) { armedR = false; redirBtn.className = ""; redirBtn.textContent = "Test open redirect (probe params)"; } }, 6000);
      return;
    }
    armedR = false; redirBtn.className = ""; redirBtn.textContent = "Test open redirect (probe params)";
    if (running) return;
    running = true; redirBtn.disabled = true; redirOut.textContent = "Probing…";
    let hit = null;
    for (const loc of targets) {
      const res = await send({ type: "pentest-resend", request: setParam(base, loc, `https://${REDIRECT_CANARY}/`) });
      if (res && res.ok !== false) {
        const f = openRedirectFinding(res);
        if (f.dangerous) { hit = { loc, f }; break; }
      }
      await wait(300);
    }
    redirOut.className = "fuzz-row " + (hit ? "finding bad" : "muted");
    redirOut.textContent = hit
      ? `Open redirect: parameter ${hit.loc.label} controls the redirect target — Location: ${hit.f.location} points off-site. Phishing / token-leak risk.`
      : "No parameter sent the redirect off-site this run.";
    send({ type: "pentest-log", entry: { action: "open-redirect", host, count: targets.length } });
    running = false; redirBtn.disabled = false;
  });
}

// Inject: probe one parameter for path traversal, command injection, SSTI and SSRF. Each payload is
// one scope-gated send; the run stops at the first hit per category. Arm-to-confirm (aggressive).
function openInject(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  const targets = fuzzTargets(base);
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Inject — path traversal · command · SSTI · SSRF (in-scope target)" }), authBanner(host));
  if (!targets.length) { pane.append(el("div", { className: "muted", textContent: "No query or form parameter to probe here. Pick a request with ?name=… or a urlencoded body." }), backBtn(rec)); return; }
  const pick = el("select", {}, targets.map((t, i) => el("option", { value: String(i), textContent: t.label })));
  const rate = el("input", { type: "number", value: "2", min: "1", max: "10", style: "width:70px" });
  pane.append(
    el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Parameter:" }), pick]),
    el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Requests per second:" }), rate]),
    el("div", { className: "muted", textContent: `Tries ${PATH_TRAVERSAL_PAYLOADS.length + CMD_PAYLOADS.length + SSTI_PAYLOADS.length + SSRF_PAYLOADS.length} payloads across four categories, one at a time, stopping each category at its first hit. Aggressive — scope-gated to in-scope targets only.` }),
  );
  const run = el("button", { id: "injectRun", className: "primary", textContent: "Run injection probes" });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    const loc = targets[Number(pick.value)];
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: inject probes into ${loc.label} at ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Run injection probes"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Run injection probes";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Running…" }));
    const delay = 1000 / Math.max(1, Math.min(10, Number(rate.value) || 2));
    const row = (payload, cat, status, hit) => rows.append(el("div", { className: "fuzz-row " + (hit ? "finding bad" : "") }, [el("code", { textContent: payload }), el("span", { className: "muted", textContent: `  ${cat}  ` }), el("span", { textContent: `${status}${hit ? "  · HIT" : ""}` })]));
    const runSet = async (cat, payloads, detect) => {
      for (const p of payloads) {
        const value = typeof p === "string" ? p : p.v;
        const res = await send({ type: "pentest-resend", request: setParam(base, loc, value) });
        if (!res || res.ok === false) { row(value, cat, (res && res.error) || "failed"); await wait(delay); continue; }
        const f = detect(res, p);
        row(value, cat, res.status, f.hit);
        if (f.hit) return f;
        await wait(delay);
      }
      return null;
    };
    const path = await runSet("path", PATH_TRAVERSAL_PAYLOADS, (res) => pathTraversalFinding(res.body || ""));
    const cmd = await runSet("cmd", CMD_PAYLOADS, (res) => cmdInjectionFinding(res.body || ""));
    const ssti = await runSet("ssti", SSTI_PAYLOADS, (res, p) => sstiFinding(res.body || "", p.v, p.want));
    const ssrf = await runSet("ssrf", SSRF_PAYLOADS, (res) => ssrfFinding(res.body || ""));
    const verdict = injectionVerdict({ path, cmd, ssti, ssrf });
    const lines = [];
    if (path) lines.push(el("div", { className: "finding bad", textContent: `Path traversal: ${loc.label} reaches the filesystem — ${path.evidence}.` }));
    if (cmd) lines.push(el("div", { className: "finding bad", textContent: `Command injection: ${loc.label} reaches a shell — ${cmd.evidence}.` }));
    if (ssti) lines.push(el("div", { className: "finding bad", textContent: `SSTI: ${loc.label} is evaluated by the template engine (1234×5678 came back as 7006652).` }));
    if (ssrf) lines.push(el("div", { className: "finding bad", textContent: `SSRF: ${loc.label} made the server fetch an internal address — ${ssrf.evidence}.` }));
    lines.push(el("div", { className: verdict.vulnerable ? "finding bad" : "muted", textContent: verdict.vulnerable ? `Verdict — ${verdict.label}` : "No path/command/SSTI/SSRF tell on this parameter this run. Try another parameter." }));
    out.replaceChildren(...lines);
    send({ type: "pentest-log", entry: { action: "inject", host, count: PATH_TRAVERSAL_PAYLOADS.length + CMD_PAYLOADS.length + SSTI_PAYLOADS.length + SSRF_PAYLOADS.length } });
    running = false; run.disabled = false;
  });
}

// File upload: re-send a captured multipart upload with each dangerous filename/type, keeping the
// original file's bytes (so nothing executable is planted — this only tests the app's type filter).
function openUpload(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "File upload — dangerous-type matrix (in-scope target)" }), authBanner(host));
  if (!isFileUpload({ headers: base.headers, body: base.body })) {
    pane.append(el("div", { className: "muted", textContent: 'This request is not a multipart file upload (no filename="…" part). Capture an upload and try again.' }), backBtn(rec));
    return;
  }
  pane.append(el("div", { className: "muted", textContent: `Re-sends the upload ${UPLOAD_PAYLOADS.length} times with a dangerous filename/extension — keeping your original file's bytes, so nothing executable is planted; this only tests the app's type filter.` }));
  const run = el("button", { id: "uploadRun", className: "primary", textContent: "Run type matrix" });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: ${UPLOAD_PAYLOADS.length} uploads to ${host} (writes)`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Run type matrix"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Run type matrix";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Running…" }));
    const accepted = [];
    for (const p of UPLOAD_PAYLOADS) {
      const res = await send({ type: "pentest-resend", request: { ...base, body: setUploadName(base.body, p.name, p.type) } });
      if (!res || res.ok === false) { rows.append(el("div", { className: "fuzz-row muted" }, [el("code", { textContent: p.name }), el("span", { textContent: `  ${(res && res.error) || "failed"}` })])); await wait(400); continue; }
      const f = uploadFinding(res);
      const tell = f.strong ? "  · accepted by the server" : f.accepted ? "  · possibly accepted" : "  · rejected";
      rows.append(el("div", { className: "fuzz-row " + (f.strong ? "finding bad" : f.accepted ? "finding" : "muted") }, [el("code", { textContent: p.name }), el("span", { className: "muted", textContent: `  ${p.note} · ${res.status}` }), el("span", { textContent: tell })]));
      if (f.dangerous) accepted.push({ p, f });
      await wait(400);
    }
    const strong = accepted.filter((a) => a.f.strong);
    const lines = [];
    if (strong.length) lines.push(el("div", { className: "finding bad", textContent: `Dangerous file upload: the app accepted ${strong.map((a) => a.p.name).join(", ")} — an executable or active type got through the filter. The server said it took the file; nothing was fetched back or run.` }));
    else if (accepted.length) lines.push(el("div", { className: "finding", textContent: `Possible dangerous upload: ${accepted.map((a) => a.p.name).join(", ")} returned success with no visible rejection — verify the stored file is reachable and served as its type.` }));
    else lines.push(el("div", { className: "muted", textContent: "Every dangerous type was rejected this run — the upload filter looks sound." }));
    out.replaceChildren(...lines);
    send({ type: "pentest-log", entry: { action: "upload-matrix", host, count: UPLOAD_PAYLOADS.length } });
    running = false; run.disabled = false;
  });
}

// XXE: re-send a captured XML request as a document declaring an external file entity, and flag the
// response if the file's contents come back. A read only; one scope-gated send per payload.
function openXxe(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "XXE — XML external-entity probe (in-scope target)" }), authBanner(host));
  if (!isXmlBody({ headers: base.headers, body: base.body })) {
    pane.append(el("div", { className: "muted", textContent: "This request has no XML body. XXE applies to requests that POST XML (Content-Type …/xml, or a body that starts with <?xml / <element>)." }), backBtn(rec));
    return;
  }
  pane.append(el("div", { className: "muted", textContent: "Re-sends this request as an XML document declaring an external entity that reads a local file (file:///etc/passwd, win.ini). In-band read only — a blind/OOB variant needs your own http listener (use Edit & resend)." }));
  const run = el("button", { id: "xxeRun", className: "primary", textContent: "Run XXE probes" });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: send XXE payloads to ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Run XXE probes"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Run XXE probes";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Running…" }));
    let hit = null;
    for (const p of xxePayloads()) {
      const res = await send({ type: "pentest-resend", request: { ...base, body: p.body } });
      if (!res || res.ok === false) { rows.append(el("div", { className: "fuzz-row muted" }, [el("code", { textContent: p.note }), el("span", { textContent: `  ${(res && res.error) || "failed"}` })])); await wait(400); continue; }
      const f = xxeFinding(res.body || "");
      rows.append(el("div", { className: "fuzz-row " + (f.dangerous ? "finding" : "") }, [el("code", { textContent: p.note }), el("span", { className: "muted", textContent: `  ${res.status}` }), el("span", { textContent: f.dangerous ? "  · RESOLVED" : "  · no entity resolved" })]));
      if (f.dangerous) { hit = { p, f }; break; }
      await wait(400);
    }
    out.replaceChildren(el("div", { className: hit ? "finding" : "muted", textContent: hit ? `XXE: the parser resolved an external entity and returned ${hit.f.evidence} (${hit.p.note}) — this endpoint reads local files via XML.` : "No external entity resolved this run. The parser may block entities, or need a blind/OOB payload (Edit & resend with your own listener)." }));
    send({ type: "pentest-log", entry: { action: "xxe", host, count: xxePayloads().length } });
    running = false; run.disabled = false;
  });
}

// The parameters a NoSQL probe can target: query + urlencoded-body keys, plus top-level JSON keys.
function nosqlTargets(base) {
  const t = fuzzTargets(base);
  const ctype = (base.headers || []).find((h) => /^content-type$/i.test(h.name))?.value || "";
  if (/json/i.test(ctype)) {
    try { for (const k of Object.keys(JSON.parse(base.body || "{}"))) t.push({ where: "body", name: k, label: `json · ${k}` }); } catch { /* not JSON */ }
  }
  return t;
}
// The request with one parameter set to a plain value (the failing baseline), JSON-aware.
function nosqlPlain(base, loc, value) {
  const ctype = (base.headers || []).find((h) => /^content-type$/i.test(h.name))?.value || "";
  if (/json/i.test(ctype) && loc.where === "body") {
    try { const o = JSON.parse(base.body || "{}"); o[loc.name] = value; return { ...base, body: JSON.stringify(o) }; } catch { /* fall through */ }
  }
  return setParam(base, loc, value);
}

// NoSQL injection: turn a parameter into a query operator ($ne/$gt/$regex) and see whether the app
// authenticates or returns data where the same request with a plain junk value does not.
function openNosql(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  const targets = nosqlTargets(base);
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "NoSQL injection — query-operator probe (in-scope target)" }), authBanner(host));
  if (!targets.length) { pane.append(el("div", { className: "muted", textContent: "No query, form or JSON parameter to probe here. Capture an auth/search request with parameters." }), backBtn(rec)); return; }
  const pick = el("select", {}, targets.map((t, i) => el("option", { value: String(i), textContent: t.label })));
  pane.append(
    el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Parameter:" }), pick]),
    el("div", { className: "muted", textContent: "Sets the parameter to a junk value as a baseline, then injects $ne / $gt / $regex operators; flags a flip from failure to an authenticated/data response." }),
  );
  const run = el("button", { id: "nosqlRun", className: "primary", textContent: "Run NoSQL probes" });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    const loc = targets[Number(pick.value)];
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: inject operators into ${loc.label} at ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Run NoSQL probes"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Run NoSQL probes";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Baseline…" }));
    const baseRes = await send({ type: "pentest-resend", request: nosqlPlain(base, loc, "gxNoSuchValue987") });
    if (!baseRes || baseRes.ok === false) { out.replaceChildren(el("div", { className: "sendfail", textContent: (baseRes && baseRes.error) || "the baseline request failed" })); running = false; run.disabled = false; return; }
    const baseline = { status: baseRes.status, body: baseRes.body || "" };
    out.replaceChildren(el("div", { className: "muted", textContent: `Baseline ${baseline.status} with a junk value. Injecting operators…` }));
    let hit = null;
    for (const o of NOSQL_OPS) {
      const res = await send({ type: "pentest-resend", request: nosqlInject(base, loc, o.op, o.value) });
      if (!res || res.ok === false) { rows.append(el("div", { className: "fuzz-row muted" }, [el("code", { textContent: `${loc.name}[${o.op}]` }), el("span", { textContent: `  ${(res && res.error) || "failed"}` })])); await wait(400); continue; }
      const f = nosqlFinding(baseline, res);
      rows.append(el("div", { className: "fuzz-row " + (f.dangerous ? "finding" : "") }, [el("code", { textContent: `${loc.name}[${o.op}]` }), el("span", { className: "muted", textContent: `  ${baseline.status}→${res.status}` }), el("span", { textContent: f.dangerous ? "  · BYPASSED" : "  · no change" })]));
      if (f.dangerous) { hit = { o, f }; break; }
      await wait(400);
    }
    out.replaceChildren(el("div", { className: hit ? "finding" : "muted", textContent: hit ? `NoSQL injection: ${loc.label} accepted a query operator (${hit.o.op}) and the app authenticated/returned data without a valid value (status ${hit.f.status[0]}→${hit.f.status[1]}).` : "No operator flipped the response this run. The parameter may be coerced to a string, or not reach a NoSQL query." }));
    send({ type: "pentest-log", entry: { action: "nosql", host, count: NOSQL_OPS.length } });
    running = false; run.disabled = false;
  });
}

// GraphQL: send an introspection query and flag a server that returns its full schema (introspection
// left enabled in production). One scope-gated send; a read only.
function openGraphql(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "GraphQL — introspection probe (in-scope target)" }), authBanner(host));
  if (!isGraphqlRequest({ url: base.url, body: base.body })) {
    pane.append(el("div", { className: "muted", textContent: "This doesn't look like a GraphQL endpoint (no /graphql path and no JSON body with a \"query\"). Capture a GraphQL request and try again." }), backBtn(rec));
    return;
  }
  pane.append(el("div", { className: "muted", textContent: "Sends an introspection query (POST, application/json) and checks whether the server returns its full schema. A read only." }));
  const run = el("button", { id: "graphqlRun", className: "primary", textContent: "Check introspection" });
  const out = el("div", { style: "margin-top:10px" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: send one introspection query to ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Check introspection"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Check introspection";
    if (running) return;
    running = true; run.disabled = true;
    out.replaceChildren(el("div", { className: "muted", textContent: "Sending…" }));
    const headers = base.headers.filter((h) => h.name.toLowerCase() !== "content-type").concat([{ name: "Content-Type", value: "application/json" }]);
    const res = await send({ type: "pentest-resend", request: { url: base.url, method: "POST", headers, body: GRAPHQL_INTROSPECTION } });
    if (!res || res.ok === false) { out.replaceChildren(el("div", { className: "sendfail", textContent: (res && res.error) || "the request failed" })); running = false; run.disabled = false; return; }
    const f = graphqlFinding(res);
    out.replaceChildren(el("div", { className: f.dangerous ? "finding" : "muted", textContent: f.dangerous ? `GraphQL introspection is ENABLED (${res.status}) — the server returned its full schema (types, queries, mutations) to an unauthenticated query. Disable introspection in production.` : `No schema returned (${res.status}). Introspection looks disabled, or this is not a GraphQL endpoint.` }));
    send({ type: "pentest-log", entry: { action: "graphql", host, count: 1 } });
    running = false; run.disabled = false;
  });
}

// Prototype pollution: inject a __proto__ key into a JSON body and flag a server that merges it.
function openProto(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Prototype pollution — __proto__ merge probe (in-scope target)" }), authBanner(host));
  if (!/^\s*\{/.test(base.body || "")) {
    pane.append(el("div", { className: "muted", textContent: "This request has no JSON object body. Prototype pollution applies to endpoints that merge a JSON body (a profile/settings update). Capture one and try again." }), backBtn(rec));
    return;
  }
  pane.append(el("div", { className: "muted", textContent: "Re-sends the request with a __proto__ key added to the JSON body (your other fields kept) and flags a server that merges it. The payload only sets a marker property." }));
  const run = el("button", { id: "protoRun", className: "primary", textContent: "Inject __proto__" });
  const out = el("div", { style: "margin-top:10px" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: send a __proto__ payload to ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Inject __proto__"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Inject __proto__";
    if (running) return;
    running = true; run.disabled = true;
    out.replaceChildren(el("div", { className: "muted", textContent: "Sending…" }));
    const headers = base.headers.filter((h) => h.name.toLowerCase() !== "content-type").concat([{ name: "Content-Type", value: "application/json" }]);
    const res = await send({ type: "pentest-resend", request: { url: base.url, method: base.method === "GET" ? "POST" : base.method, headers, body: protoInject(base.body) } });
    if (!res || res.ok === false) { out.replaceChildren(el("div", { className: "sendfail", textContent: (res && res.error) || "the request failed" })); running = false; run.disabled = false; return; }
    const f = protoPollutionFinding(res);
    out.replaceChildren(el("div", { className: f.dangerous ? "finding" : "muted", textContent: f.dangerous ? `Prototype pollution (${res.status}): the server merged an attacker-controlled __proto__ key — this can grant admin, bypass checks, or reach RCE via a gadget. Reject __proto__ / constructor / prototype keys.` : `No pollution tell (${res.status}). The server appears to drop or reject __proto__ keys.` }));
    send({ type: "pentest-log", entry: { action: "proto-pollution", host, count: 1 } });
    running = false; run.disabled = false;
  });
}

// Insecure deserialization: send base64 gadget-marker blobs and flag a server that instantiates them.
// The markers are benign objects (no gadget chain, no command) — detection, not exploitation.
function openDeser(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Insecure deserialization — gadget-marker probe (in-scope target)" }), authBanner(host));
  pane.append(el("div", { className: "muted", textContent: "Re-sends the request with each of a few base64 serialized-object markers (Java / PHP / Python) as the body and flags a server that instantiates them. The objects are benign (no gadget chain, no command) — it detects a vulnerable deserializer, it does not exploit one." }));
  const run = el("button", { id: "deserRun", className: "primary", textContent: "Try deserialization gadgets" });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: send gadget markers to ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Try deserialization gadgets"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Try deserialization gadgets";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Running…" }));
    let hit = null;
    for (const p of deserPayloads()) {
      const res = await send({ type: "pentest-resend", request: { url: base.url, method: base.method === "GET" ? "POST" : base.method, headers: base.headers, body: p.body } });
      if (!res || res.ok === false) { rows.append(el("div", { className: "fuzz-row muted" }, [el("code", { textContent: p.note }), el("span", { textContent: `  ${(res && res.error) || "failed"}` })])); await wait(400); continue; }
      const f = deserFinding(res);
      rows.append(el("div", { className: "fuzz-row " + (f.dangerous ? "finding" : "") }, [el("code", { textContent: p.note }), el("span", { className: "muted", textContent: `  ${res.status}` }), el("span", { textContent: f.dangerous ? "  · INSTANTIATED" : "  · not instantiated" })]));
      if (f.dangerous) { hit = { p, f }; break; }
      await wait(400);
    }
    out.replaceChildren(el("div", { className: hit ? "finding" : "muted", textContent: hit ? `Insecure deserialization (${hit.p.note}): the server instantiated an attacker-supplied serialized object. With the right gadget on the classpath this is RCE. Don't deserialize untrusted input; use a safe format (JSON) with a strict schema.` : "No gadget was instantiated this run. The endpoint may not deserialize the body, or rejects unknown types." }));
    send({ type: "pentest-log", entry: { action: "deser", host, count: deserPayloads().length } });
    running = false; run.disabled = false;
  });
}

// Web cache poisoning: inject an unkeyed header with a marker host and flag a response that reflects
// it, is cacheable, and isn't keyed on that header — a poisoned copy would be served to others.
function openCache(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Web cache poisoning — unkeyed-header probe (in-scope target)" }), authBanner(host));
  pane.append(el("div", { className: "muted", textContent: "Re-sends the request with an unkeyed header (X-Forwarded-Host, …) set to a marker host, and flags a response that reflects it, is cacheable, and isn't keyed (no Vary) on that header. A read only." }));
  const run = el("button", { id: "cacheRun", className: "primary", textContent: "Probe unkeyed headers" });
  const out = el("div", { style: "margin-top:10px" });
  const rows = el("div", { className: "fuzz-rows" });
  pane.append(el("div", { className: "row" }, [run, backBtn(rec)]), out, rows);
  let armed = false, running = false;
  run.addEventListener("click", async () => {
    if (!armed) {
      armed = true; run.className = "danger"; run.textContent = `Confirm: send ${CACHE_UNKEYED_HEADERS.length} header probes to ${host}`;
      setTimeout(() => { if (armed) { armed = false; run.className = "primary"; run.textContent = "Probe unkeyed headers"; } }, 6000);
      return;
    }
    armed = false; run.className = "primary"; run.textContent = "Probe unkeyed headers";
    if (running) return;
    running = true; run.disabled = true;
    rows.replaceChildren(); out.replaceChildren(el("div", { className: "muted", textContent: "Running…" }));
    let hit = null;
    for (const header of CACHE_UNKEYED_HEADERS) {
      const headers = base.headers.filter((h) => h.name.toLowerCase() !== header.toLowerCase()).concat([{ name: header, value: CACHE_MARKER }]);
      const res = await send({ type: "pentest-resend", request: { ...base, headers } });
      if (!res || res.ok === false) { rows.append(el("div", { className: "fuzz-row muted" }, [el("code", { textContent: header }), el("span", { textContent: `  ${(res && res.error) || "failed"}` })])); await wait(400); continue; }
      const f = cacheFinding(res, CACHE_MARKER, header);
      const tell = f.dangerous ? "  · POISONABLE" : f.reflected ? (f.keyed ? "  · reflected but keyed (Vary)" : "  · reflected, not cacheable") : "  · not reflected";
      rows.append(el("div", { className: "fuzz-row " + (f.dangerous ? "finding" : "") }, [el("code", { textContent: header }), el("span", { className: "muted", textContent: `  ${res.status}` }), el("span", { textContent: tell })]));
      if (f.dangerous) { hit = { header, f }; break; }
      await wait(400);
    }
    out.replaceChildren(el("div", { className: hit ? "finding" : "muted", textContent: hit ? `Web cache poisoning (${hit.header}): the server reflected an unkeyed header into a cacheable response that isn't keyed on it — a poisoned copy would be served to every user. Key the cache on the header, or stop reflecting it.` : "No poisonable header this run. Reflected headers were either not cacheable or keyed on (Vary)." }));
    send({ type: "pentest-log", entry: { action: "cache-poison", host, count: CACHE_UNKEYED_HEADERS.length } });
    running = false; run.disabled = false;
  });
}

// Auth weaknesses: a login with no rate limit (resend it several times, look for a throttle), and a
// password reset that hands back a guessable token.
function openAuth(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  const host = hostOf(req.url || "");
  const base = { url: req.url, method: req.method, headers: resendHeaders(req), body: (req.postData && req.postData.text) || "" };
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Auth — rate limit + reset-token (in-scope target)" }), authBanner(host));
  const rateBtn = el("button", { id: "authRate", textContent: `Test rate limit (${AUTH_RATE_ATTEMPTS}×)` });
  const rateOut = el("div", { className: "fuzz-row muted" });
  pane.append(el("h4", { textContent: "Rate limit", style: "margin-top:12px" }), el("div", { className: "muted", textContent: `Resends this request ${AUTH_RATE_ATTEMPTS} times and flags the absence of any throttle (no 429 / "rate limited"). Use a request that fails auth.` }), el("div", { className: "row" }, [rateBtn]), rateOut);
  const resetUrl = el("input", { id: "authResetUrl", type: "text", value: req.url || "", style: "width:min(520px,90%)" });
  const resetBtn = el("button", { id: "authReset", textContent: "Check reset token" });
  const resetOut = el("div", { className: "fuzz-row muted" });
  pane.append(el("h4", { textContent: "Password-reset token", style: "margin-top:12px" }), el("div", { className: "muted", textContent: "POSTs the reset URL and flags a token that is numeric/sequential or shorter than 16 chars." }), el("div", { className: "row" }, [el("span", { className: "muted", textContent: "Reset URL:" }), resetUrl]), el("div", { className: "row" }, [resetBtn, backBtn(rec)]), resetOut);
  let running = false, armedR = false, armedT = false;
  rateBtn.addEventListener("click", async () => {
    if (!armedR) { armedR = true; rateBtn.className = "danger"; rateBtn.textContent = `Confirm: ${AUTH_RATE_ATTEMPTS} attempts to ${host}`; setTimeout(() => { if (armedR) { armedR = false; rateBtn.className = ""; rateBtn.textContent = `Test rate limit (${AUTH_RATE_ATTEMPTS}×)`; } }, 6000); return; }
    armedR = false; rateBtn.className = ""; rateBtn.textContent = `Test rate limit (${AUTH_RATE_ATTEMPTS}×)`;
    if (running) return;
    running = true; rateBtn.disabled = true; rateOut.textContent = "Sending…";
    const responses = [];
    for (let i = 0; i < AUTH_RATE_ATTEMPTS; i++) { const r = await send({ type: "pentest-resend", request: base }); responses.push(r && r.ok !== false ? r : { status: 0 }); await wait(150); }
    const f = rateLimitFinding(responses);
    rateOut.className = "fuzz-row " + (f.dangerous ? "finding" : "muted");
    rateOut.textContent = f.dangerous ? `No rate limit: ${f.attempts} attempts in a row, none throttled — the login is open to credential stuffing / brute force. Add a per-account + per-IP limit and backoff.` : `A throttle appeared within ${f.attempts} attempts — rate limiting looks present.`;
    send({ type: "pentest-log", entry: { action: "auth-rate", host, count: responses.length } });
    running = false; rateBtn.disabled = false;
  });
  resetBtn.addEventListener("click", async () => {
    if (!armedT) { armedT = true; resetBtn.className = "danger"; resetBtn.textContent = `Confirm: POST ${hostOf(resetUrl.value || "")}`; setTimeout(() => { if (armedT) { armedT = false; resetBtn.className = ""; resetBtn.textContent = "Check reset token"; } }, 6000); return; }
    armedT = false; resetBtn.className = ""; resetBtn.textContent = "Check reset token";
    if (running) return;
    running = true; resetBtn.disabled = true; resetOut.textContent = "Sending…";
    const res = await send({ type: "pentest-resend", request: { url: resetUrl.value || base.url, method: "POST", headers: base.headers, body: base.body } });
    if (!res || res.ok === false) { resetOut.className = "fuzz-row sendfail"; resetOut.textContent = (res && res.error) || "the reset request failed"; running = false; resetBtn.disabled = false; return; }
    const f = resetTokenFinding(res);
    resetOut.className = "fuzz-row " + (f.dangerous ? "finding" : "muted");
    resetOut.textContent = f.dangerous ? `Weak reset token${f.token ? ` (${f.token})` : ""}: it is numeric/sequential or too short — an attacker can guess it and take over the account. Use a long, random, single-use token with a short expiry.` : `No weak token seen (${res.status}). ${f.token ? "The token looks long/random." : "No token was returned here."}`;
    send({ type: "pentest-log", entry: { action: "auth-reset", host, count: 1 } });
    running = false; resetBtn.disabled = false;
  });
}

function addToScopeBtn(host) {
  const b = el("button", { textContent: "Add to scope" });
  let armed = false;
  b.addEventListener("click", async () => {
    if (!armed) {
      armed = true;
      b.className = "danger";
      b.textContent = `Confirm: I may test ${host}`;
      setTimeout(() => { if (armed) { armed = false; b.className = ""; b.textContent = "Add to scope"; } }, 6000);
      return;
    }
    b.disabled = true;
    b.textContent = "Adding…";
    const r = await send({ type: "native", request: { type: "scope-add", entry: host } });
    if (r && r.ok !== false) {
      scopeCache.set(host, "in");
      for (const e of entries) if (!e.nav && hostOf(e.har.request?.url || "") === host) e.scope = "in";
      renderList();
      if (selected) select(selected);
      refreshScopeChip();
    } else {
      b.disabled = false;
      armed = false;
      b.className = "";
      b.textContent = r?.error ? "Couldn't add" : "Add to scope";
    }
  });
  return b;
}

// A readable "initiated by" from the CDP initiator: the script call stack (top frames), a parser
// location, or the type. Answers where in the page this request came from.
function initiatorLines(init) {
  if (!init) return [];
  const frame = (f) => `${f.functionName || "(anonymous)"}  ${f.url || ""}${f.lineNumber != null ? ":" + (f.lineNumber + 1) : ""}`;
  if (init.type === "script" && init.stack && init.stack.callFrames && init.stack.callFrames.length) {
    return init.stack.callFrames.slice(0, 6).map(frame);
  }
  if (init.type === "parser" && init.url) return [`parser  ${init.url}${init.lineNumber != null ? ":" + (init.lineNumber + 1) : ""}`];
  if (init.type) return [init.type];
  return [];
}

function kvTable(pairs, hintNames) {
  const t = el("table", { className: "kv" });
  for (const p of pairs) {
    const tr = el("tr");
    const hinted = hintNames && hintNames.has(p.name);
    if (hinted) tr.className = "hinted";
    const k = el("td", { className: "k" });
    if (hinted) k.append(el("span", { className: "flag", textContent: "⚠ ", title: "looks like a swappable id" }));
    k.append(document.createTextNode(p.name));
    tr.append(k);
    tr.append(el("td", { className: "v", textContent: String(p.value ?? "") }));
    t.append(tr);
  }
  return t;
}

function renderReq(rec) {
  const req = rec.har.request || {};
  const pane = $("pane-req");
  pane.replaceChildren();
  const hintNames = new Set(rec.hints.map((h) => h.name));
  const pairs = requestPairs(rec.har);
  if (pairs.length) {
    if (rec.hints.length) {
      const c = el("div", { className: "callout" });
      c.append(el("b", { textContent: "IDOR/BOLA · " }), document.createTextNode("swappable-looking id(s): " + rec.hints.map((h) => `${h.name} (by ${h.why})`).join(", ") + ". Try another value on a target you may test. "));
      const link = el("a", { href: "#", textContent: "See Findings", style: "color:var(--accent)" });
      link.addEventListener("click", (e) => { e.preventDefault(); showPane("find"); });
      c.append(link);
      pane.append(c);
    }
    pane.append(el("h4", { textContent: "Parameters" }), kvTable(pairs, hintNames));
  }
  // Where this request came from (owner, Nov 30 2026: "where this API initiated from").
  const init = initiatorLines(rec.har.initiator);
  if (init.length) {
    pane.append(el("h4", { textContent: "Initiated by" }));
    const box = el("div", { className: "init" });
    for (const line of init) box.append(el("div", { className: "m", textContent: line }));
    pane.append(box);
  }
  pane.append(el("h4", { textContent: "Request headers" }), kvTable((req.headers || []).filter((h) => !String(h.name).startsWith(":")).map((h) => ({ name: h.name, value: h.value }))));
  if (req.postData && req.postData.text && !(req.postData.params || []).length) {
    pane.append(el("h4", { textContent: "Request body" }), el("pre", { textContent: req.postData.text.slice(0, 20000) }));
  }
}

function renderRes(rec) {
  const res = rec.har.response || {};
  const pane = $("pane-res");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: `Status ${res.status || "?"} ${res.statusText || ""}` }));
  pane.append(el("h4", { textContent: "Response headers" }), kvTable((res.headers || []).filter((h) => !String(h.name).startsWith(":")).map((h) => ({ name: h.name, value: h.value }))));
  const body = el("pre", { textContent: "Loading…" });
  pane.append(el("h4", { textContent: "Response body" }), body);
  harBody(rec.har).then((text) => { body.textContent = text ? text.slice(0, 200000) : "(empty)"; });
}

function renderFindings(rec) {
  const res = rec.har.response || {};
  const pane = $("pane-find");
  pane.replaceChildren();
  const mime = (res.content && res.content.mimeType) || "";
  const hdr = headerFindings(res.headers || [], mime);
  const setCookies = (res.headers || []).filter((h) => String(h.name).toLowerCase() === "set-cookie").map((h) => h.value);
  const cookies = cookieFindings(setCookies);
  let any = false;
  if (hdr.length) {
    any = true;
    pane.append(el("h4", { textContent: "Missing security headers" }));
    for (const f of hdr) pane.append(el("div", { className: "finding", textContent: f }));
  }
  if (cookies.length) {
    any = true;
    pane.append(el("h4", { textContent: "Weak cookie flags" }));
    for (const c of cookies) pane.append(el("div", { className: "finding cookie", textContent: `${c.name}: missing ${c.missing.join(", ")}` }));
  }
  if (rec.hints.length) {
    any = true;
    pane.append(el("h4", { textContent: "Swappable identifiers" }));
    for (const h of rec.hints) pane.append(el("div", { className: "finding", textContent: `${h.name} = ${h.value} (in the ${h.where}) — looks like an id; try another value on a target you may test (IDOR/BOLA).` }));
  }
  const emptyMsg = el("div", { className: "empty", textContent: "Scanning the response for secrets and leaks…" });
  pane.append(emptyMsg);
  const setCount = (n) => {
    const chip = $("findCount");
    if (n) { chip.style.display = "inline-block"; chip.textContent = n; chip.className = "count warn"; }
    else { chip.style.display = "none"; }
  };
  setCount(hdr.length + cookies.length + rec.hints.length);
  harBody(rec.har).then((text) => {
    if (selected !== rec.id) return;
    const secrets = secretFindings(text);
    const leaks = leakFindings(text);
    const extra = secrets.length + leaks.length;
    if (extra) {
      emptyMsg.remove();
      const head = document.createElement("div");
      if (secrets.length) {
        head.append(el("h4", { textContent: "Exposed secrets" }));
        for (const s of secrets) head.append(el("div", { className: "finding cookie" }, el("span", {}, [el("b", { textContent: s.kind + ": " }), document.createTextNode(s.sample)])));
      }
      if (leaks.length) {
        head.append(el("h4", { textContent: "Server leaks" }));
        for (const l of leaks) head.append(el("div", { className: "finding", textContent: `${l.kind}: ${l.note}` }));
      }
      pane.prepend(head);
    } else if (!any) {
      emptyMsg.textContent = "No secrets, server leaks, missing headers, weak cookies or obvious id params on this request.";
    } else {
      emptyMsg.remove();
    }
    setCount(hdr.length + cookies.length + rec.hints.length + extra);
  });
}

function renderDecode(rec) {
  const pane = $("pane-decode");
  pane.replaceChildren();
  const req = rec.har.request || {};
  const found = [];
  for (const h of req.headers || []) {
    for (const tok of String(h.value || "").split(/[\s;,]+/)) if (parseJwt(tok)) found.push(tok); // "mail.google.com" has a token's shape too
  }
  if (found.length) {
    pane.append(el("h4", { textContent: "JWTs in this request" }));
    for (const tok of [...new Set(found)]) pane.append(jwtBox(tok));
  }
  pane.append(el("h4", { textContent: "Decode anything" }));
  const input = el("textarea", { rows: 3, placeholder: "Paste a token, Base64, URL-encoded text…" });
  const out = el("pre", { textContent: "" });
  const weak = el("div");
  const go = () => {
    const v = input.value.trim();
    weakLine(v, weak);
    if (!v) { out.textContent = ""; return; }
    const jwt = parseJwt(v);
    if (jwt) { out.textContent = "JWT header:\n" + JSON.stringify(jwt.header, null, 2) + "\n\nJWT payload:\n" + JSON.stringify(jwt.payload, null, 2) + (jwt.warnings.length ? "\n\n! " + jwt.warnings.join("\n! ") : ""); return; }
    const tries = [["Base64", b64urlDecode(v)], ["URL-decoded", safeDecodeUri(v)]];
    out.textContent = tries.filter(([, r]) => r && r !== v).map(([k, r]) => `${k}:\n${r}`).join("\n\n") || "Not Base64, URL-encoded or a JWT.";
  };
  input.addEventListener("input", go);
  pane.append(input, out, weak);
}
/** Under a token: is it signed with a common secret? Tried on this computer only (decode.js). */
async function weakLine(tok, box) {
  const mine = (box.asked = (box.asked || 0) + 1); // a slower answer for the text before is dropped
  box.replaceChildren();
  const j = readJwt(tok);
  if (!j || !/^HS(256|384|512)$/.test(j.alg) || !j.signature) return;
  const s = await weakSecret(j);
  if (mine !== box.asked) return;
  box.replaceChildren(el("div", s
    ? { className: "warn", textContent: `! Signed with a common secret: "${s}". Anyone can make tokens this server accepts.` }
    : { className: "muted", textContent: "Not signed with any of the common secrets tried." }));
}
function safeDecodeUri(s) {
  try { return decodeURIComponent(s); } catch { return null; }
}
function jwtBox(tok) {
  const p = parseJwt(tok);
  const box = el("div", { className: "jwt" });
  box.append(el("div", { className: "m", textContent: tok.slice(0, 48) + "…" }));
  box.append(el("pre", { textContent: JSON.stringify(p.payload, null, 2) }));
  for (const w of p.warnings) box.append(el("div", { className: "warn", textContent: "! " + w }));
  const weak = el("div");
  box.append(weak);
  weakLine(tok, weak);
  return box;
}

// ---- identities (N-token BOLA) --------------------------------------------
// Define N accounts/sessions; a resend can then reference $1.user, $2.cookie, etc., and "Replay
// across identities" fires the request once per identity to compare access (BOLA/IDOR).
const ID_FIELDS = ["user", "pass", "cookie", "auth"];
function openIdentities() {
  const rows = el("div");
  const draw = () => {
    rows.replaceChildren();
    identities.forEach((id, i) => {
      const row = el("div", { className: "idrow" });
      row.append(el("div", { className: "idlabel" }, [el("span", { className: "idn", textContent: "$" + (i + 1) }), el("input", { type: "text", value: id.label || "", placeholder: "label", oninput: (e) => (id.label = e.target.value) })]));
      for (const f of ID_FIELDS) {
        row.append(el("input", { type: f === "pass" ? "password" : "text", value: id.fields[f] || "", placeholder: f, oninput: (e) => (id.fields[f] = e.target.value) }));
      }
      const grab = el("button", { className: "ghost", textContent: "Cookies from page", title: "Fill cookie from the target tab's current cookies for its host" });
      grab.addEventListener("click", async () => { id.fields.cookie = await cookiesForTarget(); draw(); });
      const rm = el("button", { className: "danger", textContent: "Remove" });
      rm.addEventListener("click", () => { identities.splice(i, 1); draw(); });
      row.append(grab, rm);
      rows.append(row);
    });
  };
  draw();
  if (identitiesLocked) rows.prepend(el("div", { className: "finding", textContent: `The identities you saved could not be opened (${identitiesLocked}). Saving here replaces them.` }));
  const add = el("button", { textContent: "Add identity" });
  add.addEventListener("click", () => { identities.push({ label: "", fields: {} }); draw(); });
  const save = el("button", { className: "primary", textContent: "Save" });
  save.addEventListener("click", async () => {
    const bad = await saveIdentities();
    if (bad) { help.className = "finding"; help.textContent = `Not saved (${bad}). They work until this window closes.`; return; }
    closeOverlay();
  });
  const help = el("div", { className: "muted", style: "margin-bottom:10px", textContent: "In Edit & resend, reference these with $1.user, $1.cookie, $2.auth, and so on. “Replay across identities” fires the request as each one and compares access." });
  showOverlay("Identities", [help, rows, el("div", { className: "row", style: "margin-top:10px" }, [add, save])]);
}

async function cookiesForTarget() {
  try {
    const origin = await adapter.origin();
    const host = hostOf(origin);
    if (!host || !chrome.cookies) return "";
    const list = await chrome.cookies.getAll({ url: origin }) /* what the site is sent, a parent domain's cookies too */;
    return list.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch { return ""; }
}

// Build a per-identity request from the edited base: apply $N vars, then override Cookie/Authorization
// with that identity's own values where given.
function requestAs(base, id, index) {
  const applied = applyVars(base, identities);
  const headers = applied.headers.map((h) => ({ ...h }));
  const setHeader = (name, value) => {
    if (!value) return;
    const h = headers.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (h) h.value = value; else headers.push({ name, value });
  };
  if (id) {
    setHeader("Cookie", id.fields.cookie);
    setHeader("Authorization", id.fields.auth);
  }
  return { url: applied.url, method: applied.method, headers, body: applied.body, missing: applied.missing, label: id ? (id.label || "$" + index) : "edited" };
}

// ---- resend ---------------------------------------------------------------
function openResend(rec) {
  if (rec.scope !== "in") return;
  const req = rec.har.request || {};
  showPane("req");
  const pane = $("pane-req");
  pane.replaceChildren();
  pane.append(el("h4", { textContent: "Edit & resend (in-scope target)" }));
  const method = el("select", {}, ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].map((m) => el("option", { textContent: m, selected: m === req.method })));
  const url = el("input", { type: "text", value: req.url || "", style: "width:100%" });
  pane.append(el("div", { className: "row" }, [method, el("span", { className: "muted", textContent: "method" })]));
  pane.append(el("h4", { textContent: "URL" }), url);
  const hdrText = (req.headers || []).filter((h) => !String(h.name).startsWith(":") && !/^(host|content-length)$/i.test(h.name)).map((h) => `${h.name}: ${h.value}`).join("\n");
  const headers = el("textarea", { rows: 7, value: hdrText });
  pane.append(el("h4", { textContent: "Headers (one per line)" }), headers);
  const body = el("textarea", { rows: 5, value: (req.postData && req.postData.text) || "" });
  pane.append(el("h4", { textContent: "Body" }), body);
  const sendBtn = el("button", { className: "primary", textContent: "Send again" });
  const replayBtn = el("button", { textContent: "Replay across identities", title: "Fire this request as each identity and compare access (BOLA/IDOR)" });
  const back = el("button", { textContent: "Back" });
  const result = el("div", {});
  if (identities.length) pane.append(el("div", { className: "muted", style: "margin-top:6px", textContent: "Variables: " + identities.map((id, i) => `$${i + 1}=${id.label || "(unnamed)"}`).join(", ") + " — use $1.user, $2.cookie, $1.auth…" }));
  pane.append(el("div", { className: "row" }, [sendBtn, identities.length ? replayBtn : null, back]), result);
  back.addEventListener("click", () => select(rec.id));
  const baseReq = () => ({
    url: url.value.trim(),
    method: method.value,
    headers: headers.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(":"); return i < 0 ? null : { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() }; }).filter(Boolean),
    body: body.value,
  });
  replayBtn.addEventListener("click", () => replayAcrossIdentities(rec, baseReq(), result));
  sendBtn.addEventListener("click", async () => {
    sendBtn.disabled = true;
    result.replaceChildren(el("div", { className: "muted", textContent: "Sending…" }));
    const applied = applyVars(baseReq(), identities);
    if (applied.missing.length) result.replaceChildren(el("div", { className: "finding", textContent: "Unresolved variables (left as-is): " + applied.missing.join(", ") }));
    const r = await send({ type: "pentest-resend", request: { url: applied.url, method: applied.method, headers: applied.headers, body: applied.body } });
    sendBtn.disabled = false;
    if (!r.ok) { result.replaceChildren(el("div", { className: "sendfail", textContent: r.error || "failed" })); return; }
    // The body captured when the request was first seen; the live one is gone once the page moved on.
    const orig = rec.body != null ? rec.body : (rec.bodyLen ? null : await harBody(rec.har));
    const origLen = rec.bodyLen ?? (orig ? orig.length : null);
    const origStatus = rec.har.response?.status ?? null;
    const haveBody = orig != null && origLen != null; // the length alone is enough to tell "changed"
    const same = orig != null && r.body === orig;
    const delta = origLen != null ? r.body.length - origLen : null;
    let verdict = null;
    if (r.status === 200 && origStatus === 200 && haveBody) {
      if (same) verdict = { cls: "muted", text: "Identical body to the original — no access-control difference on this change." };
      else if (orig == null && delta === 0) verdict = { cls: "muted", text: "Same size as the original (its body was too large to keep for a full comparison)." };
      else verdict = { cls: "finding", text: `Different body for a changed value, both 200 OK (${delta > 0 ? "+" : ""}${delta} bytes). If this is another record's data with your session, that is IDOR/BOLA.` };
    } else if (r.status === 200 && origStatus && origStatus >= 400) {
      verdict = { cls: "finding cookie", text: "The original was refused but the resent one returned 200 — a possible authorisation bypass." };
    }
    result.replaceChildren(
      el("div", { className: "resent" }, [
        el("div", {}, [el("span", { className: "code " + statusClass(r.status), textContent: `${r.status} ${r.statusText || ""}` }), el("span", { className: "muted", textContent: `  ·  ${r.ms} ms  ·  ${fmtSize(r.body.length)}  ·  original was ${origStatus ?? "?"}${origLen != null ? " / " + fmtSize(origLen) : ""}` })]),
        verdict ? el("div", { className: verdict.cls, textContent: verdict.text, style: "margin-top:8px" }) : null,
        el("h4", { textContent: "Response headers" }),
        kvTable(r.headers.map((h) => ({ name: h.name, value: h.value }))),
        el("h4", { textContent: "Response body" }),
        el("pre", { textContent: (r.body || "(empty)").slice(0, 200000) }),
      ])
    );
  });
}

// Fire the request as each identity, then compare: a matrix of status/size, and a BOLA/IDOR verdict
// (an identity that gets 200 with content for a resource that isn't theirs). Scope-gated per send.
async function replayAcrossIdentities(rec, base, result) {
  result.replaceChildren(el("div", { className: "muted", textContent: "Replaying as each identity…" }));
  const runs = [];
  for (let i = 0; i < identities.length; i++) {
    const built = requestAs(base, identities[i], i + 1);
    const r = await send({ type: "pentest-resend", request: { url: built.url, method: built.method, headers: built.headers, body: built.body } });
    runs.push({ label: built.label, missing: built.missing, r });
  }
  const box = el("div", { className: "resent" });
  box.append(el("h4", { textContent: "Replay across identities" }));
  const t = el("table", { className: "kv" });
  const head = el("tr");
  for (const h of ["Identity", "Status", "Size", "Note"]) head.append(el("td", { className: "k", textContent: h, style: "font-weight:600" }));
  t.append(head);
  const ok = runs.filter((x) => x.r && x.r.ok);
  const sizes = new Map();
  for (const run of runs) {
    const tr = el("tr");
    tr.append(el("td", { className: "k", textContent: run.label }));
    if (!run.r || run.r.ok === false) {
      tr.append(el("td", { className: "v", textContent: "—" }), el("td", { className: "v", textContent: "—" }), el("td", { className: "v", textContent: run.r?.error || "failed" }));
    } else {
      const size = run.r.body.length;
      const key = run.r.status + ":" + size;
      sizes.set(key, (sizes.get(key) || 0) + 1);
      let note = "";
      if (run.r.status === 200 && size > 0) note = "got data";
      tr.append(
        el("td", { className: "v " + statusClass(run.r.status), textContent: String(run.r.status) }),
        el("td", { className: "v", textContent: fmtSize(size) }),
        el("td", { className: "v", textContent: (run.missing.length ? "vars missing: " + run.missing.join(",") + "; " : "") + note })
      );
    }
    t.append(tr);
  }
  box.append(t);
  // Verdict: if two or more identities each get a 200 with content, and the bodies differ, each is
  // likely seeing their own record — expected. If every identity gets the SAME 200 body, the
  // resource ignores who asks (possible BOLA: one record served to all). Tester confirms.
  const twoHundreds = ok.filter((x) => x.r.status === 200 && x.r.body.length > 0);
  let verdict = null;
  if (twoHundreds.length >= 2) {
    const allSame = twoHundreds.every((x) => x.r.body === twoHundreds[0].r.body);
    verdict = allSame
      ? { cls: "finding cookie", text: `Every identity received the SAME 200 response — the resource does not vary by who asks. If it should be private per account, that is BOLA/IDOR.` }
      : { cls: "muted", text: `Identities received different 200 responses — each may be seeing its own record (expected). Inspect the bodies to confirm none is another account's data.` };
  }
  if (verdict) box.append(el("div", { className: verdict.cls, textContent: verdict.text, style: "margin-top:8px" }));
  result.replaceChildren(box);
}

// ---- panes & toolbar ------------------------------------------------------
function showPane(name) {
  for (const b of document.querySelectorAll(".tabs button")) b.classList.toggle("on", b.dataset.pane === name);
  for (const p of document.querySelectorAll(".pane")) p.classList.toggle("on", p.id === "pane-" + name);
}

function setView(v) {
  view = v;
  $("viewReq").classList.toggle("on", v === "requests");
  $("viewEndpoints").classList.toggle("on", v === "endpoints");
  $("viewIssues").classList.toggle("on", v === "issues");
  $("issuesView").hidden = v !== "issues";
  $("endpointsView").hidden = v !== "endpoints";
  document.querySelector(".split").style.display = v === "requests" ? "flex" : "none";
  if (v === "issues") renderIssues();
  if (v === "endpoints") renderEndpoints();
}

// The API inventory: requests folded to endpoints (ids -> :id), each with its method, count, scope
// and whether it carries leads. Clicking one filters the Requests list to it.
function renderEndpoints() {
  const list = $("endpointsList");
  list.replaceChildren();
  const groups = new Map();
  for (const rec of entries) {
    if (rec.nav) continue;
    const key = endpointKey(rec.har.request?.method, rec.har.request?.url || "");
    let g = groups.get(key);
    if (!g) { g = { key, method: rec.har.request?.method || "", count: 0, scope: rec.scope, leads: 0, statuses: new Set() }; groups.set(key, g); }
    g.count++;
    g.leads += rec.hints.length;
    if (rec.har.response?.status) g.statuses.add(rec.har.response.status);
    if (rec.scope === "in") g.scope = "in";
  }
  const chip = $("endpointsCount");
  const n = groups.size;
  if (n) { chip.style.display = "inline-block"; chip.textContent = n; } else { chip.style.display = "none"; }
  $("endpointsEmpty").style.display = n ? "none" : "block";
  const rows = [...groups.values()].sort((a, b) => b.count - a.count);
  for (const g of rows) {
    const [method, ...rest] = g.key.split(" ");
    const path = rest.join(" ");
    const row = el("div", { className: "issue" });
    row.append(
      el("div", { className: "sev", style: "width:52px" }, el("span", { className: "method " + method, textContent: method })),
      el("div", { className: "body" }, [
        el("div", { className: "t m", textContent: path }),
        el("div", { className: "meta", textContent: `${g.count} request(s) · statuses ${[...g.statuses].join(", ") || "—"}${g.leads ? " · has id leads" : ""}` }),
      ]),
      el("div", {}, el("span", { className: g.scope === "in" ? "badge in" : g.scope === "out" ? "badge out" : "badge unknown", textContent: g.scope === "in" ? "In scope" : g.scope === "out" ? "Out" : "Unknown" }))
    );
    row.style.cursor = "pointer";
    row.addEventListener("click", () => { endpointFilter = g.key; setView("requests"); renderList(); });
    list.append(row);
  }
}

function renderIssues() {
  const list = $("issuesList");
  list.replaceChildren();
  const items = rankedIssues(issueStore);
  $("issuesEmpty").style.display = items.length ? "none" : "block";
  const groups = { high: [], medium: [], low: [], info: [] };
  for (const i of items) (groups[i.severity] || groups.info).push(i);
  for (const sev of ["high", "medium", "low", "info"]) {
    if (!groups[sev].length) continue;
    list.append(el("h3", { textContent: `${sev} (${groups[sev].length})` }));
    for (const iss of groups[sev]) {
      const row = el("div", { className: "issue " + sev });
      const title = el("div", { className: "t" }, [document.createTextNode(iss.title)]);
      if (iss.tier === "lead") title.append(el("span", { className: "tier-lead", textContent: "lead" }));
      if (iss.tier === "confirmed") title.append(el("span", { className: "tier-confirmed", textContent: "confirmed" }));
      row.append(
        el("div", { className: "sev", textContent: sev }),
        el("div", { className: "body" }, [
          title,
          el("div", { className: "d", textContent: iss.detail || "" }),
          el("div", { className: "meta", textContent: `${iss.level} · ${iss.host}${iss.path || ""}${iss.evidence?.length ? ` · ${iss.evidence.length} request(s)` : ""} · ${iss.source}` }),
        ])
      );
      if (iss.evidence && iss.evidence.length) row.addEventListener("click", () => select(iss.evidence[0]));
      list.append(row);
    }
  }
}

async function exportReport() {
  const items = rankedIssues(issueStore);
  if (!items.length) { showOverlay("Export report", el("div", { className: "empty", textContent: "No issues to report yet." })); return; }
  // The report's scope must come from the ACTUAL configured scope (scope.txt), never from the hosts
  // we happened to observe — observed hosts do not prove authorization. Omit it (so the report says
  // "Scope unavailable") when the scope file could not be read or is empty.
  const sr = await send({ type: "native", request: { type: "scope-list" } }).catch(() => null);
  const entries = sr && sr.ok !== false && Array.isArray(sr.entries) ? sr.entries : [];
  const md = reportMarkdown(issueStore, entries.length ? { scope: entries.join(", ") } : {});
  const name = `gamblium-pentest-report-${new Date().toISOString().slice(0, 10)}.md`;
  const url = "data:text/markdown;charset=utf-8," + encodeURIComponent(md);
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  $("exportReport").textContent = "Exported";
  setTimeout(() => ($("exportReport").textContent = "Export report"), 1400);
}

// ---- Site audit -----------------------------------------------------------
let overlayFrom = null; // where the keyboard was, to go back to
function showOverlay(title, nodes) {
  $("overlayTitle").textContent = title;
  $("overlayBody").replaceChildren(...[].concat(nodes));
  const o = $("overlay");
  if (!o.hidden) return;
  overlayFrom = document.activeElement;
  o.hidden = false;
  for (const x of document.body.children) if (x !== o && x.tagName !== "SCRIPT") x.inert = true;
  ($("overlayBody").querySelector("input, textarea, select") || $("overlayClose")).focus();
}
function closeOverlay() {
  if ($("overlay").hidden) return;
  $("overlay").hidden = true;
  for (const x of document.body.children) x.inert = false;
  if (overlayFrom?.isConnected) overlayFrom.focus();
  overlayFrom = null;
}

async function auditSite(withCve) {
  const version = historyVersion;
  const origin = await adapter.origin();
  if (!origin || !/^https?:/.test(origin)) { showOverlay("Site audit", el("div", { className: "empty", textContent: "This page has no web address to audit." })); return; }
  const host = hostOf(origin);
  showOverlay("Site audit — " + host, el("div", { className: "muted", textContent: withCve ? "Auditing and looking up CVEs…" : "Auditing… (two ordinary GETs, no payloads)" }));
  const r = await send({ type: "native", request: { type: "audit", url: origin, cve: !!withCve } });
  if (!r || r.ok === false) {
    const msg = r?.error || "the audit failed";
    const scopeIssue = /scope|authoris|authoriz/i.test(msg);
    const body = scopeIssue
      ? [el("div", { className: "aud-finding" }, el("div", {}, [el("div", { className: "t", textContent: `${host} is not in your test scope` }), el("div", { className: "muted", textContent: "Audit, resend and scan only run against hosts you own or are authorised to test." })])), el("div", { className: "row" }, addToScopeBtn(host))]
      : [el("div", { className: "aud-finding high", textContent: msg })];
    showOverlay("Site audit — " + host, body);
    return;
  }
  const auditIssues = [];
  const fp = (key) => `audit|host|${host}|${key}`;
  const fr0 = r.fronting || {};
  if (!fr0.service) auditIssues.push({ fingerprint: fp("no-cdn"), level: "host", severity: "low", tier: "finding", confidence: "firm", host, path: "", title: "No CDN/WAF in front", detail: fr0.note || "The resolved IP is likely the origin (little DDoS buffer, IP not masked).", source: "site-audit" });
  for (const f of r.findings || []) auditIssues.push({ fingerprint: fp("hdr:" + f.title), level: "host", severity: f.severity === "high" ? "high" : f.severity === "medium" ? "medium" : f.severity === "low" ? "low" : "info", tier: "finding", confidence: "firm", host, path: "", title: f.title, detail: f.detail || "", source: "site-audit" });
  for (const [prod, list] of Object.entries(r.cves || {})) for (const c of list) auditIssues.push({ fingerprint: fp("cve:" + c.id), level: "host", severity: "high", tier: "finding", confidence: "tentative", host, path: "", title: `${c.id} (${prod})`, detail: c.summary || c.description || "", source: "cve" });
  if (version === historyVersion) mergeIssues(issueStore, auditIssues.map((i) => ({ ...i, reqId: null })));
  updateIssuesCount();
  if (view === "issues") renderIssues();

  const body = [];
  const fr = r.fronting || {};
  body.push(el("h4", { textContent: "Infrastructure" }));
  body.push(el("div", {}, [
    el("span", { className: "kpi " + (fr.service ? "ok" : "warn"), textContent: fr.service ? `Behind ${fr.service}` : "No CDN/WAF detected" }),
    el("span", { className: "kpi", textContent: "Resolved IP " + (r.ip || "?") }),
    r.status ? el("span", { className: "kpi", textContent: "HTTP " + r.status }) : null,
    fr.server ? el("span", { className: "kpi", textContent: "server: " + fr.server }) : null,
  ]));
  if (fr.note) body.push(el("div", { className: "aud-finding", textContent: fr.note }));
  // Traceroute: the network path to the host (where the API is reached through).
  const traceWrap = el("div", { style: "margin-top:8px" });
  const traceBtn = el("button", { textContent: "Trace route" });
  traceBtn.addEventListener("click", async () => {
    traceBtn.disabled = true;
    traceBtn.textContent = "Tracing… (up to ~20 s)";
    const tr = await send({ type: "native", request: { type: "trace", host } });
    traceWrap.replaceChildren();
    if (!tr || tr.ok === false) { traceWrap.append(el("div", { className: "aud-finding", textContent: tr?.error || "trace failed" })); return; }
    traceWrap.append(el("h4", { textContent: `Route to ${tr.ip} (${(tr.hops || []).length} hops)` }));
    const t = el("table", { className: "kv" });
    for (const h of tr.hops || []) {
      const tr2 = el("tr");
      tr2.append(el("td", { className: "k", textContent: "hop " + h.hop }));
      tr2.append(el("td", { className: "v", textContent: `${h.addr}${h.rtt_ms && h.rtt_ms.length ? "  (" + h.rtt_ms.join(", ") + " ms)" : "  *"}` }));
      t.append(tr2);
    }
    traceWrap.append(t);
  });
  traceWrap.append(traceBtn);
  body.push(traceWrap);
  if ((r.software || []).length) {
    body.push(el("h4", { textContent: "Detected software" }));
    for (const [name, ver] of r.software) body.push(el("div", { className: "aud-finding" }, el("span", {}, [el("span", { className: "t", textContent: name }), document.createTextNode(ver ? " " + ver : " (version not disclosed)")])));
  }
  const finds = r.findings || [];
  body.push(el("h4", { textContent: `Findings (${finds.length})` }));
  if (!finds.length) body.push(el("div", { className: "muted", textContent: "No weak or missing protections found in the headers." }));
  for (const f of finds) body.push(el("div", { className: "aud-finding " + (f.severity || "info") }, el("div", {}, [el("div", { className: "t", textContent: `${(f.severity || "").toUpperCase()} · ${f.title}` }), el("div", { className: "muted", textContent: f.detail || "" })])));
  const cveMap = r.cves || {};
  const cveKeys = Object.keys(cveMap);
  if (withCve && cveKeys.length) {
    body.push(el("h4", { textContent: "Known CVEs (by disclosed version)" }));
    for (const k of cveKeys) {
      body.push(el("div", { className: "t", textContent: k, style: "margin:6px 0 2px" }));
      for (const c of cveMap[k]) body.push(el("div", { className: "aud-finding medium" }, el("div", {}, [el("span", { className: "t", textContent: c.id }), document.createTextNode(" " + (c.summary || c.description || ""))])));
    }
  } else if (!withCve && (r.software || []).some((s) => s[1])) {
    const b = el("button", { textContent: "Look up CVEs for the disclosed versions" });
    b.addEventListener("click", () => auditSite(true));
    body.push(el("div", { className: "row", style: "margin-top:10px" }, b));
  }
  showOverlay("Site audit — " + host, body);
}

async function refreshScopeChip() {
  const r = await send({ type: "native", request: { type: "scope-list" } });
  const n = r && r.ok !== false ? (r.entries?.length || 0) : 0;
  const chip = $("scopeChip");
  chip.replaceChildren();
  chip.title = "";
  if (!r || r.ok === false) {
    chip.className = "scope-chip empty";
    chip.append(el("span", { textContent: "⚠ Your test scope could not be read" }));
  } else if (n === 0) {
    // This computer's own addresses are always in scope, so rows may say "In scope" with an empty list.
    chip.className = "scope-chip";
    chip.title = "Audit and resend work on this computer's own addresses. Add a site you may test from one of its requests.";
    chip.append(el("span", { textContent: "Scope: this computer only" }));
  } else {
    chip.className = "scope-chip";
    chip.append(el("span", { textContent: `${n} host${n === 1 ? "" : "s"} in your test scope` }));
  }
}

function showRecording() {
  const on = recording && !sourceLost;
  $("rec").classList.toggle("rec-on", on);
  $("rec").disabled = !!sourceLost;
  $("rec").childNodes[1].textContent = sourceLost ? "Not recording" : on ? "Recording" : "Paused";
}
/** The capture source ended or never began: say why instead of "Recording". */
export function sourceEnded(why) {
  sourceLost = why;
  showRecording();
  renderList();
}

// ---- wire up (called once by the host page with its capture adapter) -------
export function initView(a) {
  adapter = a;
  for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => showPane(b.dataset.pane));
  $("filter").addEventListener("input", renderList);
  $("scope").addEventListener("change", renderList);
  $("method").addEventListener("change", renderList);
  $("clear").addEventListener("click", () => {
    historyVersion++;
    entries = [];
    selected = null;
    endpointFilter = null;
    for (const k of Object.keys(issueStore)) delete issueStore[k];
    updateIssuesCount();
    renderIssues();
    renderEndpoints();
    $("dUrl").onclick = null;
    for (const id of ["dUrl", "dMethod", "dMeta", "pane-req", "pane-res", "pane-find", "pane-decode"]) $(id).replaceChildren();
    $("findCount").style.display = "none";
    $("detailBody").style.display = "none";
    $("detailEmpty").style.display = "block";
    renderList();
  });
  $("rec").addEventListener("click", () => {
    recording = !recording;
    showRecording();
    renderList();
  });
  $("copyCurl").addEventListener("click", async () => {
    const rec = entries.find((e) => e.id === selected);
    if (!rec) return;
    await navigator.clipboard.writeText(toCurl(rec.har)).catch(() => {});
    $("copyCurl").textContent = "Copied";
    setTimeout(() => ($("copyCurl").textContent = "Copy as curl"), 1200);
  });
  $("race").addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openRace(rec); });
  $("fuzz").addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openFuzz(rec); });
  $("xss")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openXss(rec); });
  $("checks")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openChecks(rec); });
  $("inject")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openInject(rec); });
  $("upload")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openUpload(rec); });
  $("xxe")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openXxe(rec); });
  $("nosql")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openNosql(rec); });
  $("graphql")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openGraphql(rec); });
  $("proto")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openProto(rec); });
  $("deser")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openDeser(rec); });
  $("cache")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openCache(rec); });
  $("auth")?.addEventListener("click", () => { const rec = entries.find((e) => e.id === selected); if (rec) openAuth(rec); });
  $("resend").addEventListener("click", () => {
    const rec = entries.find((e) => e.id === selected);
    if (rec) openResend(rec);
  });
  $("onlyEndpoint")?.addEventListener("click", () => { endpointFilter = null; renderList(); });
  $("viewReq").addEventListener("click", () => { endpointFilter = null; setView("requests"); renderList(); });
  $("viewEndpoints").addEventListener("click", () => setView("endpoints"));
  $("viewIssues").addEventListener("click", () => setView("issues"));
  $("exportReport").addEventListener("click", () => exportReport());
  $("identities")?.addEventListener("click", () => openIdentities());
  $("auditSite").addEventListener("click", () => auditSite(false));
  $("overlayClose").addEventListener("click", closeOverlay);
  $("overlay").addEventListener("click", (e) => { if (e.target.id === "overlay") closeOverlay(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") closeOverlay(); });

  a.onRequest(addRequest);
  if (a.onNavigated) a.onNavigated(onNavigated);
  loadIdentities();
  refreshScopeChip();
  renderList();
}

// For previews/tests without a live source.
export const __test = { addRequest, setView };
