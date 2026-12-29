import test from "node:test";
import assert from "node:assert/strict";
import { answerHeaders, bodyFor, cookieIn, cookieOut, makeRoute, parseHeaders, preflightHeaders, routeFor, routeRow, stateError, takePicture, toHar, underDomain, urlFits, urlPattern } from "./agentformats.js";
import { traceHtml } from "./tracepage.js";
import { webm } from "./webm.js";

test("a rule's address: exact, part of one, or a pattern with *", () => {
  const fits = (p, u) => urlFits(urlPattern(p), u);
  assert.ok(fits("/api/users", "https://x.org/api/users?a=1"));
  assert.ok(fits("https://x.org/a", "https://x.org/a"));
  assert.ok(fits("https://x.org", "https://x.org/"));
  assert.ok(!fits("https://x.org/a", "https://x.org/ab"));
  assert.ok(fits("**/api/**", "https://x.org/api/1"));
  assert.ok(fits("https://*.org/*.png", "https://x.org/i/a.png"));
  assert.ok(!fits("https://*.org/*.png", "https://x.org/i/a.png?x"));
  assert.ok(!fits("*ab*b", "https://x/ab"), "pieces do not overlap");
  const t = Date.now();
  urlFits("*a".repeat(40) + "*b", "a".repeat(20000));
  assert.ok(Date.now() - t < 500, "a hard pattern does not hang");
});

test("route: one action, checked before anything is changed", () => {
  assert.throws(() => makeRoute({}, "r1"), /needs url/);
  assert.throws(() => makeRoute({ url: "/a" }, "r1"), /what to do/);
  assert.throws(() => makeRoute({ url: "/a", block: true, status: 200 }, "r1"), /pick one/);
  assert.throws(() => makeRoute({ url: "/a", status: 99 }, "r1"), /200 to 599/);
  const r = makeRoute({ url: "/a", body: '{"a":"é"}', times: 1 }, "r1");
  assert.equal(r.status, 200);
  assert.equal(Buffer.from(r.body, "base64").toString("utf8"), '{"a":"é"}');
  assert.equal(r.headers[0].value, "application/json");
  assert.equal(routeRow(r).bytes, 10);
  assert.equal(routeRow(r).body, undefined);
});

test("the rule made last wins, a used-up rule is passed over, a tab's rule stays in its tab", () => {
  const a = makeRoute({ url: "/a", block: true }, "a");
  const b = makeRoute({ url: "/a", status: 500, times: 1, method: "post" }, "b");
  const c = makeRoute({ url: "/a", status: 404, tab: 7 }, "c");
  const q = (method, tab) => routeFor([a, b, c], { url: "https://x/a", method, tab })?.id;
  assert.equal(q("POST", 1), "b");
  assert.equal(q("GET", 1), "a");
  assert.equal(q("GET", 7), "c");
  b.hits = 1;
  assert.equal(q("POST", 1), "a");
});

test("headers are read strictly; a cross-site page can read a made-up answer", () => {
  assert.deepEqual(parseHeaders("A: 1 | B: x:y"), [{ name: "A", value: "1" }, { name: "B", value: "x:y" }]);
  assert.deepEqual(parseHeaders('{"A":1}'), [{ name: "A", value: "1" }]);
  assert.throws(() => parseHeaders("nonsense"), /not a header/);
  assert.throws(() => parseHeaders({ A: "1\r\nB: 2" }), /line break/);
  const r = makeRoute({ url: "/a", body: "x" }, "a");
  assert.ok(answerHeaders(r, { headers: { Origin: "https://p" } }).some((h) => h.name === "Access-Control-Allow-Origin" && h.value === "https://p"));
  assert.equal(answerHeaders(r, { headers: {} }).length, 1);
  assert.equal(preflightHeaders({ method: "GET", headers: {} }), null);
  assert.equal(preflightHeaders({ method: "OPTIONS", headers: { Origin: "https://p", "Access-Control-Request-Method": "PUT" } })[2].value, "PUT");
});

test("a body goes to the request it belongs to, by address, method, tab and moment", () => {
  const b = [{ url: "https://x/a", method: "GET", tab: 1, at: 1000, data: "old" }, { url: "https://x/a", method: "GET", tab: 1, at: 5000, data: "new" }];
  assert.equal(bodyFor(b, { url: "https://x/a#f", method: "GET", tabId: 1, startTime: 5010 }).data, "new");
  assert.equal(bodyFor(b, { url: "https://x/a", method: "GET", tabId: 2, startTime: 5010 }), null);
  assert.equal(bodyFor(b, { url: "https://x/a", method: "GET", tabId: 1, startTime: 20000 }), null);
});

test("HAR: bodies in, sign-in headers as their length", () => {
  const record = { method: "GET", url: "https://x/a?q=1", startTime: 1000, durationMs: 5, status: 200, statusLine: "HTTP/1.1 200 OK", mime: "text/plain", tabId: 1, requestHeaders: [{ name: "Cookie", value: "sid=secret" }], responseHeaders: [{ name: "Set-Cookie", value: "a=b" }] };
  const har = toHar([record], [{ url: "https://x/a?q=1", method: "GET", tab: 1, at: 1001, data: "hi", base64: false, size: 2 }], "1");
  const e = har.log.entries[0];
  assert.equal(e.response.content.text, "hi");
  assert.equal(e.response.statusText, "OK");
  assert.deepEqual(e.request.queryString, [{ name: "q", value: "1" }]);
  assert.ok(!JSON.stringify(har).includes("secret"));
});

test("sign-in files are Playwright's: a cookie goes out and comes back the same", () => {
  const out = cookieOut({ name: "a", value: "1", domain: ".x.org", path: "/", secure: true, httpOnly: true, sameSite: "no_restriction", expirationDate: 2e9 });
  assert.deepEqual(out, { name: "a", value: "1", domain: ".x.org", path: "/", expires: 2e9, httpOnly: true, secure: true, sameSite: "None" });
  const back = cookieIn(out);
  assert.equal(back.domain, ".x.org");
  assert.equal(back.sameSite, "no_restriction");
  assert.equal(back.url, "https://x.org/");
  assert.equal(cookieIn({ ...out, domain: "x.org", expires: -1 }).domain, undefined);
  assert.equal(cookieIn({ name: "a", value: "1", domain: "x.org/evil?" }), null);
  assert.equal(cookieIn({ ...out, secure: false }).sameSite, undefined);
  assert.ok(stateError([]) && stateError({}) && stateError({ cookies: {} }));
  assert.equal(stateError({ cookies: [], origins: [] }), null);
  assert.ok(underDomain(".a.x.org", "x.org") && !underDomain("ax.org", "x.org"));
});

test("a picture the browser never answers is asked for again; an answer or an error ends it", async () => {
  let asked = 0;
  const stuck = () => (++asked === 1 ? new Promise(() => {}) : Promise.resolve("picture " + asked));
  assert.equal(await takePicture(stuck, {}, [5, 5000]), "picture 2");
  asked = 1;
  assert.equal(await takePicture(stuck, {}, [5]), "picture 2");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(asked, 2, "not asked again once it is there");
  await assert.rejects(takePicture(() => Promise.reject(new Error("gone")), {}, [5]), /gone/);
});

test("a trace cannot be broken out of by what a page is called", () => {
  const html = traceHtml({ started: 0, ms: 1, steps: [{ label: "</script><img src=x onerror=alert(1)>$&", at: 0, ms: 1, ok: true }], requests: [], console: [] });
  assert.ok(!html.includes("<img src=x"));
  const data = /id="data">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.ok(JSON.parse(data).steps[0].label.endsWith("$&"));
});

test("a WebM file: sizes add up and the index points at the clusters", () => {
  const f = webm({ width: 320, height: 200, ms: 9000, frames: [0, 1000, 5000].map((ms, i) => ({ data: new Uint8Array(50 + i), ms, key: ms !== 1000 })) });
  const kids = (from, to) => {
    const out = [];
    let i = from;
    while (i < to) {
      const n = Math.clz32(f[i]) - 23;
      let id = 0, size = 0;
      for (let k = 0; k < n; k++) id = id * 256 + f[i + k];
      for (let k = 1; k < 8; k++) size = size * 256 + f[i + n + k];
      out.push({ id, at: i, body: i + n + 8, end: i + n + 8 + size });
      i += n + 8 + size;
    }
    assert.equal(i, to);
    return out;
  };
  const [head, seg] = kids(0, f.length);
  assert.equal(head.id, 0x1a45dfa3);
  const parts = kids(seg.body, seg.end);
  assert.deepEqual(parts.map((p) => p.id), [0x1549a966, 0x1654ae6b, 0x1c53bb6b, 0x1f43b675, 0x1f43b675]);
  const spots = kids(parts[2].body, parts[2].end).map((p) => {
    const place = kids(p.body, p.end)[1];
    return new DataView(f.buffer).getUint32(kids(place.body, place.end)[1].body);
  });
  assert.deepEqual(spots, parts.slice(3).map((p) => p.at - seg.body));
});
