// A trace of what an agent did, as one HTML file: every step with its picture, requests and console
// messages. It opens in any browser and loads nothing from anywhere. Pure, tested with node.

const PAGE = String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Gamblium trace</title><style>
:root{color-scheme:light dark;--g:#f4f4f6;--p:#fff;--i:#1b1c20;--m:#5d606b;--l:#dddee4;--a:#1f5fbf;--b:#b3261e;--s:#e6eefb}
@media(prefers-color-scheme:dark){:root{--g:#17181b;--p:#1f2125;--i:#ececf0;--m:#a3a6b1;--l:#33353c;--a:#8db8ff;--b:#ff9a90;--s:#26334a}}
*{box-sizing:border-box}
body{margin:0;font:14px/1.45 system-ui,sans-serif;background:var(--g);color:var(--i);height:100vh;display:grid;grid-template:auto 1fr/320px 1fr}
header{grid-column:1/-1;padding:10px 16px;border-bottom:1px solid var(--l);background:var(--p);display:flex;gap:16px;align-items:baseline}
h1{font-size:16px;margin:0}header span,#steps small,th{color:var(--m)}
#steps{overflow:auto;border-right:1px solid var(--l);margin:0;padding:6px;list-style:none}
#steps button{all:unset;box-sizing:border-box;display:grid;grid-template-columns:1fr auto;gap:2px 8px;width:100%;padding:7px 10px;border-radius:6px;cursor:pointer}
#steps button:hover{background:var(--p)}#steps button:focus-visible,nav button:focus-visible{outline:2px solid var(--a)}
#steps [aria-current=true],nav [aria-pressed=true]{background:var(--s)}#steps b{font-weight:600;overflow-wrap:anywhere}
.bad,#steps b.bad{color:var(--b)}
main{overflow:auto;padding:16px;min-width:0}main img{max-width:100%;border:1px solid var(--l);border-radius:6px;display:block}
main p{margin:0 0 10px;overflow-wrap:anywhere}nav{display:flex;gap:4px;margin:16px 0 8px}
nav button{font:inherit;color:inherit;background:none;border:1px solid var(--l);border-radius:6px;padding:4px 10px;cursor:pointer}
table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{text-align:left;padding:5px 8px;border-bottom:1px solid var(--l);overflow-wrap:anywhere;vertical-align:top}
th{font-weight:500}.n{width:84px}
</style>
<header><h1>Gamblium trace</h1><span id="sum"></span></header><ol id="steps"></ol><main id="main"></main>
<script type="application/json" id="data">__DATA__</script>
<script>
const T = JSON.parse(document.getElementById("data").textContent);
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids); return e; };
const sec = (ms) => (ms / 1000).toFixed(2) + " s";
let at = 0, tab = "requests";
const failed = T.steps.filter((s) => !s.ok).length;
document.getElementById("sum").textContent = T.steps.length + " steps, " + failed + " failed, " + T.requests.length + " requests, " + sec(T.ms) + ", " + new Date(T.started).toLocaleString() + (T.cut ? ". " + T.cut : "");
const list = document.getElementById("steps");
T.steps.forEach((s, i) => list.append(make("li", null, make("button", { onclick: () => { at = i; draw(); } },
  make("b", { textContent: s.label, className: s.ok ? "" : "bad" }), make("small", { textContent: s.ms + " ms" }), make("small", { textContent: s.title || s.url || "" })))));
function table(head, rows, red) {
  const t = make("table", null, make("tr", null, ...head.map((h) => make("th", { textContent: h, className: h === "Address" || h === "Message" ? "" : "n" }))));
  rows.forEach((r, i) => t.append(make("tr", { className: red[i] ? "bad" : "" }, ...r.map((c) => make("td", { textContent: c })))));
  return t;
}
function rows(from, to) {
  const inside = (x) => x.at >= from && x.at < to;
  if (tab === "requests") {
    const r = T.requests.filter(inside);
    return r.length ? table(["Status", "Method", "Address", "Time"], r.map((x) => [x.error || x.status || "open", x.method, x.url, x.ms == null ? "" : x.ms + " ms"]), r.map((x) => x.error || x.status >= 400)) : make("p", { textContent: "No requests in this step." });
  }
  const c = T.console.filter(inside);
  return c.length ? table(["Kind", "Message"], c.map((x) => [x.kind, x.text]), c.map((x) => x.kind === "error")) : make("p", { textContent: "No messages in this step." });
}
function draw() {
  [...list.querySelectorAll("button")].forEach((b, i) => b.setAttribute("aria-current", i === at));
  const s = T.steps[at], m = document.getElementById("main");
  m.replaceChildren();
  if (!s) return m.append(make("p", { textContent: "No steps were recorded." }));
  m.append(make("p", null, make("b", { textContent: s.label }), " at " + sec(s.at)));
  if (s.error) m.append(make("p", { className: "bad", textContent: s.error }));
  if (s.url) m.append(make("p", { textContent: s.url }));
  if (s.shot) m.append(make("img", { src: s.shot, alt: "The page after " + s.label }));
  const nav = make("nav");
  for (const [k, n] of [["requests", "Requests"], ["console", "Console"]]) nav.append(make("button", { textContent: n, ariaPressed: String(tab === k), onclick: () => { tab = k; draw(); } }));
  m.append(nav, rows(at ? s.at : 0, T.steps[at + 1] ? T.steps[at + 1].at : Infinity));
}
addEventListener("keydown", (e) => {
  const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!d || !T.steps.length) return;
  e.preventDefault();
  at = Math.max(0, Math.min(T.steps.length - 1, at + d));
  draw();
  list.querySelectorAll("button")[at].focus();
});
draw();
</script></html>`;

/** trace: { started, ms, steps, requests, console }. Page text goes in as data and is shown as text. */
export function traceHtml(trace) {
  const data = JSON.stringify(trace).replace(/</g, "\\u003c");
  return PAGE.replace("__DATA__", () => data);
}
