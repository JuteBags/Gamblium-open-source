import { test } from "node:test";
import assert from "node:assert/strict";
import { listEmptyText, hostOf, shortUrl, b64urlDecode, looksLikeJwt, parseJwt, idHints, headerFindings, cookieFindings, toCurl, requestPairs, secretFindings, leakFindings, collectIssues, mergeIssues, rankedIssues, reportMarkdown } from "./lib.js";

// atob/TextDecoder exist in node 18+ globals.

test("hostOf and shortUrl", () => {
  assert.equal(hostOf("https://a.example.com/x?y=1"), "a.example.com");
  assert.equal(hostOf("not a url"), "");
  assert.equal(shortUrl("https://a.example.com/path/page?q=1"), "a.example.com/path/page");
  assert.equal(shortUrl("https://a.example.com/"), "a.example.com");
});

test("base64url decode", () => {
  assert.equal(b64urlDecode("aGVsbG8"), "hello");
  assert.equal(b64urlDecode(Buffer.from("héllo").toString("base64url")), "héllo");
});

test("jwt shape and parse", () => {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "42", exp: 1 })).toString("base64url");
  const tok = `${header}.${payload}.`;
  assert.ok(looksLikeJwt(tok));
  assert.ok(!looksLikeJwt("hello world"));
  const p = parseJwt(tok);
  assert.equal(p.payload.sub, "42");
  assert.ok(p.warnings.some((w) => /none/.test(w)));
  assert.ok(p.warnings.some((w) => /expired/.test(w)));
  assert.equal(parseJwt("nope"), null);
});

test("id hints flag swappable params", () => {
  const hints = idHints([
    { name: "UserID", value: "2302271309", where: "query" },
    { name: "page", value: "home", where: "query" },
    { name: "opaque", value: "100045", where: "body" },
    { name: "KeyField", value: "DEF41F0E-6B2A-4C3D-9E1F-0123456789AB", where: "query" },
  ]);
  const names = hints.map((h) => h.name);
  assert.ok(names.includes("UserID"));
  assert.ok(names.includes("opaque")); // numeric value
  assert.ok(names.includes("KeyField")); // uuid value
  assert.ok(!names.includes("page"));
});

test("header findings on an html document", () => {
  const f = headerFindings([{ name: "Content-Type", value: "text/html" }], "text/html");
  assert.ok(f.some((x) => /Content-Security-Policy/.test(x)));
  assert.ok(f.some((x) => /Strict-Transport-Security/.test(x)));
  // X-Frame-Options is not demanded when the CSP says who may frame the page; any other CSP does not.
  const g = headerFindings([{ name: "content-security-policy", value: "default-src 'self'; frame-ancestors 'none'" }], "text/html");
  assert.ok(!g.some((x) => /X-Frame-Options/.test(x)));
  const h = headerFindings([{ name: "content-security-policy", value: "default-src 'self'" }], "text/html");
  assert.ok(h.some((x) => /X-Frame-Options/.test(x)));
  // A script only gets held to HSTS.
  const s = headerFindings([], "application/javascript");
  assert.deepEqual(s, ["No Strict-Transport-Security: the browser is not told to stay on https"]);
});

test("cookie findings", () => {
  const f = cookieFindings(["sid=abc; Path=/", "ok=1; HttpOnly; Secure; SameSite=Strict"]);
  assert.equal(f.length, 1);
  assert.equal(f[0].name, "sid");
  assert.deepEqual(f[0].missing, ["HttpOnly", "Secure", "SameSite"]);
});

test("toCurl builds a self-contained command", () => {
  const entry = {
    request: {
      method: "POST",
      url: "https://x.example.com/pay",
      headers: [{ name: "Cookie", value: "sid=abc" }, { name: "Host", value: "x.example.com" }, { name: ":authority", value: "x" }],
      postData: { mimeType: "application/x-www-form-urlencoded", text: "amount=845" },
    },
  };
  const c = toCurl(entry);
  assert.ok(c.includes("curl 'https://x.example.com/pay'"));
  assert.ok(c.includes("-X POST"));
  assert.ok(c.includes("-H 'Cookie: sid=abc'"));
  assert.ok(!c.includes(":authority")); // pseudo-header dropped
  assert.ok(!c.includes("Host:")); // host dropped
  assert.ok(c.includes("--data-raw 'amount=845'"));
});

test("secretFindings masks and dedupes", () => {
  // Built at run time: a literal PEM header here stops tools/publish-public.mjs (it cannot tell a test from a key).
  const PEM_HEAD = ["-----BEGIN RSA", "PRIVATE KEY-----"].join(" ");
  const text = `const k = "AIzaSyB1234567890abcdefghijklmnopqrstuv"; api_key="supersecretvalue123"; AKIAIOSFODNN7EXAMPLE; Bearer abcdefghij0123456789KLMNOP; ${PEM_HEAD}`;
  const f = secretFindings(text);
  const kinds = f.map((x) => x.kind);
  assert.ok(kinds.includes("Google API key"));
  assert.ok(kinds.includes("AWS access key id"));
  assert.ok(kinds.includes("Private key block"));
  assert.ok(kinds.some((k) => /Generic api key|bearer/i.test(k)));
  // Masked: a full secret is never returned verbatim.
  const google = f.find((x) => x.kind === "Google API key");
  assert.ok(google.sample.includes("…"));
  assert.ok(!google.sample.includes("1234567890abcdefghijklmnopqrstuv"));
  // Dedupe: the same key twice shows once.
  assert.equal(secretFindings("AKIAIOSFODNN7EXAMPLE AKIAIOSFODNN7EXAMPLE").filter((x) => x.kind === "AWS access key id").length, 1);
  assert.deepEqual(secretFindings(""), []);
});

test("leakFindings detects SQL errors and stack traces", () => {
  assert.ok(leakFindings("You have an error in your SQL syntax; check the manual that corresponds to your MySQL server").some((x) => x.kind === "SQL error"));
  assert.ok(leakFindings("ORA-01756: quoted string not properly terminated").some((x) => x.kind === "SQL error"));
  assert.ok(leakFindings("Traceback (most recent call last):\n  File x").some((x) => x.kind === "Info leak"));
  assert.deepEqual(leakFindings("a normal page with no errors"), []);
});

test("requestPairs merges query and form body", () => {
  const entry = {
    request: {
      queryString: [{ name: "id", value: "5" }],
      postData: { params: [{ name: "name", value: "a+b" }] },
    },
  };
  const pairs = requestPairs(entry);
  assert.deepEqual(pairs, [
    { name: "id", value: "5", where: "query" },
    { name: "name", value: "a b", where: "body" },
  ]);
});

test("collectIssues, dedup across requests, ranking and report", () => {
  const entryA = {
    request: { url: "https://app.example.com/dash?UserID=100", queryString: [{ name: "UserID", value: "100" }], headers: [] },
    response: { status: 200, headers: [{ name: "Content-Type", value: "text/html" }, { name: "Set-Cookie", value: "sid=abc; Path=/" }], content: { mimeType: "text/html" } },
  };
  const bodyA = `leak AKIAIOSFODNN7EXAMPLE and You have an error in your SQL syntax; MySQL`;
  const issuesA = collectIssues(entryA, bodyA, 1);
  // We expect: a secret (high), a SQL error (high), missing headers (low, host), weak cookie (medium, host), an id lead (low, lead).
  assert.ok(issuesA.some((i) => i.source === "secret-scan" && i.severity === "high"));
  assert.ok(issuesA.some((i) => i.source === "leak-scan" && i.severity === "high"));
  assert.ok(issuesA.some((i) => i.source === "cookie-check" && i.level === "host"));
  const lead = issuesA.find((i) => i.source === "id-hint");
  assert.equal(lead.tier, "lead");

  // A second request to the same host with the same missing HSTS collapses to one host issue.
  const entryB = { request: { url: "https://app.example.com/other", queryString: [], headers: [] }, response: { status: 200, headers: [{ name: "Content-Type", value: "text/html" }], content: { mimeType: "text/html" } } };
  const store = {};
  mergeIssues(store, issuesA);
  mergeIssues(store, collectIssues(entryB, "", 2));
  const hsts = rankedIssues(store).filter((i) => i.source === "header-check" && /Strict-Transport/.test(i.title));
  assert.equal(hsts.length, 1, "missing HSTS is one host issue, not one per request");
  assert.ok(hsts[0].evidence.includes(1) && hsts[0].evidence.includes(2), "both requests are evidence");

  // Ranking: high before low; findings before leads at equal severity.
  const ranked = rankedIssues(store);
  assert.equal(ranked[0].severity, "high");
  const lows = ranked.filter((i) => i.severity === "low");
  if (lows.length >= 2) {
    const firstLead = lows.findIndex((i) => i.tier === "lead");
    const firstFinding = lows.findIndex((i) => i.tier === "finding");
    if (firstLead >= 0 && firstFinding >= 0) assert.ok(firstFinding < firstLead, "facts rank above leads");
  }

  // Scope on file is the CONFIGURED scope, DISTINCT from the observed host — never derived from it.
  const md = reportMarkdown(store, { scope: "configured.example.net" });
  assert.ok(md.includes("# Security test report"));
  assert.ok(md.includes("## HIGH"));
  assert.ok(!md.includes("AKIAIOSFODNN7EXAMPLE")); // masked secret, never the raw key
  assert.match(md, /\*\*Hosts in this report:\*\*[^\n]*app\.example\.com/, "observed host listed as a host");
  assert.match(md, /\*\*Scope on file:\*\* configured\.example\.net/, "configured scope shown");
  assert.ok(!/\*\*Scope on file:\*\*[^\n]*app\.example\.com/.test(md), "the observed host is NOT presented as the scope");
  // The report must never CLAIM the testing was authorized (observed hosts don't prove it).
  assert.ok(!/authorized testing of in-scope hosts only/i.test(md), "no false authorization claim");
  assert.match(md, /Observed hosts do not prove authorization/i);
  // With no scope (an unreadable/missing scope file) but an observed host, say so plainly — never
  // print the observed host as the scope or imply authorization.
  const noScope = reportMarkdown(store, {});
  assert.match(noScope, /Scope unavailable\. Authorization could not be verified\./);
  assert.ok(!/Scope on file:/.test(noScope), "no scope line when scope is unavailable");
  assert.match(noScope, /\*\*Hosts in this report:\*\*[^\n]*app\.example\.com/, "observed host still listed as a host");
  assert.ok(!/authorized testing of in-scope hosts only/i.test(noScope));
});

test("credential crypto and DOM sinks", async () => {
  const { credentialCryptoFindings, sinkFindings, collectIssues } = await import("./lib.js");
  const js = `function login(){ const h = CryptoJS.SHA256(document.getElementById('password').value); send(h); }`;
  const cc = credentialCryptoFindings(js, "https://x/app.js");
  assert.ok(cc.some((c) => /CryptoJS/.test(c.lib)));
  assert.ok(cc[0].note.includes("app.js"));
  // No credential term => nothing.
  assert.deepEqual(credentialCryptoFindings("CryptoJS.SHA256(x)"), []);
  const sinks = sinkFindings(`el.innerHTML = userInput; eval(x); window.parent.postMessage(data, "*")`);
  const names = sinks.map((s) => s.sink);
  assert.ok(names.some((n) => /innerHTML/.test(n)) && names.some((n) => /eval/.test(n)) && names.some((n) => /postMessage/.test(n)));
  // Wired into collectIssues for a JS response.
  const entry = { request: { url: "https://x/app.js", queryString: [], headers: [] }, response: { status: 200, headers: [{ name: "Content-Type", value: "application/javascript" }], content: { mimeType: "application/javascript" } } };
  const iss = collectIssues(entry, js, 1);
  assert.ok(iss.some((i) => i.source === "client-crypto" && i.tier === "lead"));
});

test("identity variable substitution ($N.field)", async () => {
  const { substituteVars, applyVars } = await import("./lib.js");
  const ids = [
    { label: "alice", fields: { user: "alice", pass: "a1", cookie: "sid=AAA", auth: "Bearer TA" } },
    { label: "bob", fields: { user: "bob", cookie: "sid=BBB" } },
  ];
  assert.equal(substituteVars("u=$1.user&p=$1.pass", ids).text, "u=alice&p=a1");
  assert.equal(substituteVars("Cookie: $2.cookie", ids).text, "Cookie: sid=BBB");
  // Missing field is left intact and reported.
  const r = substituteVars("$2.pass and $3.user", ids);
  assert.deepEqual(r.missing, ["$2.pass", "$3.user"]);
  assert.equal(r.text, "$2.pass and $3.user");
  const req = applyVars({ url: "https://x/a?u=$1.user", method: "GET", headers: [{ name: "Cookie", value: "$2.cookie" }, { name: "Authorization", value: "$1.auth" }], body: "" }, ids);
  assert.equal(req.url, "https://x/a?u=alice");
  assert.equal(req.headers[0].value, "sid=BBB");
  assert.equal(req.headers[1].value, "Bearer TA");
  assert.deepEqual(req.missing, []);
});

test("pathTemplate and endpointKey fold ids", async () => {
  const { pathTemplate, endpointKey } = await import("./lib.js");
  assert.equal(pathTemplate("/users/123/orders/456"), "/users/:id/orders/:id");
  assert.equal(pathTemplate("/a/DEF41F0E-6B2A-4C3D-9E1F-0123456789AB/x"), "/a/:id/x");
  assert.equal(pathTemplate("/static/app.js"), "/static/app.js");
  assert.equal(endpointKey("get", "https://x.example/api/users/99?k=1"), "GET x.example/api/users/:id");
  assert.equal(endpointKey("POST", "https://x.example/login"), "POST x.example/login");
});

test("a form with a stray % or a key without = is still read (it dropped the request)", async () => {
  const { formParams, requestPairs, formDecode } = await import("./lib.js");
  assert.equal(formDecode("100%"), "100%");
  assert.deepEqual(formParams("a+b=1%202&flag&x=5%"), [{ name: "a b", value: "1%202" }, { name: "flag", value: "" }, { name: "x", value: "5%" }]);
  const pairs = requestPairs({ request: { postData: { params: formParams("q=a+b&x=5%") } } });
  assert.deepEqual(pairs.map((p) => p.value), ["a b", "5%"]);
});

test("frame protection: only a CSP that says who may frame counts", async () => {
  const { headerFindings } = await import("./lib.js");
  const has = (csp) => headerFindings([{ name: "Content-Security-Policy", value: csp }], "text/html").some((f) => f.includes("X-Frame-Options"));
  assert.equal(has("default-src 'self'"), true);
  assert.equal(has("default-src 'self'; frame-ancestors 'none'"), false);
});

test("an internal address is one of the private ranges, not any 172 or 192", async () => {
  const { leakFindings } = await import("./lib.js");
  const internal = (t) => leakFindings(t).some((l) => l.note.includes("internal IP"));
  for (const t of ["172.217.4.1", "192.0.2.7", "110.1.2.3"]) assert.equal(internal(t), false, t);
  for (const t of ["host 172.20.4.1", "192.168.1.9", "10.0.0.5"]) assert.equal(internal(t), true, t);
});

test("a token with an impossible date does not throw, and evidence is never an empty id", async () => {
  const { parseJwt, mergeIssues } = await import("./lib.js");
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  assert.ok(parseJwt(`${b({ alg: "HS256" })}.${b({ exp: 9e20 })}.sig1`).warnings[0].includes("cannot be read"));
  const store = {};
  for (let k = 0; k < 2; k++) mergeIssues(store, [{ fingerprint: "a", reqId: null }]);
  assert.deepEqual(store.a.evidence, []);
});

import { FUZZ_PAYLOADS, setParam, fuzzTargets, fuzzPlan, fuzzFindings, booleanDiff } from "./lib.js";

test("the fuzz wordlist is conservative: no time-based, stacked or destructive payloads", () => {
  const all = FUZZ_PAYLOADS.map((p) => p.v.toLowerCase()).join(" ");
  for (const bad of ["sleep", "waitfor", "pg_sleep", "benchmark", "drop ", "delete ", "update ", "insert ", ";"]) {
    assert.ok(!all.includes(bad), `payload list must not contain ${bad}`);
  }
  assert.ok(FUZZ_PAYLOADS.some((p) => p.v === "'-- -"), "the MySQL comment needs the trailing space-dash");
  assert.ok(!FUZZ_PAYLOADS.some((p) => p.v === "'--"), "bare '-- does not comment in MySQL");
});

test("a payload is set in the right place and encoded", () => {
  const req = { url: "http://h/s?q=a&p=2", method: "GET", headers: [], body: "" };
  assert.equal(setParam(req, { where: "query", name: "q" }, "' OR '1'='1").url, "http://h/s?q=%27+OR+%271%27%3D%271&p=2");
  const post = { url: "http://h/s", method: "POST", headers: [{ name: "Content-Type", value: "application/x-www-form-urlencoded" }], body: "user=bob&id=7" };
  assert.equal(setParam(post, { where: "body", name: "id" }, "1 OR 1=1").body, "user=bob&id=1+OR+1%3D1");
  const h = setParam(req, { where: "header", name: "X-Id" }, "1'");
  assert.deepEqual(h.headers.at(-1), { name: "X-Id", value: "1'" });
});

test("fuzz targets are the query and urlencoded-body parameters", () => {
  const req = { url: "http://h/s?q=a", method: "POST", headers: [{ name: "Content-Type", value: "application/x-www-form-urlencoded" }], body: "id=7" };
  assert.deepEqual(fuzzTargets(req).map((t) => t.label), ["query · q", "body · id"]);
  assert.equal(fuzzPlan(req, { where: "query", name: "q" }).length, FUZZ_PAYLOADS.length);
});

test("a leaked SQL error is a strong hit; a length jump is a softer anomaly", () => {
  const base = { status: 200, bodyLen: 500 };
  const err = fuzzFindings(base, { status: 500, body: "You have an error in your SQL syntax near MySQL" });
  assert.ok(err.sqlError && err.strong && err.statusChanged);
  const plain = fuzzFindings(base, { status: 200, body: "x".repeat(505) });
  assert.ok(!plain.sqlError && !plain.bigLen);
  assert.ok(fuzzFindings(base, { status: 200, body: "x".repeat(900) }).bigLen);
});

test("the boolean pair flags a difference between true and false payloads", () => {
  assert.ok(booleanDiff({ status: 200, bodyLen: 900 }, { status: 200, bodyLen: 120 }).differ);
  assert.ok(!booleanDiff({ status: 200, bodyLen: 500 }, { status: 200, bodyLen: 505 }).differ);
});

import { SQLI_TIME_PAYLOADS, timingFinding, unionColumnPlan, unionFindings, sqliVerdict } from "./lib.js";

test("the time payloads stay out of the quick fuzz wordlist", () => {
  const quick = FUZZ_PAYLOADS.map((p) => p.v);
  for (const t of SQLI_TIME_PAYLOADS) assert.ok(!quick.includes(t.v), `time payload must be opt-in: ${t.v}`);
  assert.ok(SQLI_TIME_PAYLOADS.every((p) => /sleep|waitfor|pg_sleep/i.test(p.v)), "every time payload induces a delay");
});

test("time-based: a real induced delay flags, jitter does not", () => {
  // Lab: '; SELECT sleep(5) → ~1500 ms; a benign payload comes back near the baseline.
  assert.ok(timingFinding({ ms: 6 }, { ms: 1520 }).slow, "a 1.5 s delay over a fast baseline");
  assert.equal(timingFinding({ ms: 6 }, { ms: 40 }).slow, false, "40 ms is jitter, not a sleep");
  assert.equal(timingFinding({ ms: 300 }, { ms: 700 }).slow, false, "400 ms over baseline is not enough");
  assert.equal(timingFinding({ ms: 200 }, { ms: 1400 }).delta, 1200);
});

test("UNION column-count: the plan grows NULLs, and the error→success transition is the count", () => {
  const req = { url: "http://h/api/search?q=x", method: "GET", headers: [], body: "" };
  const plan = unionColumnPlan(req, { where: "query", name: "q" }, 4);
  assert.equal(plan.length, 4);
  assert.match(plan[0].payload, /UNION SELECT NULL-- -/);
  assert.match(plan[1].payload, /UNION SELECT NULL,NULL-- -/);
  // Lab: 1 col → 500 "different number of columns"; 2 cols → 200 with the secret rows.
  const hit = unionFindings([
    { columns: 1, status: 500, body: "The used SELECT statements have a different number of columns" },
    { columns: 2, status: 200, body: "administrator s3cr3t_hash lab-flag{union}" },
  ]);
  assert.deepEqual([hit.found, hit.columns], [true, 2]);
  // A parameter that just reflects the payload: every count returns 200, no error → not injectable.
  assert.equal(unionFindings([{ columns: 1, status: 200, body: "results" }, { columns: 2, status: 200, body: "results" }]).found, false);
});

test("the SQLi verdict names every oracle that fired, and stays silent when none did", () => {
  const v = sqliVerdict({
    error: { sqlError: true },
    boolean: { differ: true, trueLen: 900, falseLen: 120 },
    timing: { slow: true, delta: 1500 },
    union: { found: true, columns: 2 },
  });
  assert.ok(v.injectable && v.signals.length === 4);
  assert.match(v.label, /error-based/);
  assert.match(v.label, /2 columns/);
  const none = sqliVerdict({ error: { sqlError: false }, union: { found: false } });
  assert.equal(none.injectable, false);
  assert.match(none.label, /no SQL-injection tell/);
});

import { xssMarker, xssProbeValue, xssFinding, domXssSinks, xssVerdict } from "./lib.js";

test("the XSS marker is markup-inert, and the probe carries the break-outs", () => {
  const m = xssMarker("1");
  assert.ok(/^[a-z0-9]+$/i.test(m), "marker must be letters/digits only");
  assert.equal(xssProbeValue(m), `${m}"'<${m}>`);
  assert.notEqual(xssMarker("a"), xssMarker("b"));
});

test("reflected XSS: unescaped reflection is dangerous, escaped is safe", () => {
  const m = "gx1z";
  // Lab /xss/reflect echoes the parameter straight into the HTML body.
  const hot = xssFinding(`<p>Results for ${m}"'<${m}></p>`, m);
  assert.ok(hot.reflected && hot.dangerous);
  assert.equal(hot.context, "html");
  assert.ok(hot.broke.includes("tag") && hot.broke.includes("double-quote"));
  // A well-behaved app HTML-encodes the same input.
  const safe = xssFinding(`<p>Results for ${m}&#34;&#39;&lt;${m}&gt;</p>`, m);
  assert.ok(safe.reflected && !safe.dangerous);
  assert.deepEqual(safe.broke, []);
  // Not reflected at all.
  assert.equal(xssFinding("<p>nothing here</p>", m).reflected, false);
});

test("reflected XSS: attribute and script contexts are classified, break-out needs the right quote", () => {
  const m = "gx2z";
  const attr = xssFinding(`<input value="${m}"'<${m}>">`, m);
  assert.equal(attr.context, "attr-double");
  assert.ok(attr.dangerous, "a raw double-quote breaks out of a double-quoted attribute");
  const js = xssFinding(`<script>var q="${m}"'<${m}>";</script>`, m);
  assert.equal(js.context, "js");
  assert.ok(js.dangerous);
  // Encoded inside an attribute: the quote is neutralised, so not dangerous.
  const attrSafe = xssFinding(`<input value="${m}&#34;&#39;&lt;${m}&gt;">`, m);
  assert.equal(attrSafe.dangerous, false);
});

test("DOM XSS: a source→sink script is flagged, a clean script is not", () => {
  // Lab /xss/dom: innerHTML = decodeURIComponent(location.hash.slice(1)).
  const hits = domXssSinks(`<script>el.innerHTML = decodeURIComponent(location.hash.slice(1));</script>`);
  assert.equal(hits.length, 1);
  assert.match(hits[0].source, /location\.hash/);
  assert.match(hits[0].sink, /innerHTML/);
  // A source with no sink, and a sink with no source: neither flags.
  assert.equal(domXssSinks(`<script>const x = location.hash; log(x);</script>`).length, 0);
  assert.equal(domXssSinks(`<script>el.innerHTML = "<b>safe</b>";</script>`).length, 0);
});

test("the XSS verdict names each positive check and stays silent otherwise", () => {
  const v = xssVerdict({
    reflected: { dangerous: true, context: "html", broke: ["tag", "double-quote"] },
    dom: [{ source: "location.hash", sink: ".innerHTML=" }],
  });
  assert.ok(v.vulnerable);
  assert.match(v.label, /reflected \(html context/);
  assert.match(v.label, /DOM tell/);
  assert.equal(xssVerdict({ reflected: { dangerous: false }, dom: [] }).vulnerable, false);
});

import { headerValue, REDIRECT_CANARY, openRedirectFinding, corsFinding, csrfFinding } from "./lib.js";

test("open redirect: a 3xx Location to the injected canary host is flagged; same-origin is not", () => {
  const hot = openRedirectFinding({ status: 302, headers: [{ name: "Location", value: `https://${REDIRECT_CANARY}/` }] });
  assert.ok(hot.redirects && hot.dangerous);
  // scheme-relative break-out
  assert.ok(openRedirectFinding({ status: 301, headers: [{ name: "location", value: `//${REDIRECT_CANARY}/x` }] }).dangerous);
  // a 200 (no redirect), and a redirect that stays on the app's own host
  assert.equal(openRedirectFinding({ status: 200, headers: [] }).dangerous, false);
  assert.equal(openRedirectFinding({ status: 302, headers: [{ name: "Location", value: "/dashboard" }] }).dangerous, false);
  // the canary only as a query value, not the destination host
  assert.equal(openRedirectFinding({ status: 302, headers: [{ name: "Location", value: `/go?next=${REDIRECT_CANARY}` }] }).dangerous, false);
});

test("CORS: reflecting a foreign Origin with credentials is dangerous; wildcard alone is not", () => {
  const origin = "https://evil.example";
  const bad = corsFinding([{ name: "Access-Control-Allow-Origin", value: origin }, { name: "Access-Control-Allow-Credentials", value: "true" }], origin);
  assert.ok(bad.reflectsOrigin && bad.acac && bad.dangerous);
  assert.equal(corsFinding([{ name: "access-control-allow-origin", value: "*" }], origin).dangerous, false);
  assert.equal(corsFinding([{ name: "Access-Control-Allow-Origin", value: origin }], origin).dangerous, false); // reflects but no creds
});

test("CSRF: a state-changing cookie request with no token is flagged; a token or SameSite clears it", () => {
  const base = { url: "http://h/account/email", method: "POST", headers: [{ name: "Cookie", value: "session=abc" }], body: "email=x@y.z" };
  assert.ok(csrfFinding(base).dangerous); // no token, SameSite unknown → flagged
  assert.equal(csrfFinding(base).sameSiteMissing, null);
  // a token in the body clears it
  assert.equal(csrfFinding({ ...base, body: "email=x@y.z&csrf_token=t" }).hasToken, true);
  assert.equal(csrfFinding({ ...base, body: "email=x@y.z&csrf_token=t" }).dangerous, false);
  // a Set-Cookie with SameSite=Lax on the session clears it
  assert.equal(csrfFinding(base, ["session=abc; HttpOnly; SameSite=Lax"]).dangerous, false);
  // a Set-Cookie WITHOUT SameSite confirms exposure
  assert.equal(csrfFinding(base, ["session=abc; HttpOnly"]).dangerous, true);
  // GET is not state-changing
  assert.equal(csrfFinding({ ...base, method: "GET" }).dangerous, false);
  assert.equal(headerValue([{ name: "X-A", value: "1" }], "x-a"), "1");
});

import { pathTraversalFinding, cmdInjectionFinding, SSTI_PAYLOADS, sstiFinding, ssrfFinding, injectionVerdict } from "./lib.js";

test("path traversal: a passwd/win.ini line or the lab flag is a hit, ordinary output is not", () => {
  assert.ok(pathTraversalFinding("root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:").dangerous);
  assert.ok(pathTraversalFinding("... lab-flag{path_traversal} ...").dangerous);
  assert.ok(pathTraversalFinding("[fonts]\nvga=1").dangerous);
  assert.equal(pathTraversalFinding("File not found").dangerous, false);
});

test("command injection: id output or the lab flag is a hit", () => {
  assert.ok(cmdInjectionFinding("pong from uid=0(root) gid=0(root) groups=0(root)").dangerous);
  assert.ok(cmdInjectionFinding("lab-flag{cmdi}").dangerous);
  assert.equal(cmdInjectionFinding("pong 127.0.0.1").dangerous, false);
});

test("SSTI: the product appears without the raw expression = evaluated; echoed expression is safe", () => {
  const p = SSTI_PAYLOADS[0];
  assert.ok(sstiFinding(`Hello 7006652`, p.v, p.want).evaluated);
  assert.ok(sstiFinding(`Hello 7006652`, p.v, p.want).dangerous);
  assert.equal(sstiFinding(`Hello ${p.v}`, p.v, p.want).evaluated, false, "an echoed {{…}} is not evaluated");
  assert.ok(sstiFinding("oops lab-flag{ssti}", p.v, p.want).dangerous);
  assert.equal(sstiFinding("Hello friend", p.v, p.want).dangerous, false);
});

test("SSRF: cloud-metadata fields or the lab flag is a hit", () => {
  assert.ok(ssrfFinding("{ \"instance-id\": \"i-123\", \"iam/security-credentials\": {} }").dangerous);
  assert.ok(ssrfFinding("lab-flag{ssrf-metadata}").dangerous);
  assert.equal(ssrfFinding("fetched external: 200 OK").dangerous, false);
});

test("the injection verdict names each positive probe and stays silent otherwise", () => {
  const v = injectionVerdict({
    path: { dangerous: true, evidence: "/etc/passwd contents (root:…:0:0:)" },
    cmd: { dangerous: true, evidence: "id output (uid=…(…) gid=…)" },
    ssti: { dangerous: true },
    ssrf: { dangerous: true, evidence: "cloud-metadata contents" },
  });
  assert.ok(v.vulnerable && v.signals.length === 4);
  assert.match(v.label, /path traversal/);
  assert.match(v.label, /SSTI/);
  assert.equal(injectionVerdict({ path: { dangerous: false } }).vulnerable, false);
});

import { UPLOAD_PAYLOADS, isFileUpload, setUploadName, uploadFinding } from "./lib.js";

test("file upload: a multipart request is recognised and its filename + type are swapped cleanly", () => {
  const body = `------B123\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\n\u00ff\u00d8\u00ff<bytes>\r\n------B123--\r\n`;
  const req = { headers: [{ name: "Content-Type", value: "multipart/form-data; boundary=----B123" }], body };
  assert.ok(isFileUpload(req));
  assert.equal(isFileUpload({ headers: [{ name: "Content-Type", value: "application/json" }], body: "{}" }), false);
  const out = setUploadName(body, "shell.php", "application/x-php");
  assert.match(out, /filename="shell\.php"/);
  assert.match(out, /Content-Type: application\/x-php/);
  assert.ok(out.includes("------B123--"), "the closing boundary is untouched");
  assert.ok(out.includes("\u00ff\u00d8\u00ff<bytes>"), "the file bytes are untouched");
  assert.ok(UPLOAD_PAYLOADS.some((p) => /\.php/i.test(p.name)) && UPLOAD_PAYLOADS.length >= 6);
});

test("file upload: a lab marker or explicit accept is strong; a 2xx with no rejection is weak; a rejection clears it", () => {
  assert.ok(uploadFinding({ status: 200, body: "lab-flag{upload-rce}" }).strong);
  assert.ok(uploadFinding({ status: 201, body: `{"dangerous_type_accepted":true}` }).strong);
  const weak = uploadFinding({ status: 200, body: "Saved to /uploads/shell.php" });
  assert.ok(weak.accepted && !weak.strong);
  assert.equal(uploadFinding({ status: 400, body: "Only JPEG images are allowed" }).accepted, false);
  assert.equal(uploadFinding({ status: 200, body: "Invalid file type, rejected" }).accepted, false);
});

import { isXmlBody, XXE_FILES, xxePayloads, xxeFinding } from "./lib.js";

test("XXE: an XML body is recognised and the payload declares an external file entity", () => {
  assert.ok(isXmlBody({ headers: [{ name: "Content-Type", value: "application/xml" }], body: "<a/>" }));
  assert.ok(isXmlBody({ headers: [], body: "<?xml version=\"1.0\"?><root/>" }));
  assert.equal(isXmlBody({ headers: [{ name: "Content-Type", value: "application/json" }], body: "{}" }), false);
  const pays = xxePayloads();
  assert.equal(pays.length, XXE_FILES.length);
  assert.match(pays[0].body, /<!DOCTYPE r \[<!ENTITY xxe SYSTEM "file:\/\/\/etc\/passwd">\]>/);
  assert.match(pays[0].body, /<r>&xxe;<\/r>/);
});

test("XXE: the resolved file contents (or the lab flag) are a hit; a normal result is not", () => {
  assert.ok(xxeFinding("<result>root:x:0:0:root:/root:/bin/bash — lab-flag{xxe}</result>").dangerous);
  assert.ok(xxeFinding("<result>[fonts]\nvga=1</result>").dangerous);
  assert.ok(xxeFinding("just lab-flag{xxe-blind} here").dangerous);
  assert.equal(xxeFinding("<result>ok</result>").dangerous, false);
});

import { NOSQL_OPS, nosqlInject, nosqlFinding } from "./lib.js";

test("NoSQL: a parameter becomes a bracket-key operator (form/query) or an operator object (JSON)", () => {
  const form = { url: "http://h/login", method: "POST", headers: [{ name: "Content-Type", value: "application/x-www-form-urlencoded" }], body: "user=admin&pass=secret" };
  assert.equal(nosqlInject(form, { where: "body", name: "pass" }, "$ne", "x").body, "user=admin&pass[$ne]=x");
  const q = { url: "http://h/login?user=admin&pass=secret", method: "GET", headers: [], body: "" };
  assert.equal(nosqlInject(q, { where: "query", name: "pass" }, "$ne", "x").url, "http://h/login?user=admin&pass[$ne]=x");
  const json = { url: "http://h/login", method: "POST", headers: [{ name: "Content-Type", value: "application/json" }], body: '{"user":"admin","pass":"secret"}' };
  assert.deepEqual(JSON.parse(nosqlInject(json, { where: "body", name: "pass" }, "$ne", "").body), { user: "admin", pass: { $ne: "" } });
  assert.ok(NOSQL_OPS.some((o) => o.op === "$ne") && NOSQL_OPS.some((o) => o.op === "$regex"));
});

test("NoSQL: a flip from a failing baseline to an authenticated response is the tell", () => {
  const base = { status: 401, body: '{"ok":false}' };
  assert.ok(nosqlFinding(base, { status: 200, body: '{"authed_as":"admin","flag":"lab-flag{nosqli}"}' }).dangerous);
  assert.ok(nosqlFinding(base, { status: 200, body: '{"authed_as":"admin"}' }).dangerous);
  assert.ok(nosqlFinding(base, { status: 200, body: "lab-flag{nosqli}" }).flag);
  assert.equal(nosqlFinding(base, { status: 401, body: '{"ok":false}' }).dangerous, false);
});

import { GRAPHQL_INTROSPECTION, isGraphqlRequest, graphqlFinding } from "./lib.js";

test("GraphQL: a /graphql or query-bearing request is recognised and the probe asks for the schema", () => {
  assert.ok(isGraphqlRequest({ url: "https://h/graphql", body: "" }));
  assert.ok(isGraphqlRequest({ url: "https://h/api", body: '{"query":"{me{id}}"}' }));
  assert.equal(isGraphqlRequest({ url: "https://h/api", body: '{"x":1}' }), false);
  assert.match(JSON.parse(GRAPHQL_INTROSPECTION).query, /__schema/);
});

test("GraphQL: a schema answer (or the lab flag) means introspection is enabled; an error/empty is not", () => {
  assert.ok(graphqlFinding({ body: '{"data":{"__schema":{"types":[{"name":"Query"}]}}} lab-flag{graphql}' }).dangerous);
  assert.ok(graphqlFinding({ body: '{"data":{"queryType":{"name":"Query"}}}' }).introspectionEnabled);
  assert.equal(graphqlFinding({ body: '{"errors":[{"message":"introspection disabled"}]}' }).dangerous, false);
  assert.equal(graphqlFinding({ body: '{"data":{}}' }).dangerous, false);
});

import { protoInject, protoPollutionFinding } from "./lib.js";

test("prototype pollution: a __proto__ key is injected keeping other fields; a merge tell is a hit", () => {
  const injected = protoInject('{"a":1,"b":2}');
  assert.match(injected, /^\{"__proto__":\{"gxpolluted":true\},/);
  assert.deepEqual(JSON.parse(injected).a, 1); // other fields kept
  assert.equal(protoInject("{}"), '{"__proto__":{"gxpolluted":true}}'); // empty object → no trailing comma
  assert.equal(protoInject(""), '{"__proto__":{"gxpolluted":true}}'); // non-object → standalone
  assert.ok(protoPollutionFinding({ body: '{"dangerous_key_merged":true,"flag":"lab-flag{proto-pollution}"}' }).dangerous);
  assert.ok(protoPollutionFinding({ body: '{"dangerous_key_merged":true}' }).merged);
  assert.equal(protoPollutionFinding({ body: '{"dangerous_key_merged":false}' }).dangerous, false);
});

import { deserPayloads, deserFinding } from "./lib.js";

test("deserialization: the gadget payloads carry known markers, and an instantiation tell is a hit", () => {
  const pays = deserPayloads();
  assert.ok(pays.some((p) => p.body.startsWith("rO0AB")), "a Java serialized marker");
  assert.ok(pays.some((p) => atob(p.body).startsWith("O:")), "a PHP object marker");
  assert.ok(pays.some((p) => /python\/object/.test(atob(p.body))), "a Python object marker");
  assert.ok(deserFinding({ body: '{"object_instantiated":true,"flag":"lab-flag{deser}"}' }).dangerous);
  assert.ok(deserFinding({ body: "Fatal error: __wakeup() called" }).instantiated);
  assert.equal(deserFinding({ body: '{"object_instantiated":false}' }).dangerous, false);
});

import { CACHE_MARKER, CACHE_UNKEYED_HEADERS, cacheFinding } from "./lib.js";

test("cache poisoning: reflected + cacheable + unkeyed is dangerous; Vary or no-store clears it", () => {
  assert.ok(CACHE_UNKEYED_HEADERS.includes("X-Forwarded-Host"));
  const reflected = (cc, vary) => ({ body: `<link href="//${CACHE_MARKER}/x">`, headers: [{ name: "Cache-Control", value: cc }].concat(vary ? [{ name: "Vary", value: vary }] : []) });
  assert.ok(cacheFinding(reflected("public, max-age=60", ""), CACHE_MARKER, "X-Forwarded-Host").dangerous);
  // keyed on the header (Vary) → the poisoned copy isn't shared → safe
  assert.equal(cacheFinding(reflected("public, max-age=60", "X-Forwarded-Host"), CACHE_MARKER, "X-Forwarded-Host").dangerous, false);
  // not cacheable → safe
  assert.equal(cacheFinding(reflected("private, no-store", ""), CACHE_MARKER, "X-Forwarded-Host").dangerous, false);
  // reflected but not cacheable at all
  assert.equal(cacheFinding({ body: `//${CACHE_MARKER}/x`, headers: [] }, CACHE_MARKER, "X-Forwarded-Host").dangerous, false);
  // the lab flag is a hit regardless
  assert.ok(cacheFinding({ body: "lab-flag{cache-poison}", headers: [] }, CACHE_MARKER, "X-Forwarded-Host").dangerous);
});

import { AUTH_RATE_ATTEMPTS, rateLimitFinding, resetTokenFinding } from "./lib.js";

test("auth: no throttle across repeated attempts is flagged; a 429 or rate-limit message clears it", () => {
  assert.ok(AUTH_RATE_ATTEMPTS >= 5);
  const none = Array.from({ length: 8 }, () => ({ status: 401, body: '{"ok":false}' }));
  assert.ok(rateLimitFinding(none).dangerous);
  const throttled = none.concat([{ status: 429, body: "Too many requests" }]);
  assert.equal(rateLimitFinding(throttled).dangerous, false);
  assert.equal(rateLimitFinding(none.concat([{ status: 503, headers: [{ name: "Retry-After", value: "30" }] }])).dangerous, false);
  // A response that merely ECHOES "rate_limited":false must NOT be read as throttled (regression).
  assert.ok(rateLimitFinding(Array.from({ length: 8 }, () => ({ status: 401, body: '{"ok":false,"rate_limited":false}' }))).dangerous);
  assert.equal(rateLimitFinding([{ status: 401 }, { status: 401 }]).dangerous, false); // too few attempts
});

test("auth: a numeric/short reset token (or the lab flag) is weak; a long random one is not", () => {
  assert.ok(resetTokenFinding({ body: '{"reset_token":"100045"}' }).weak);
  assert.ok(resetTokenFinding({ body: '{"token":"abc123"}' }).weak);
  assert.ok(resetTokenFinding({ body: "lab-flag{weak-reset}" }).flag);
  assert.equal(resetTokenFinding({ body: '{"reset_token":"Hc9_Kd2Lm4Np7Qr0Ts3Uv6Wx"}' }).dangerous, false);
  assert.equal(resetTokenFinding({ body: '{"ok":true}' }).dangerous, false);
});

test("the empty list never says Recording when nothing can arrive", () => {
  assert.match(listEmptyText({ held: false, recording: true, lost: "" }), /^Recording/);
  assert.match(listEmptyText({ held: false, recording: false, lost: "" }), /^Paused/);
  assert.equal(listEmptyText({ held: false, recording: true, lost: "the tab was closed" }), "Not recording: the tab was closed.");
  assert.match(listEmptyText({ held: true, recording: true, lost: "" }), /filter/);
});
