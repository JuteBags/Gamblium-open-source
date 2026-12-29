// A trace of what an agent did, as one HTML file: every step with its picture, requests and console
// messages. It opens in any browser and loads nothing from anywhere. Pure, tested with node.

const PAGE = String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Gamblium trace</title><style>
:root{color-scheme:light dark;--g:#f4f4f6;--p:#fff;--i:#1b1c20;--m:#5d606b;--l:#dddee4;--a:#3f5673;--b:#b3261e;--s:#dfe5ec}
@media(prefers-color-scheme:dark){:root{--g:#17181b;--p:#1f2125;--i:#ececf0;--m:#a3a6b1;--l:#33353c;--a:#a9bdd3;--b:#ff9a90;--s:#2d343d}}
*{box-sizing:border-box}
body{margin:0;font:14px/1.45 system-ui,sans-serif;background:var(--g);color:var(--i);height:100vh;display:grid;grid-template:auto 1fr/320px 1fr}
header{grid-column:1/-1;padding:10px 16px;border-bottom:1px solid var(--l);background:var(--p);display:flex;gap:16px;align-items:baseline}
h1{font-size:16px;margin:0}header span,#steps small,th{color:var(--m)}[hidden]{display:none!important}
header button{font:inherit;color:var(--b);background:none;border:1px solid var(--b);border-radius:6px;padding:2px 10px;cursor:pointer}
#steps{overflow:auto;border-right:1px solid var(--l);margin:0;padding:6px;list-style:none}
#steps button{all:unset;box-sizing:border-box;display:grid;grid-template-columns:1fr auto;gap:2px 8px;width:100%;padding:7px 10px;border-radius:6px;cursor:pointer}
#steps button:hover{background:var(--p)}button:focus-visible{outline:2px solid var(--a)}
#steps [aria-current=true],nav [aria-selected=true]{background:var(--s)}#steps b{font-weight:600;overflow-wrap:anywhere}
.bad,#steps b.bad,#steps small.bad{color:var(--b)}#steps small{font-variant-numeric:tabular-nums}
.why{border:1px solid var(--b);border-radius:6px;padding:8px 12px;color:var(--b)}
main{overflow:auto;padding:16px;min-width:0}main img{max-width:100%;max-height:50vh;cursor:zoom-in;border:1px solid var(--l);border-radius:6px;display:block}main img.full{max-height:none;cursor:zoom-out}
main p{margin:0 0 10px;overflow-wrap:anywhere}nav{display:flex;gap:4px;margin:16px 0 8px}
nav button{font:inherit;color:inherit;background:none;border:1px solid var(--l);border-radius:6px;padding:4px 10px;cursor:pointer}
table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{text-align:left;padding:5px 8px;border-bottom:1px solid var(--l);overflow-wrap:anywhere;vertical-align:top}
th{font-weight:500}.n{width:72px;white-space:nowrap}
@media(max-width:760px){body{grid-template:auto auto 1fr/1fr}#steps{max-height:30vh;border-right:0;border-bottom:1px solid var(--l)}header{flex-wrap:wrap;gap:4px 16px}}
</style>
<header><h1>Gamblium trace</h1><span id="sum"></span><button id="jump" hidden></button></header><ol id="steps"></ol><main id="main"></main>
<script type="application/json" id="data">__DATA__</script>
<script>
const T = JSON.parse(document.getElementById("data").textContent);
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids); return e; };
const sec = (ms) => (ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(2) + " s");
// What happened from one step to the next.
const inStep = (list, i) => list.filter((x) => x.at >= (i ? T.steps[i].at : 0) && x.at < (T.steps[i + 1] ? T.steps[i + 1].at : Infinity));
const badRequest = (x) => !!x.error || x.status >= 400, badMessage = (x) => x.kind === "error";
const errors = T.steps.map((s, i) => [inStep(T.requests, i).filter(badRequest).length, inStep(T.console, i).filter(badMessage).length]);
const many = (n) => n + (n === 1 ? " error" : " errors");
const failed = T.steps.filter((s) => !s.ok).length, firstBad = T.steps.findIndex((s) => !s.ok);
let at = Math.max(0, firstBad), tab = "requests";
const pick = (i) => { at = i; tab = errors[i] && errors[i][1] && !errors[i][0] ? "console" : "requests"; draw(); };
const jump = document.getElementById("jump");
jump.hidden = !failed;
jump.textContent = "Show the failed step" + (failed > 1 ? " (" + failed + ")" : "");
jump.onclick = () => { const next = T.steps.findIndex((s, i) => i > at && !s.ok); pick(next < 0 ? firstBad : next); list.querySelectorAll("button")[at].focus(); };
document.getElementById("sum").textContent = T.steps.length + " steps, " + failed + " failed, " + T.requests.length + " requests, " + sec(T.ms) + ", " + new Date(T.started).toLocaleString() + (T.cut ? ". " + T.cut : "");
const list = document.getElementById("steps");
T.steps.forEach((s, i) => list.append(make("li", null, make("button", { onclick: () => pick(i) },
  make("b", { textContent: s.label, className: s.ok ? "" : "bad" }), make("small", { textContent: sec(s.ms) }),
  make("small", { textContent: i && T.steps[i - 1].title === s.title ? "" : s.title || s.url || "" }),
  make("small", { className: "bad", textContent: !s.ok ? "Failed" : errors[i][0] + errors[i][1] ? many(errors[i][0] + errors[i][1]) : "" })))));
function table(head, rows, red) {
  const t = make("table", null, make("tr", null, ...head.map((h) => make("th", { textContent: h, className: h === "Address" || h === "Message" ? "" : "n" }))));
  rows.forEach((r, i) => t.append(make("tr", { className: red[i] ? "bad" : "" }, ...r.map((c) => make("td", { textContent: c })))));
  return t;
}
function rows() {
  if (tab === "requests") {
    const r = inStep(T.requests, at);
    return r.length ? table(["Status", "Method", "Address", "Time"], r.map((x) => [x.error || x.status || "open", x.method, x.url, x.ms == null ? "" : sec(x.ms)]), r.map(badRequest)) : make("p", { textContent: "No requests in this step." });
  }
  const c = inStep(T.console, at);
  return c.length ? table(["Kind", "Message"], c.map((x) => [x.kind, x.text]), c.map(badMessage)) : make("p", { textContent: "No messages in this step." });
}
function draw() {
  [...list.querySelectorAll("button")].forEach((b, i) => b.setAttribute("aria-current", i === at));
  const s = T.steps[at], m = document.getElementById("main");
  m.replaceChildren();
  if (!s) return m.append(make("p", { textContent: "No steps were recorded." }));
  m.append(make("p", null, make("b", { textContent: s.label }), " at " + sec(s.at)));
  if (s.error) m.append(make("p", { className: "why", textContent: "Failed: " + s.error }));
  if (s.url) m.append(make("p", { textContent: s.url }));
  if (s.shot) m.append(make("img", { src: s.shot, alt: "The page after " + s.label, title: "Full size", onclick: (e) => e.target.classList.toggle("full") }));
  const nav = make("nav");
  nav.setAttribute("role", "tablist");
  for (const [k, n] of [["requests", "Requests"], ["console", "Console"]]) {
    const bad = errors[at][k === "console" ? 1 : 0];
    const b = make("button", { ariaSelected: String(tab === k), onclick: () => { tab = k; draw(); } }, n + " " + inStep(T[k], at).length);
    b.setAttribute("role", "tab");
    if (bad) b.append(make("span", { className: "bad", textContent: " · " + many(bad) }));
    nav.append(b);
  }
  m.append(nav, rows());
}
addEventListener("keydown", (e) => {
  const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!d || !T.steps.length) return;
  e.preventDefault();
  pick(Math.max(0, Math.min(T.steps.length - 1, at + d)));
  list.querySelectorAll("button")[at].focus();
});
if (T.steps.length) pick(at); else draw();
</script></html>`;

/** trace: { started, ms, steps, requests, console }. Page text goes in as data and is shown as text. */
export function traceHtml(trace) {
  const data = JSON.stringify(trace).replace(/</g, "\\u003c");
  return PAGE.replace("__DATA__", () => data);
}
