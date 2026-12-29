// What the agent's network and recording commands read and write, without the browser: rules for
// requests, HAR files, sign-in files. Pure, tested with node (agentnet.js is the part that talks to
// the browser, tracepage.js the trace as a page, webm.js the video file).

// ---- Rules for requests (`route`) ------------------------------------------------------------

/** A rule's address as a pattern: * stands for anything; with no * and no scheme, "contains". */
export function urlPattern(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.includes("*")) return s.replace(/\*+/g, "*");
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `*${s}*`;
}

/** Does an address fit a pattern? Upper and lower case count, as in addresses. */
export function urlFits(pattern, url) {
  // Walked piece by piece, not as a regular expression: "*a*a*a*b" must not take forever.
  const parts = pattern.split("*");
  const s = String(url).split("#")[0];
  if (parts.length === 1) return s === pattern || s === pattern + "/";
  if (!s.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const p of parts.slice(1, -1)) {
    const i = s.indexOf(p, at);
    if (i < 0) return false;
    at = i + p.length;
  }
  const last = parts[parts.length - 1];
  return s.length - last.length >= at && s.endsWith(last);
}

/** "Name: value" lines (or parts split by " | "), or a JSON object, as a list of headers. */
export function parseHeaders(text) {
  if (text === undefined || text === null || text === "") return [];
  let pairs;
  if (typeof text === "object") pairs = Object.entries(text);
  else if (/^\s*\{/.test(text)) {
    try { pairs = Object.entries(JSON.parse(text)); } catch { throw new Error("headers= is not JSON; write it as: headers=\"Name: value | Other: value\""); }
  } else {
    pairs = String(text).split(/\r?\n|\s\|\s/).filter((l) => l.trim()).map((l) => {
      const i = l.indexOf(":");
      if (i < 1) throw new Error(`'${l.trim().slice(0, 40)}' is not a header: write Name: value`);
      return [l.slice(0, i), l.slice(i + 1)];
    });
  }
  return pairs.map(([n, v]) => {
    const name = String(n).trim();
    const value = String(v).trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /[\r\n\0]/.test(value)) throw new Error(`'${name.slice(0, 40)}' is not a header name, or its value has a line break`);
    return { name, value };
  });
}

/** One rule from a command, checked. Throws with what is wrong. */
export function makeRoute(c, id) {
  const url = urlPattern(c.url);
  if (!url) throw new Error("route needs url=<address, part of one, or a pattern with *>");
  const answers = c.status !== undefined || c.body !== undefined || c.bodyBase64 !== undefined;
  const does = [c.block === true, answers, c.to !== undefined].filter(Boolean).length;
  if (does > 1) throw new Error("pick one: block=true, an answer (status= body= file=), or to=<address>");
  if (!does && c.headers === undefined && c.delay === undefined) throw new Error("route needs what to do: block=true, an answer (status= body= file=), to=<address>, headers= or delay=");
  const status = c.status === undefined ? 200 : Number(c.status);
  if (!Number.isInteger(status) || status < 200 || status > 599) throw new Error("status must be a number from 200 to 599");
  const delay = c.delay === undefined ? 0 : Number(c.delay);
  if (!(delay >= 0 && delay <= 30000)) throw new Error("delay must be 0 to 30000 ms");
  const times = c.times === undefined ? null : Number(c.times);
  if (times !== null && !(Number.isInteger(times) && times > 0)) throw new Error("times must be a whole number above 0");
  const r = {
    id, url, action: c.block === true ? "block" : answers ? "answer" : "change",
    method: c.method ? String(c.method).toUpperCase() : null, tab: typeof c.tab === "number" ? c.tab : null,
    headers: parseHeaders(c.headers), delay, times, hits: 0,
  };
  if (r.action === "answer") {
    r.status = status;
    r.body = c.bodyBase64 !== undefined ? String(c.bodyBase64) : utf8Base64(String(c.body ?? ""));
    if (!r.headers.some((h) => /^content-type$/i.test(h.name))) r.headers.push({ name: "Content-Type", value: guessType(c.body, c.filename) });
  }
  if (c.to !== undefined) r.to = String(c.to);
  return r;
}

const TYPES = { json: "application/json", html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", txt: "text/plain; charset=utf-8", csv: "text/csv; charset=utf-8", xml: "application/xml", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf" };
function guessType(body, filename) {
  const ext = /\.([a-z0-9]+)$/i.exec(String(filename || ""));
  if (ext) return TYPES[ext[1].toLowerCase()] || "application/octet-stream";
  const s = String(body ?? "").trim();
  if (/^[[{]/.test(s)) { try { JSON.parse(s); return TYPES.json; } catch { /* text */ } }
  return /^<(!doctype|html)/i.test(s) ? TYPES.html : TYPES.txt;
}

/** The rule for a request: the one made last wins, as long as it has uses left. */
export function routeFor(routes, { url, method, tab, preflight = false }) {
  for (let i = routes.length - 1; i >= 0; i--) {
    const r = routes[i];
    if (r.tab !== null && r.tab !== tab) continue;
    if (r.times !== null && r.hits >= r.times) continue;
    if (r.method && r.method !== method && !preflight) continue;
    if (urlFits(r.url, url)) return r;
  }
  return null;
}

const headerOf = (request, name) => Object.entries(request.headers || {}).find(([k]) => k.toLowerCase() === name)?.[1];

/** The headers of a made-up answer. A page may read it across sites: that is what it is for. */
export function answerHeaders(route, request) {
  const has = (n) => route.headers.some((h) => h.name.toLowerCase() === n);
  const out = [...route.headers];
  const origin = headerOf(request, "origin");
  if (origin && !has("access-control-allow-origin")) {
    out.push({ name: "Access-Control-Allow-Origin", value: origin });
    if (!has("access-control-allow-credentials")) out.push({ name: "Access-Control-Allow-Credentials", value: "true" });
  }
  return out;
}

/** A browser asks first (OPTIONS) before some cross-site requests: that question's answer, or null. */
export function preflightHeaders(request) {
  const method = headerOf(request, "access-control-request-method");
  if (request.method !== "OPTIONS" || !method) return null;
  const headers = headerOf(request, "access-control-request-headers");
  return [
    { name: "Access-Control-Allow-Origin", value: headerOf(request, "origin") || "*" },
    { name: "Access-Control-Allow-Credentials", value: "true" },
    { name: "Access-Control-Allow-Methods", value: method },
    ...(headers ? [{ name: "Access-Control-Allow-Headers", value: headers }] : []),
  ];
}

/** A rule as an answer shows it: its body only as a size. */
export function routeRow(r) {
  const change = [r.to ? `send to ${r.to}` : "", r.headers.length ? `headers ${r.headers.map((h) => h.name).join(", ")}` : ""].filter(Boolean).join("; ");
  return {
    id: r.id, url: r.url, does: r.action === "block" ? "block" : r.action === "answer" ? `answer ${r.status}` : change || "pass on",
    ...(r.method ? { method: r.method } : {}), ...(r.tab !== null ? { tab: r.tab } : {}), ...(r.delay ? { delay: r.delay } : {}), ...(r.times !== null ? { times: r.times } : {}),
    ...(r.body !== undefined ? { bytes: Math.floor((r.body.replace(/=+$/, "").length * 3) / 4) } : {}), hits: r.hits,
  };
}

// ---- Pictures ------------------------------------------------------------------------------------

/** Page.captureScreenshot that does not hang: for a tab that is not showing the browser can wait for
 *  a frame nobody draws (105 of 336 pictures taken right after another; Dec 29 2026), and asking
 *  again brings it at once. The first answer counts. */
export function takePicture(send, params, again = [300, 900, 2700]) {
  return new Promise((yes, no) => {
    const timers = [];
    const end = (f) => (v) => { timers.forEach(clearTimeout); f(v); };
    send("Page.captureScreenshot", params).then(end(yes), end(no));
    for (const ms of again) timers.push(setTimeout(() => send("Page.captureScreenshot", params).then(end(yes), () => {}), ms));
  });
}

// ---- Text and base64 ---------------------------------------------------------------------------

export function bytesBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const utf8Base64 = (text) => bytesBase64(new TextEncoder().encode(text));

// ---- Bodies for recorded requests --------------------------------------------------------------

/** The kept body that belongs to a record: same method, address and tab, started at the same moment. */
export function bodyFor(bodies, r) {
  const url = String(r.url || "").split("#")[0];
  let best = null;
  for (const b of bodies) {
    if (b.method !== r.method || b.url !== url || (r.tabId >= 0 && b.tab !== r.tabId)) continue;
    const off = Math.abs(b.at - r.startTime);
    if (off < 3000 && (!best || off < best.off)) best = { off, b };
  }
  return best ? best.b : null;
}

/** Headers that carry a sign-in: an agent sees their length only. */
export const SECRET_HEADER = /^(cookie|set-cookie|authorization|proxy-authorization|x-api-key|x-auth-token|x-csrf-token)$/i;

/** HAR 1.2 of recorded requests (oldest first). */
export function toHar(records, bodies, version) {
  const hide = (list) => (list || []).map((h) => ({ name: h.name, value: SECRET_HEADER.test(h.name) ? `(${String(h.value ?? "").length} characters)` : String(h.value ?? "") }));
  const entries = records.map((r) => {
    const b = bodyFor(bodies, r);
    let query = [];
    try { query = [...new URL(r.url).searchParams].map(([name, value]) => ({ name, value })); } catch { /* not an address */ }
    const type = (r.requestHeaders || []).find((h) => /^content-type$/i.test(h.name));
    const sent = r.requestForm ? new URLSearchParams(Object.entries(r.requestForm).flatMap(([k, v]) => v.map((x) => [k, x]))).toString() : null;
    const line = String(r.statusLine || "").split(" ");
    return {
      startedDateTime: new Date(r.startTime).toISOString(), time: r.durationMs ?? 0,
      request: {
        method: r.method, url: r.url, httpVersion: "HTTP/1.1", cookies: [], headers: hide(r.requestHeaders), queryString: query, headersSize: -1,
        bodySize: sent !== null ? sent.length : r.requestBodyBytes ?? 0,
        ...(sent !== null ? { postData: { mimeType: type ? type.value : "", text: sent } } : {}),
      },
      response: {
        status: r.status ?? 0, statusText: line.slice(2).join(" "), httpVersion: line[0] || "HTTP/1.1", cookies: [], headers: hide(r.responseHeaders),
        content: { size: b ? b.size : r.contentLength ?? 0, mimeType: r.mime || "", ...(b && b.data !== null ? { text: b.data, ...(b.base64 ? { encoding: "base64" } : {}) } : {}) },
        redirectURL: (r.responseHeaders || []).find((h) => /^location$/i.test(h.name))?.value || "", headersSize: -1, bodySize: r.contentLength ?? -1,
      },
      cache: {}, timings: { send: 0, wait: r.durationMs ?? 0, receive: 0 },
      ...(r.ip ? { serverIPAddress: r.ip } : {}), ...(r.error ? { _error: r.error } : {}), _resourceType: r.type,
    };
  });
  return { log: { version: "1.2", creator: { name: "Gamblium", version: String(version) }, pages: [], entries } };
}

// ---- Sign-in state as a file, in Playwright's own format (storageState) --------------------------

const SAME_SITE_OUT = { no_restriction: "None", lax: "Lax", strict: "Strict", unspecified: "Lax" };
const SAME_SITE_IN = { none: "no_restriction", lax: "lax", strict: "strict" };

export const cookieOut = (c) => ({
  name: c.name, value: c.value, domain: c.domain, path: c.path, expires: c.session || !c.expirationDate ? -1 : c.expirationDate,
  httpOnly: !!c.httpOnly, secure: !!c.secure, sameSite: SAME_SITE_OUT[c.sameSite] || "Lax", ...(c.partitionKey?.topLevelSite ? { partitionKey: c.partitionKey.topLevelSite } : {}),
});

/** One cookie of a file as chrome.cookies.set takes it; null when it is not a cookie. */
export function cookieIn(c) {
  if (!c || typeof c.name !== "string" || typeof c.value !== "string" || typeof c.domain !== "string" || !c.domain) return null;
  const host = c.domain.replace(/^\./, "");
  if (!/^[a-z0-9.:[\]_-]+$/i.test(host)) return null;
  const path = typeof c.path === "string" && c.path.startsWith("/") ? c.path : "/";
  const out = { url: `${c.secure ? "https" : "http"}://${host}${path}`, name: c.name, value: c.value, path, secure: !!c.secure, httpOnly: !!c.httpOnly };
  const same = SAME_SITE_IN[String(c.sameSite || "").toLowerCase()];
  // "None" without Secure is refused by the browser.
  if (same && !(same === "no_restriction" && !c.secure)) out.sameSite = same;
  if (c.domain.startsWith(".")) out.domain = c.domain;
  if (typeof c.expires === "number" && c.expires > 0) out.expirationDate = c.expires;
  if (typeof c.partitionKey === "string" && c.partitionKey) out.partitionKey = { topLevelSite: c.partitionKey };
  return out;
}

/** Is `host` the site `domain` or under it? */
export function underDomain(host, domain) {
  const h = String(host).replace(/^\./, "").toLowerCase();
  const d = String(domain).replace(/^\./, "").toLowerCase();
  return h === d || h.endsWith("." + d);
}

/** What is wrong with a sign-in file, or null. */
export function stateError(s) {
  if (!s || typeof s !== "object" || Array.isArray(s) || (s.cookies === undefined && s.origins === undefined)) return "not a sign-in file: it holds { cookies: [...], origins: [...] }";
  if (!Array.isArray(s.cookies ?? []) || !Array.isArray(s.origins ?? [])) return "not a sign-in file: cookies and origins are lists";
  return null;
}
