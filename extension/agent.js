import { discardTab } from "./discard.js";
import { partsForScroller } from "./shot.js";
import { encodeGif, toBase64 } from "./gif.js";
import { SECRET_HEADER, takePicture } from "./agentformats.js";
// Commands for AI agents and scripts, sent with `gamblium ctl <op> key=value ...`.
// They arrive through the native host, so no debugger is attached and tabs
// still freeze and sleep as usual. The full reference is docs/agent-cli.md;
// a test checks that every command here is documented there.
//
// Page commands (text, click, type...) need permission to look at the page:
// the agent profile has it; elsewhere the user grants it in the popup.

// name: [group, arguments, what it does]
// This computer, for dev sites: localhost, *.localhost, 127.0.0.1, [::1].
const isLocalHost = (h) => /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(h) || /\.localhost$/i.test(h);
export const OPS = {
  help: ["browser", "", "this list"],
  info: ["browser", "", "versions, profile, what this profile lets an agent do"],

  tabs: ["tabs", "[q=<text>]", "every tab (or those whose title or address contains q); state is awake, frozen or asleep"],
  open: ["tabs", "url=<address> [background=true] [wait=true] [window=<id>]", "open a tab"],
  close: ["tabs", "tab=<id> | tabs=<id,id,...>", "close tabs"],
  activate: ["tabs", "tab=<id> [show=true]", "wake a tab; in a person's window it is shown to them (and the window raised) only with show=true"],
  navigate: ["tabs", "[tab=<id>] url=<address> [wait=true]", "go to an address in a tab"],
  reload: ["tabs", "[tab=<id>] [wait=true]", "reload; also wakes a sleeping tab"],
  "full-reload": ["tabs", "[tab=<id>]", "load the page again as a person would get it: pictures on, left running until the next command (an agent's page is bare and stopped by default)"],
  lean: ["browser", "[on=false]", "pictures off for every page of this profile (set by hidden named sessions)"],
  back: ["tabs", "[tab=<id>]", "history back"],
  forward: ["tabs", "[tab=<id>]", "history forward"],
  duplicate: ["tabs", "[tab=<id>]", "open a copy of a tab"],
  pin: ["tabs", "[tab=<id>] [on=false]", "pin or unpin"],
  mute: ["tabs", "[tab=<id>] [on=false]", "mute or unmute"],
  move: ["tabs", "tab=<id> [index=<n>] [window=<id>]", "move a tab"],
  zoom: ["tabs", "[tab=<id>] [factor=<1.25>]", "read or set the zoom"],
  group: ["tabs", "tabs=<id,id,...> [title=<name>] [color=<blue>]", "put tabs in a group"],
  ungroup: ["tabs", "tabs=<id,id,...>", "take tabs out of their group"],
  sleep: ["tabs", "tab=<id> | tabs=<id,id,...>", "put tabs to sleep (frees their memory)"],
  "sleep-others": ["tabs", "", "put every hidden tab to sleep now"],
  "tab-ids-adopt": ["tabs", "pairs=<old:new,...>", "after a restart, tabs answer to the ids they had before (gamblium-cli does this by itself)"],

  windows: ["windows", "", "every window with position, size and state"],
  "window-open": ["windows", "[url=<address>] [left= top= width= height=]", "open a window"],
  "window-close": ["windows", "window=<id>", "close a window"],
  "window-focus": ["windows", "window=<id> [show=true]", "bring a window forward (a person's window: only with show=true)"],
  "window-set": ["windows", "window=<id> [left= top= width= height=] [state=normal|maximized|minimized|fullscreen] [show=true]", "move, resize or change state (a person's window: only with show=true)"],

  page: ["read", "[tab=<id>]", "address, title, load state, scroll position, counts of links and forms"],
  text: ["read", "[tab=<id>] [selector=<css>] [max=<chars>]", "visible text of the page or of one element"],
  fetch: ["read", "url=<address> [max=<chars>]", "the body of an address as text, fetched with this session's sign-ins; no tab, no download (a CSV export, JSON)"],
  html: ["read", "[tab=<id>] [selector=<css>] [max=<chars>]", "HTML of the page or of one element"],
  links: ["read", "[tab=<id>] [max=<count>]", "links on the page"],
  elements: ["read", "[tab=<id>] selector=<css> [max=<count>]", "matching elements with text, attributes and a selector for each"],
  forms: ["read", "[tab=<id>]", "every form field with its label, type, value and a selector"],
  find: ["read", "[tab=<id>] text=<text> | query=<what it is> [max=<count>]", "text=: elements whose own text contains the text; query=: elements by what they are for (\"search box\", \"add to cart button\"), best 20 first, each with a ref"],
  tree: ["read", "[tab=<id>] [filter=interactive] [depth=<15>] [ref=<ref>] [max=<chars>]", "the page and its frames as a tree of roles and names, each element with a ref (ref_12, or f3_ref_12 inside a frame) that every selector= command takes as ref=; filter=interactive lists only what can be clicked or filled; ref= reads one part"],
  console: ["read", "[tab=<id>] [pattern=<regex>] [errors=true] [limit=<n>] [clear=true] [stop=true]", "the page's console messages and uncaught errors; the first call starts watching the tab (kept across its navigations), later calls read; stop=true ends it"],
  attr: ["read", "[tab=<id>] selector=<css> name=<attribute>", "one attribute of one element"],
  storage: ["read", "[tab=<id>] [kind=local|session]", "the page's localStorage or sessionStorage"],
  pdf: ["read", "[tab=<id>] out=<file.pdf> [format=A4|Letter|Legal|A3|A5] [landscape=true] [pages=1-3] [scale=<0.1..2>] [margin=<cm>] [background=false]", "the page as a PDF file, as printing it would give"],
  screenshot: ["read", "[tab=<id>] [full=true | x= y= width= height= | selector=<css> | scroller=<css> [y=] [height=]] [scroll=<px>|bottom] [scrollx=<px>] [viewport=<w>x<h>] [mobile=true] [scale=<0.1..4>] [format=png|jpeg|webp] [quality=<1..100>] [delay=<ms>] [until=<css> | untiltext=<text> [ms=<timeout>]] [out=<file>]", "until= / untiltext= take it once that is on the page; picture of the visible part, the whole page, an area, one element or a box that scrolls on its own; scroll, page size, picture scale and format chosen; in the agent profile the tab need not be showing"],

  click: ["act", "[tab=<id>] selector=<css> | ref=<ref> | text=<visible text> | x=<px> y=<px> [nth=<n>] [real=true] [modifiers=ctrl+shift] [frame=<part of a frame's address>]", "click an element or a point of the page; nth= picks the nth of several matches (1 = first); modifiers: real input, agent profile"],
  mouse: ["act", "[tab=<id>] x=<px> y=<px> | selector=<css> | ref=<ref> [action=click|double|triple|right|move|down|up] [modifiers=ctrl+shift]", "real mouse input at a point of the page or an element's centre; move hovers (agent profile)"],
  drag: ["act", "[tab=<id>] from=<x,y> to=<x,y> [moves=<12>] [modifiers=shift]", "drag with the real mouse from one point of the page to another (agent profile)"],
  fill: ["act", "[tab=<id>] selector=<css> | ref=<ref> value=<value> [frame=<address>]", "set a form field, whatever its kind: text, textarea, select (value or label), checkbox or radio (true/false)"],
  upload: ["act", "[tab=<id>] selector=<css> | ref=<ref> files=<path,path,...> | shot=true [from=<tab id>] [selector= | x= y=] [filename=<name.png>]", "put files from this computer into a file field (agent's browser only, never a person's window), or a picture of a tab (shot=true) into a field or dropped at a point"],
  type: ["act", "[tab=<id>] selector=<css> text=<what to type> [submit=true] [real=true] | text=<what> real=true", "fill a field; with real=true and no selector, type into whatever has the focus"],
  press: ["act", "[tab=<id>] key=<Enter|Tab|Escape|ArrowDown|a...|Control+v|Shift+Tab...> [selector=<css>] [real=true] [repeat=<1..100>] [frame=<address>]", "send a key or a chord to an element or the focused one (chords such as Control+v need real=true to reach canvas apps); repeat= presses it again"],
  paste: ["act", "[tab=<id>] text=<what to paste> [selector=<css>]", "paste text into the focused field or the selected cell, as Ctrl+V would (Sheets and Docs take a whole tab-separated block)"],
  login: ["act", "[tab=<id>] [username=<which one>] [submit=false]", "sign in on this https page (or a dev site on this computer: localhost:<port>, *.localhost, 127.0.0.1) with the owner's saved login for its site; the agent never sees it (the owner allows it once, and adds logins in Settings > Agents)"],
  select: ["act", "[tab=<id>] selector=<css> value=<option value or label>", "choose an option in a select"],
  check: ["act", "[tab=<id>] selector=<css> [on=false]", "tick or untick a checkbox or radio"],
  hover: ["act", "[tab=<id>] selector=<css>", "move the pointer over an element"],
  focus: ["act", "[tab=<id>] selector=<css>", "focus an element"],
  submit: ["act", "[tab=<id>] selector=<css>", "submit the form the element belongs to"],
  scroll: ["act", "[tab=<id>] y=<pixels> | by=<pixels> | selector=<css> | to=bottom|top | direction=up|down|left|right [amount=<ticks>] [x= y=] [real=true]", "scroll the page; direction= scrolls whatever is under x,y (a list, a map) by wheel ticks of 100 px, with the real wheel when real=true"],
  wait: ["act", "[tab=<id>] selector=<css> | text=<text> [gone=true] [ms=<timeout>] [frame=<address>] | ms=<pause>", "wait until something appears (or is gone); ms= alone just waits (up to 30 s)"],
  run: ["act", "file=<steps.json>|file=- [tab=<id>]", "several commands in one call, in order: a JSON list of steps such as {\"op\":\"click\",\"text\":\"Format\",\"real\":true}, {\"op\":\"wait\",\"text\":\"Wrapping\"}, {\"op\":\"pause\",\"ms\":300}; every step is checked first, it stops at the first that fails and says which, with the page's text. Or chained on the command line with then: click ref=ref_3 then wait ms=5000 then screenshot out=a.png"],
  "wait-load": ["act", "[tab=<id>] [ms=<timeout>]", "wait until the tab has finished loading"],
  eval: ["act", "[tab=<id>] code=<javascript> [json=true] [limit=<s>] [real=true]", "run code in the page and return its value, waiting for a promise it returns (10 s, or limit= up to 120 with a --timeout above it); its console.log lines come back as logs; json=true parses a JSON string it returns; in the agent profile it also works on sites that forbid eval"],

  downloads: ["downloads", "[limit=<n>] [state=downloading|paused|done|error]", "the download list: Gamblium's downloader's jobs (and the browser's, for blob:/data:)"],
  download: ["downloads", "url=<address> [filename=<relative path>] [wait=true]", "start a download in Gamblium's downloader (blob:/data: go to the browser)"],
  "download-wait": ["downloads", "id=<download id> [ms=<timeout>]", "wait until a download finishes"],
  "download-pause": ["downloads", "id=<download id>", "pause"],
  "download-resume": ["downloads", "id=<download id>", "resume"],
  "download-cancel": ["downloads", "id=<download id>", "cancel"],
  "download-erase": ["downloads", "id=<download id>", "remove from the list (the file stays)"],
  "download-delete": ["downloads", "id=<download id>", "delete the downloaded file from disk and from the list"],
  "download-rules": ["downloads", "[enabled=true|false]", "read the folder rules, or switch them on or off"],

  route: ["network", "url=<address, part of one, or a pattern with *> block=true | [status=<200>] [body=<text> | file=<path>] | to=<address> [headers=\"Name: value | Other: value\"] [delay=<ms>] [method=GET] [times=<n>] [tab=<id>]", "a rule for requests: block them, answer them yourself (test data, an error), send them to another address, or change their headers or speed. For every tab, also ones opened later, unless tab= is given; the rule made last wins (agent's browser only)"],
  "route-list": ["network", "", "the rules, and how often each was used"],
  "route-remove": ["network", "[id=<r1>]", "take one rule away, or all of them"],
  "capture-start": ["network", "[bodies=true] [tab=<id>]", "start recording requests (address, method, headers, status, timing); bodies=true also keeps what came back, 4 MB each at most (of one tab with tab=; agent's browser only)"],
  "capture-stop": ["network", "", "stop recording"],
  "capture-status": ["network", "", "is it recording, how many requests are kept"],
  "capture-list": ["network", "[q=<text>] [method=GET] [status=4] [errors=true] [tab=<id>] [limit=<n>]", "recorded requests, newest first"],
  "capture-get": ["network", "id=<request id> [max=<20000>] [out=<file>]", "one request in full, with headers, a curl command and the answer's body if bodies are kept; out= saves the body as a file"],
  "capture-save": ["network", "out=<file.har> [q=<text>] [method=GET] [status=4] [errors=true] [tab=<id>]", "the recorded requests as a HAR file, with the bodies kept; sign-in headers only as their length"],
  "capture-clear": ["network", "", "forget the recorded requests"],

  "scope-list": ["security", "", "what the user has authorised for testing"],
  "scope-check": ["security", "host=<host>", "is this host in scope (own machine, own network, or listed)"],
  audit: ["security", "url=<address> [cve=true]", "passive check of a page's security headers, cookies and CORS"],
  scan: ["security", "target=<host> [ports=80,443,8000-8100]", "TCP port scan"],
  cve: ["security", "product=<name> version=<version>", "known vulnerabilities for a software version"],
  trace: ["security", "host=<host>", "the network path to a host (traceroute; in scope only)"],

  settings: ["settings", "", "Gamblium's settings in this profile"],
  "settings-set": ["settings", "<key>=<value> ...", "change settings: enabled, delaySec, lowMemoryDelaySec, lowMemoryMb, allowlist, lightSites, routingEnabled, profileLabel"],
  proxy: ["settings", "", "the profile's proxy setting"],
  "proxy-set": ["settings", "mode=direct|system|fixed [scheme=http|https|socks4|socks5 host= port=] [bypass=<host,host>]", "change the proxy"],

  stats: ["memory", "", "memory and CPU per tab and per process type"],
  freeze: ["memory", "pids=<pid,pid,...>", "suspend page processes (experiment)"],
  thaw: ["memory", "pids=<pid,pid,...>", "resume suspended page processes"],
  trim: ["memory", "pids=<pid,pid,...>", "move page processes' memory out of RAM (experiment)"],

  "session-list": ["sessions", "", "saved checkpoints"],
  "session-save": ["sessions", "name=<name> [closeAfter=true] [withPages=false]", "save every window as a checkpoint"],
  "session-restore": ["sessions", "name=<name> [withSettings=true]", "reopen a checkpoint"],
  "session-delete": ["sessions", "name=<name>", "delete a checkpoint"],
  "session-export": ["sessions", "name=<name> [out=<file.json>]", "the checkpoint as JSON"],
  "session-import": ["sessions", "file=<file.json>", "add a checkpoint from a file"],
  fork: ["sessions", "name=<name> [hidden=false]", "a new named session with this browser's sign-ins and none of its tabs"],

  cookies: ["cookies", "url=<address> | domain=<domain>", "cookies for a site (agent profile only)"],
  "cookie-set": ["cookies", "url=<address> name=<name> value=<value> [path= secure=true httpOnly=true]", "set a cookie (agent profile only)"],
  "cookie-remove": ["cookies", "url=<address> name=<name>", "remove a cookie (agent profile only)"],
  "state-save": ["cookies", "out=<file.json> [domain=<example.com>] [origins=<https://a.com,https://b.com>]", "the sign-ins as a file: all cookies, and localStorage of the sites open now and those named. Playwright's storageState format, so either can use the other's (agent profile only)"],
  "state-load": ["cookies", "file=<file.json>", "take the sign-ins of such a file into this session (agent profile only)"],

  "record-start": ["recording", "[tab=<id>] [on=navigate|command|manual] [eval=true] [cap=<60>]", "start a GIF of a tab (works with no window too). on=navigate (default): a picture when the page changes (navigate, open, reload, back, forward); on=command: after every command on it; on=manual: only when you call record-frame. eval=true also snaps when an eval changes the page. At most cap pictures (default 60). Identical consecutive pictures are dropped. Labels never show typed text"],
  "record-frame": ["recording", "[label=<text>]", "take one picture of the recorded tab now (for a shot at the exact moment you want, e.g. just after a result appears)"],
  "record-stop": ["recording", "", "take the last picture and stop adding"],
  "record-save": ["recording", "out=<file.gif> [width=<900>] [ms=<1200 per picture>] [labels=false] [clicks=false] [progress=false]", "draw the pictures into an animated GIF"],
  "record-clear": ["recording", "", "forget the recorded pictures"],
  "video-start": ["recording", "[tab=<id>] [viewport=<1280x720>] [fps=<8>]", "film a tab as it moves, 10 minutes at most; it works with no window too (agent's browser only)"],
  "video-stop": ["recording", "out=<file.webm>", "end the film and save it"],
  "trace-start": ["recording", "[tab=<id>] [pictures=false]", "write down every command from now on: what it did, how long it took, the page after it, requests and console messages (agent's browser only)"],
  "trace-stop": ["recording", "out=<file.html>", "end the trace and save it as one page that opens in any browser"],
};

// ---- Settings an agent may change ------------------------------------------------

const list = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

// Returns { ok, value } or { ok: false, error } for one setting.
export function validateSetting(key, raw) {
  const bool = (v) => (v === true || v === "true" ? true : v === false || v === "false" ? false : null);
  const int = (v, min, max) => (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : null);
  switch (key) {
    case "enabled":
    case "routingEnabled": {
      const b = bool(raw);
      return b === null ? { ok: false, error: key + " must be true or false" } : { ok: true, value: b };
    }
    case "delaySec":
    case "lowMemoryDelaySec": {
      const n = int(raw, 30, 86400);
      return n === null ? { ok: false, error: key + " must be a whole number of seconds from 30 to 86400" } : { ok: true, value: n };
    }
    case "lowMemoryMb": {
      const n = int(raw, 0, 65536);
      return n === null ? { ok: false, error: "lowMemoryMb must be a whole number from 0 to 65536" } : { ok: true, value: n };
    }
    case "allowlist":
    case "lightSites": {
      const hosts = list(raw).map((h) => h.toLowerCase());
      const bad = hosts.find((h) => !HOST.test(h));
      return bad ? { ok: false, error: "'" + bad + "' is not a host name" } : { ok: true, value: hosts };
    }
    case "profileLabel":
      return { ok: true, value: String(raw).trim().slice(0, 40) };
    default:
      return { ok: false, error: "'" + key + "' is not a setting an agent can change" };
  }
}

// ---- Functions that run inside the page (self-contained) -----------------------

function pageInfo() {
  return {
    ok: true, url: location.href, title: document.title, readyState: document.readyState,
    scrollY: Math.round(scrollY), pageHeight: document.documentElement.scrollHeight, viewHeight: innerHeight,
    links: document.links.length, forms: document.forms.length, lang: document.documentElement.lang || null,
  };
}

function pageText(selector, max) {
  const deep = (s) => s.split(" >>> ").reduce((r, p) => (r ? (r.shadowRoot || r).querySelector(p) : null), document);
  const el = selector ? deep(selector) : document.body;
  if (!el) return { ok: false, error: "nothing matches " + selector };
  let text = el.innerText || (selector ? el.textContent : "") || "";
  // innerText leaves out what a web component draws: its words come after the page's own.
  const inside = (root) => {
    for (const host of root.querySelectorAll("*")) {
      if (!host.shadowRoot) continue;
      const own = [...host.shadowRoot.children].filter((k) => !["STYLE", "SCRIPT", "LINK", "TEMPLATE"].includes(k.tagName)).map((k) => (k.innerText || "").trim()).filter(Boolean).join("\n");
      if (own) text += (text ? "\n" : "") + own;
      inside(host.shadowRoot);
    }
  };
  inside(el);
  return { ok: true, title: document.title, url: location.href, text: text.slice(0, max), truncated: text.length > max, length: text.length };
}

function pageHtml(selector, max) {
  const el = selector ? document.querySelector(selector) : document.documentElement;
  if (!el) return { ok: false, error: "nothing matches " + selector };
  const html = el.outerHTML;
  return { ok: true, url: location.href, html: html.slice(0, max), truncated: html.length > max, length: html.length };
}

function pageLinks(max) {
  const links = [];
  for (const a of document.querySelectorAll("a[href]")) {
    if (links.length >= max) break;
    const text = (a.innerText || a.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 120);
    links.push({ text, href: a.href });
  }
  return { ok: true, url: location.href, links };
}

// mode: "selector" (query is CSS), "text" (query is text an element itself contains), "forms" (every field)
function pageElements(mode, query, max) {
  const cssPath = (el) => {
    if (el.id && document.querySelectorAll("#" + CSS.escape(el.id)).length === 1) return "#" + CSS.escape(el.id);
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement && parts.length < 10) {
      let i = 1;
      for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) if (sib.tagName === node.tagName) i++;
      parts.unshift(node.tagName.toLowerCase() + ":nth-of-type(" + i + ")");
      node = node.parentElement;
    }
    return parts.join(" > ");
  };
  const labelOf = (el) => {
    if (el.labels && el.labels[0]) return el.labels[0].innerText.trim().slice(0, 80);
    return el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("title") || "";
  };
  let found;
  try {
    if (mode === "forms") found = [...document.querySelectorAll("input, textarea, select, button")];
    else if (mode === "text") {
      const want = query.toLowerCase();
      found = [...document.querySelectorAll("body *")].filter((el) =>
        [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.toLowerCase().includes(want)));
    } else found = [...document.querySelectorAll(query)];
  } catch (e) {
    return { ok: false, error: "bad selector: " + e.message };
  }
  const refOf = (el) => {
    let r = el.getAttribute("data-gamblium-ref");
    if (!r) {
      const n = (Number(document.documentElement.getAttribute("data-gamblium-ref-next")) || 0) + 1;
      document.documentElement.setAttribute("data-gamblium-ref-next", String(n));
      r = "ref_" + n;
      el.setAttribute("data-gamblium-ref", r);
    }
    return r;
  };
  const rows = found.slice(0, max).map((el) => {
    const r = el.getBoundingClientRect();
    const row = {
      ref: refOf(el), tag: el.tagName.toLowerCase(), selector: cssPath(el), text: (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120),
      visible: r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden",
    };
    for (const a of ["id", "name", "type", "href", "role", "placeholder", "aria-label"]) {
      const v = el.getAttribute(a);
      if (v) row[a] = v.slice(0, 200);
    }
    if (mode === "forms") {
      row.label = labelOf(el);
      const type = (el.getAttribute("type") || "").toLowerCase();
      if (type === "checkbox" || type === "radio") row.checked = el.checked;
      else if (type !== "password" && "value" in el) row.value = String(el.value).slice(0, 200);
      if (el.tagName === "SELECT") row.options = [...el.options].slice(0, 50).map((o) => ({ value: o.value, label: o.label }));
      if (el.disabled) row.disabled = true;
    }
    return row;
  });
  return { ok: true, url: location.href, count: found.length, elements: rows };
}

function pageAttr(selector, name) {
  const el = document.querySelector(selector);
  if (!el) return { ok: false, error: "nothing matches " + selector };
  if (name === "value" && el.tagName === "INPUT" && el.type === "password") return { ok: true, value: "(password, " + el.value.length + " characters)" };
  return { ok: true, value: name in el && typeof el[name] !== "function" && typeof el[name] !== "object" ? el[name] : el.getAttribute(name) };
}

function pageStorage(kind) {
  try {
    const store = kind === "session" ? sessionStorage : localStorage;
    const items = {};
    let size = 0;
    for (let i = 0; i < store.length && i < 300; i++) {
      const k = store.key(i);
      const v = store.getItem(k);
      size += k.length + v.length;
      if (size > 400000) break;
      items[k] = v;
    }
    return { ok: true, kind: kind === "session" ? "session" : "local", count: store.length, items };
  } catch (e) {
    return { ok: false, error: "storage is not available on this page: " + e.message };
  }
}

// pointOnly: do not click, answer with the element's centre (for real input).
// x, y: click whatever is at that point of the visible page.
// nth: the nth match (1 = first) when several match the selector or text.
function pageClick(selector, text, pointOnly, x, y, nth) {
  // "my-card >>> button" goes into that component's shadow root.
  const deep = (s) => s.split(" >>> ").reduce((r, p) => (r ? (r.shadowRoot || r).querySelector(p) : null), document);
  let el = null;
  if (typeof x === "number" && typeof y === "number") {
    el = document.elementFromPoint(x, y);
    if (!el && !innerWidth) return { ok: false, error: "the page has no visible area because its window is minimised. In the agent profile add real=true, or start it with no window: gamblium launch --agent --hidden" };
    if (!el) return { ok: false, error: "nothing is at " + x + "," + y + " (the visible page is " + innerWidth + " x " + innerHeight + ")" };
    const at = { clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "mouse", buttons: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1 }));
    if (el.focus) el.focus();
    el.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerType: "mouse" }));
    el.dispatchEvent(new MouseEvent("mouseup", at));
    el.dispatchEvent(new MouseEvent("click", at));
    return { ok: true, clicked: el.tagName.toLowerCase(), text: (el.innerText || el.value || "").trim().slice(0, 80), x, y };
  }
  const n = Math.max(1, Math.floor(Number(nth) || 1));
  let matches = 0;
  if (selector) {
    const all = selector.includes(" >>> ") ? [deep(selector)].filter(Boolean) : document.querySelectorAll(selector);
    matches = all.length;
    el = all[n - 1] || null;
  } else if (text) {
    // Exact text first, else text that contains it; nth= picks among them in page order.
    const want = text.trim().toLowerCase();
    const exact = [];
    const part = [];
    const look = (root) => {
      for (const c of root.querySelectorAll("a, button, [role=button], [role=link], [role=tab], [role=menuitem], input[type=submit], input[type=button], summary, label")) {
        const t = (c.innerText || c.value || c.getAttribute("aria-label") || "").trim().toLowerCase();
        if (t === want) exact.push(c);
        else if (t.includes(want)) part.push(c);
      }
    };
    look(document);
    // Nothing on the page itself: inside its web components.
    if (!exact.length && !part.length) {
      const into = (root) => { for (const h of root.querySelectorAll("*")) if (h.shadowRoot) { look(h.shadowRoot); into(h.shadowRoot); } };
      into(document);
    }
    const list = exact.length ? exact : part;
    matches = list.length;
    el = list[n - 1] || null;
  }
  if (!el) return { ok: false, error: matches && n > matches ? `only ${matches} match ${selector || text}, not ${n}` : "nothing to click matches " + (selector || text) };
  el.scrollIntoView({ block: "center", behavior: "instant" });
  if (pointOnly) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return { ok: false, error: (selector || text) + " has no size on the page, so a real click cannot reach it" };
    return { ok: true, clicked: el.tagName.toLowerCase(), text: (el.innerText || el.value || "").trim().slice(0, 80), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }
  el.click();
  return { ok: true, clicked: el.tagName.toLowerCase(), text: (el.innerText || el.value || "").trim().slice(0, 80) };
}

function pageType(selector, text, submit) {
  const el = document.querySelector(selector);
  if (!el) return { ok: false, error: "nothing matches " + selector };
  el.scrollIntoView({ block: "center", behavior: "instant" });
  el.focus();
  if (el.isContentEditable) {
    el.textContent = text;
  } else {
    // Frameworks watch the native setter, not the property on the element.
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value");
    if (setter && setter.set) setter.set.call(el, text);
    else el.value = text;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  if (submit) {
    const form = el.form;
    if (form && form.requestSubmit) form.requestSubmit();
    else {
      for (const type of ["keydown", "keypress", "keyup"]) {
        el.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      }
    }
  }
  return { ok: true, typed: text.length, submitted: !!submit };
}

// action: press | select | check | hover | focus | submit
function pageAct(action, selector, value) {
  // "my-card >>> button" goes into that component's shadow root.
  const deep = (s) => s.split(" >>> ").reduce((r, p) => (r ? (r.shadowRoot || r).querySelector(p) : null), document);
  const el = selector ? deep(selector) : document.activeElement || document.body;
  if (!el) return { ok: false, error: "nothing matches " + selector };
  if (selector) el.scrollIntoView({ block: "center", behavior: "instant" });
  if (action === "press") {
    const codes = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, " ": 32, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
    // value: a key's name, or { key, modifiers } for a chord (alt 1, ctrl 2, meta 4, shift 8).
    const mods = (value && value.modifiers) || 0;
    const asked = value && typeof value === "object" ? value.key : value;
    const key = asked === "Space" ? " " : asked;
    const keyCode = codes[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    const code = key === " " ? "Space" : /^[a-z]$/i.test(key) ? "Key" + key.toUpperCase() : /^[0-9]$/.test(key) ? "Digit" + key : key.length === 1 ? "" : key;
    if (selector) el.focus();
    let taken = false; // the page handled it itself (preventDefault)
    for (const type of ["keydown", "keypress", "keyup"]) {
      if (type === "keypress" && taken) continue;
      const went = el.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, which: keyCode, altKey: !!(mods & 1), ctrlKey: !!(mods & 2), metaKey: !!(mods & 4), shiftKey: !!(mods & 8), bubbles: true, cancelable: true }));
      if (!went && type !== "keyup") taken = true;
    }
    // Synthetic keys do not submit forms by themselves; do what Enter would.
    if (key === "Enter" && !mods && !taken && el.isConnected && el.form && !["TEXTAREA", "BUTTON", "SELECT"].includes(el.tagName)) {
      if (el.form.requestSubmit) el.form.requestSubmit();
    }
    return { ok: true, pressed: key, on: el.tagName.toLowerCase() };
  }
  if (action === "select") {
    if (el.tagName !== "SELECT") return { ok: false, error: selector + " is not a select" };
    const want = String(value).toLowerCase();
    const opt = [...el.options].find((o) => o.value === String(value)) || [...el.options].find((o) => o.label.trim().toLowerCase() === want);
    if (!opt) return { ok: false, error: "no option '" + value + "'", options: [...el.options].slice(0, 50).map((o) => o.label) };
    el.value = opt.value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, selected: opt.label, value: opt.value };
  }
  if (action === "check") {
    if (el.checked !== value) el.click();
    return { ok: true, checked: el.checked };
  }
  if (action === "hover") {
    const r = el.getBoundingClientRect();
    const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true };
    for (const type of ["pointerover", "mouseover", "pointerenter", "mouseenter", "pointermove", "mousemove"]) el.dispatchEvent(new MouseEvent(type, at));
    return { ok: true, hovered: el.tagName.toLowerCase() };
  }
  if (action === "focus") {
    el.focus();
    return { ok: true, focused: document.activeElement === el };
  }
  if (action === "submit") {
    const form = el.tagName === "FORM" ? el : el.form || el.closest("form");
    if (!form) return { ok: false, error: selector + " is not in a form" };
    if (form.requestSubmit) form.requestSubmit();
    else form.submit();
    return { ok: true, submitted: true };
  }
  return { ok: false, error: "unknown action" };
}

function pageScroll(y, by, selector, to) {
  if (selector) {
    const el = document.querySelector(selector);
    if (!el) return { ok: false, error: "nothing matches " + selector };
    el.scrollIntoView({ block: "center", behavior: "instant" });
  } else if (to === "bottom") window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: "instant" });
  else if (to === "top") window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  else if (typeof by === "number") window.scrollBy({ top: by, left: 0, behavior: "instant" });
  else window.scrollTo({ top: typeof y === "number" ? y : 0, left: 0, behavior: "instant" });
  return { ok: true, scrollY: Math.round(window.scrollY), pageHeight: document.documentElement.scrollHeight, viewHeight: window.innerHeight };
}

function pageHas(selector, text) {
  if (selector) {
    try {
      return !!selector.split(" >>> ").reduce((r, p) => (r ? (r.shadowRoot || r).querySelector(p) : null), document);
    } catch {
      return { ok: false, badSelector: true, error: selector + " is not a CSS selector" };
    }
  }
  return ((document.body && document.body.innerText) || "").toLowerCase().includes(String(text).toLowerCase());
}

// ---- Element refs (owner, Nov 29 2026: what Claude in Chrome does, gamblium-cli does) ----------
// `tree`, `find`, `elements` and `forms` give each element they list a ref ("ref_12"): an
// attribute on the element (data-gamblium-ref), so it reads the same in every world (the real=true
// path evaluates in the page's own) and in `run` steps. ref=<ref> is taken wherever selector= is.
// A page that re-renders drops the attribute with the element: the command then says the ref is
// gone and to read the page again. Password values are never listed.
export const REF_ATTR = "data-gamblium-ref";
export const refSelector = (ref) => { const m = /^(?:f\d+_)?(ref_\d+)$/.exec(String(ref)); return m ? `[${REF_ATTR}="${m[1]}"]` : null; };
/** The frame a ref is in: "f12_ref_3" was listed inside frame 12. */
export const refFrame = (ref) => { const m = /^f(\d+)_ref_\d+$/.exec(String(ref)); return m ? Number(m[1]) : null; };
// The commands that work inside a frame.
const FRAME_OPS = new Set(["click", "fill", "press", "type", "wait", "text", "html", "links", "elements", "forms", "find", "attr", "select", "check", "hover", "focus", "submit", "tree"]);

// In the page: the way to a ref inside a web component ("host >>> element"), null when the plain
// selector finds it or nothing does.
function pageRefPath(attr, ref) {
  const sel = (r) => `[${attr}="${r}"]`;
  if (document.querySelector(sel(ref))) return null;
  const html = document.documentElement;
  const look = (root) => {
    for (const host of root.querySelectorAll("*")) {
      if (!host.shadowRoot) continue;
      const rest = host.shadowRoot.querySelector(sel(ref)) ? [sel(ref)] : look(host.shadowRoot);
      if (!rest) continue;
      let r = host.getAttribute(attr);
      if (!r) {
        const n = (Number(html.getAttribute("data-gamblium-ref-next")) || 0) + 1;
        html.setAttribute("data-gamblium-ref-next", String(n));
        r = "ref_" + n;
        host.setAttribute(attr, r);
      }
      return [sel(r), ...rest];
    }
    return null;
  };
  const way = look(document);
  return way && way.join(" >>> ");
}

// The page as a tree of roles and names (Claude in Chrome's read_page). filter: "all" | "interactive".
function pageTree(filter, depth, rootRef, max) {
  const ATTR = "data-gamblium-ref";
  const html = document.documentElement;
  const refOf = (el) => {
    let r = el.getAttribute(ATTR);
    if (!r) {
      const n = (Number(html.getAttribute("data-gamblium-ref-next")) || 0) + 1;
      html.setAttribute("data-gamblium-ref-next", String(n));
      r = "ref_" + n;
      el.setAttribute(ATTR, r);
    }
    return r;
  };
  const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const inputRole = (el) => {
    const t = (el.getAttribute("type") || "text").toLowerCase();
    return { checkbox: "checkbox", radio: "radio", range: "slider", submit: "button", button: "button", reset: "button", image: "button", search: "searchbox", file: "button", hidden: null }[t] ?? "textbox";
  };
  const IMPLICIT = { BUTTON: "button", SELECT: "combobox", TEXTAREA: "textbox", IMG: "img", NAV: "navigation", MAIN: "main", HEADER: "banner", FOOTER: "contentinfo", FORM: "form", TABLE: "table", UL: "list", OL: "list", LI: "listitem", DIALOG: "dialog", SUMMARY: "button", OPTION: "option", IFRAME: "iframe", VIDEO: "video", AUDIO: "audio", ASIDE: "complementary", H1: "heading", H2: "heading", H3: "heading", H4: "heading", H5: "heading", H6: "heading", LABEL: "label", TR: "row", TD: "cell", TH: "columnheader", P: "paragraph" };
  const roleOf = (el) => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit.split(" ")[0];
    if (el.tagName === "A") return el.hasAttribute("href") ? "link" : null;
    if (el.tagName === "INPUT") return inputRole(el);
    if (el.isContentEditable && el.getAttribute("contenteditable") !== null) return "textbox";
    return IMPLICIT[el.tagName] || null;
  };
  const INTERACTIVE = new Set(["link", "button", "textbox", "searchbox", "checkbox", "radio", "combobox", "slider", "switch", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "spinbutton", "listbox", "treeitem"]);
  const interactive = (el, role) => INTERACTIVE.has(role) || el.hasAttribute("onclick") || (el.tabIndex >= 0 && el.hasAttribute("tabindex"));
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
  const nameOf = (el, role) => {
    const by = el.getAttribute("aria-labelledby");
    const labelled = by ? by.split(/\s+/).map((id) => document.getElementById(id)?.innerText || "").join(" ") : "";
    const fromLabel = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    const direct = el.getAttribute("aria-label") || labelled || fromLabel || el.getAttribute("alt") || el.getAttribute("title") || el.getAttribute("placeholder") || "";
    if (direct) return clip(direct, 100);
    if (["link", "button", "heading", "tab", "menuitem", "option", "cell", "columnheader", "label", "listitem", "paragraph", "checkbox", "radio"].includes(role)) return clip(el.innerText || el.value || "", 100);
    return clip(ownText(el), 100);
  };
  const lines = [];
  let chars = 0;
  let cut = false;
  const say = (s) => {
    if (cut) return;
    if (chars + s.length + 1 > max) { cut = true; return; }
    lines.push(s);
    chars += s.length + 1;
  };
  let total = 0;
  const walk = (el, level, indent) => {
    if (level > depth || cut) return;
    if (el.nodeType !== 1) return;
    const tag = el.tagName;
    if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "META", "LINK", "HEAD"].includes(tag)) return;
    const role = roleOf(el);
    const shown = typeof el.checkVisibility === "function" ? el.checkVisibility() : el.getClientRects().length > 0;
    const isAct = interactive(el, role);
    const name = role || isAct ? nameOf(el, role) : clip(ownText(el), 100);
    let listed = false;
    if (filter === "interactive" ? isAct && shown : role || isAct || name) {
      total++;
      const bits = [(role || tag.toLowerCase())];
      if (name) bits.push(JSON.stringify(name));
      bits.push("[" + refOf(el) + "]");
      if (tag === "A" && el.getAttribute("href")) bits.push("href=" + clip(el.getAttribute("href"), 120));
      if (role === "heading") bits.push("level=" + (Number(el.getAttribute("aria-level")) || Number(tag.slice(1)) || 2));
      if ("value" in el && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") && (el.getAttribute("type") || "").toLowerCase() !== "password" && !["checkbox", "radio"].includes(role) && el.value) bits.push("value=" + JSON.stringify(clip(el.value, 80)));
      if ((el.getAttribute("type") || "").toLowerCase() === "password") bits.push("password");
      if (role === "checkbox" || role === "radio" || role === "switch") bits.push(el.checked || el.getAttribute("aria-checked") === "true" ? "checked" : "unchecked");
      if (el.disabled || el.getAttribute("aria-disabled") === "true") bits.push("disabled");
      if (el.getAttribute("aria-expanded")) bits.push("expanded=" + el.getAttribute("aria-expanded"));
      if (!shown) bits.push("hidden");
      say(" ".repeat(indent * 2) + "- " + bits.join(" "));
      listed = true;
    }
    const kids = el.shadowRoot ? [...el.shadowRoot.children, ...el.children] : [...el.children];
    if (tag === "SELECT") return; // its options are the value
    for (const k of kids) walk(k, level + 1, listed && filter !== "interactive" ? indent + 1 : indent);
  };
  let root = document.body || document.documentElement;
  if (rootRef) {
    root = document.querySelector("[" + ATTR + '="' + rootRef + '"]');
    if (!root) return { ok: false, stale: true, error: rootRef + " is no longer on the page (it changed since it was read): read it again with tree or find" };
  }
  walk(root, 0, 0);
  return { ok: true, url: location.href, title: document.title, nodes: total, viewport: { width: innerWidth, height: innerHeight, scrollY: Math.round(scrollY) }, tree: lines.join("\n"), ...(cut ? { truncated: true, note: "cut at " + max + " characters: pass max=<more>, depth=<less> or ref=<a ref> to read part of it" } : {}) };
}

// Elements by what they are for (Claude in Chrome's find): every word of the query is looked for in
// an element's role, name, text, placeholder, type, id and name; the best 20 come back with refs.
function pageFind(query, max) {
  const ATTR = "data-gamblium-ref";
  const html = document.documentElement;
  const refOf = (el) => {
    let r = el.getAttribute(ATTR);
    if (!r) {
      const n = (Number(html.getAttribute("data-gamblium-ref-next")) || 0) + 1;
      html.setAttribute("data-gamblium-ref-next", String(n));
      r = "ref_" + n;
      el.setAttribute(ATTR, r);
    }
    return r;
  };
  const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const SYN = { field: ["input", "textbox", "textarea", "searchbox"], box: ["input", "textbox", "textarea", "searchbox", "checkbox"], input: ["input", "textbox", "textarea"], bar: ["input", "searchbox", "textbox", "navigation"], search: ["search", "searchbox"], button: ["button", "submit"], link: ["link", "a"], dropdown: ["select", "combobox", "listbox"], menu: ["menu", "menuitem", "select"], checkbox: ["checkbox"], tab: ["tab"], image: ["img"], picture: ["img"], heading: ["heading", "h1", "h2", "h3"], title: ["heading", "h1"] };
  const words = String(query).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !["the", "a", "an", "of", "to", "for", "with", "on", "in", "and", "that", "this"].includes(w));
  if (!words.length) return { ok: false, error: "find needs a query of a few words, e.g. query=\"search box\"" };
  const sel = "a, button, input:not([type=hidden]), textarea, select, summary, label, img[alt], h1, h2, h3, h4, h5, h6, [role], [aria-label], [placeholder], [contenteditable=''], [contenteditable=true], [onclick], [tabindex], li, td, th, p, span, div";
  const rows = [];
  for (const el of document.querySelectorAll(sel)) {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute("type") || "").toLowerCase();
    const role = el.getAttribute("role") || (tag === "a" ? "link" : tag === "input" ? (["checkbox", "radio"].includes(type) ? type : ["submit", "button"].includes(type) ? "button" : "textbox") : tag === "textarea" ? "textbox" : tag === "select" ? "combobox" : /^h\d$/.test(tag) ? "heading" : tag === "img" ? "img" : tag);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ");
    const isAct = /^(a|button|input|textarea|select|summary)$/.test(tag) || el.hasAttribute("onclick") || el.hasAttribute("role");
    // Big containers match everything by their text: only their own text counts.
    const text = isAct || /^h\d$|^label$|^li$|^td$|^th$/.test(tag) ? (el.innerText || "") : own;
    const name = el.getAttribute("aria-label") || (el.labels && el.labels[0] ? el.labels[0].innerText : "") || el.getAttribute("alt") || el.getAttribute("title") || el.getAttribute("placeholder") || "";
    const hay = [role, tag, type, name, text, el.id, el.getAttribute("name") || ""].join(" ").toLowerCase();
    let score = 0;
    for (const w of words) {
      if (hay.includes(w)) score += 2;
      else if ((SYN[w] || []).some((s) => (" " + role + " " + tag + " " + type + " ").includes(" " + s + " "))) score += 1.5;
    }
    if (!score) continue;
    const r = el.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0 && (typeof el.checkVisibility !== "function" || el.checkVisibility());
    if (!visible) score -= 1;
    if (isAct) score += 0.5;
    rows.push({ el, score, role, name: clip(name || text, 100), visible, r });
  }
  rows.sort((a, b) => b.score - a.score);
  const best = rows.slice(0, max).map(({ el, score, role, name, visible, r }) => {
    const row = { ref: refOf(el), role, name, tag: el.tagName.toLowerCase(), visible, score: Math.round(score * 10) / 10 };
    if (visible) row.box = { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
    const href = el.getAttribute("href");
    if (href) row.href = href.slice(0, 200);
    return row;
  });
  return { ok: true, url: location.href, count: rows.length, elements: best, ...(rows.length > max ? { note: "more than " + max + " matched; say more precisely what it is" } : {}) };
}

// One form field set to a value, whatever its kind (Claude in Chrome's form_input).
function pageFill(selector, value) {
  // "my-card >>> button" goes into that component's shadow root.
  const deep = (s) => s.split(" >>> ").reduce((r, p) => (r ? (r.shadowRoot || r).querySelector(p) : null), document);
  const el = deep(selector);
  if (!el) return { ok: false, error: "nothing matches " + selector };
  el.scrollIntoView({ block: "center", behavior: "instant" });
  const type = (el.getAttribute("type") || "").toLowerCase();
  const on = value === true || value === 1 || /^(true|on|yes|1|checked)$/i.test(String(value));
  if (el.tagName === "INPUT" && (type === "checkbox" || type === "radio")) {
    if (el.checked !== on) el.click();
    return { ok: true, filled: type, checked: el.checked };
  }
  if (el.getAttribute("role") === "checkbox" || el.getAttribute("role") === "switch") {
    if ((el.getAttribute("aria-checked") === "true") !== on) el.click();
    return { ok: true, filled: el.getAttribute("role"), checked: el.getAttribute("aria-checked") === "true" };
  }
  if (el.tagName === "INPUT" && type === "file") return { ok: false, error: "a file field takes files: upload selector=<css> files=<path,...>" };
  if (el.tagName === "SELECT") {
    const want = String(value).toLowerCase();
    const opts = [...el.options];
    const opt = opts.find((o) => o.value === String(value)) || opts.find((o) => o.label.trim().toLowerCase() === want) || opts.find((o) => o.label.trim().toLowerCase().includes(want));
    if (!opt) return { ok: false, error: "no option '" + value + "'", options: opts.slice(0, 50).map((o) => o.label) };
    el.value = opt.value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, filled: "select", selected: opt.label, value: opt.value };
  }
  el.focus();
  if (el.isContentEditable) {
    // Typed as a person would, so an editor that keeps its own copy of the text takes it in too;
    // set directly only where that did nothing.
    const seen = () => el.innerText.replace(/\s+/g, "");
    const want = String(value).replace(/\s+/g, "");
    const all = document.createRange();
    all.selectNodeContents(el);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(all);
    document.execCommand(want ? "insertText" : "delete", false, String(value));
    if (seen() === want) return { ok: true, filled: "text", length: String(value).length };
    el.innerText = String(value);
  } else {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value");
    if (setter && setter.set) setter.set.call(el, String(value));
    else el.value = String(value);
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, filled: el.isContentEditable ? "text" : el.tagName === "TEXTAREA" ? "textarea" : type || "text", length: String(value).length };
}

// Scrolls what is under a point (or the page) by dx, dy pixels: the nearest box that can scroll.
function pageWheel(x, y, dx, dy) {
  let el = typeof x === "number" && typeof y === "number" ? document.elementFromPoint(x, y) : null;
  const can = (e) => {
    if (!e || e === document.body || e === document.documentElement) return false;
    const s = getComputedStyle(e);
    const yOk = dy && /(auto|scroll|overlay)/.test(s.overflowY) && e.scrollHeight > e.clientHeight;
    const xOk = dx && /(auto|scroll|overlay)/.test(s.overflowX) && e.scrollWidth > e.clientWidth;
    return yOk || xOk;
  };
  while (el && !can(el)) el = el.parentElement;
  const box = el || document.scrollingElement || document.documentElement;
  const before = [box.scrollLeft, box.scrollTop];
  box.scrollBy({ left: dx, top: dy, behavior: "instant" });
  return { ok: true, scrolled: el ? el.tagName.toLowerCase() : "page", moved: { x: Math.round(box.scrollLeft - before[0]), y: Math.round(box.scrollTop - before[1]) }, scrollX: Math.round(box.scrollLeft), scrollY: Math.round(box.scrollTop) };
}

// The point at the centre of an element (scrolled into view), for real input aimed at it.
function pagePoint(selector) {
  const el = document.querySelector(selector);
  if (!el) return { ok: false, error: "nothing matches " + selector };
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return { ok: false, error: selector + " has no size on the page" };
  return { ok: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), tag: el.tagName.toLowerCase() };
}

// A picture given to a file field or dropped at a point (Claude in Chrome's upload_image).
async function pagePutFile(selector, x, y, dataUrl, filename) {
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], filename, { type: blob.type || "image/png" });
  const dt = new DataTransfer();
  dt.items.add(file);
  let el = selector ? document.querySelector(selector) : document.elementFromPoint(x, y);
  if (!el) return { ok: false, error: selector ? "nothing matches " + selector : "nothing is at " + x + "," + y };
  if (el.tagName === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "file") {
    el.files = dt.files;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, uploaded: filename, bytes: blob.size, into: "file field" };
  }
  const r = el.getBoundingClientRect();
  const at = { clientX: typeof x === "number" ? x : r.left + r.width / 2, clientY: typeof y === "number" ? y : r.top + r.height / 2, bubbles: true, cancelable: true, dataTransfer: dt };
  for (const type of ["dragenter", "dragover", "drop"]) el.dispatchEvent(new DragEvent(type, at));
  return { ok: true, uploaded: filename, bytes: blob.size, into: "dropped on " + el.tagName.toLowerCase() };
}

// ---- Console messages (Claude in Chrome's read_console_messages) --------------------------------
// Watched only for the tabs an agent asked about (`console`), never in every page. The hook
// (content/console-hook.js, the page's own world) is put into the tab at once, and while a tab is
// watched it is registered at document start for that tab's site, so a page's first messages are
// caught too; at each navigation of a watched tab it is also put in directly (another site).
const CONSOLE_HOOK = "content/console-hook.js";
const CONSOLE_SCRIPT_ID = "agent-console";
function consoleRead(pattern, onlyErrors, limit, clear) {
  const buf = window[Symbol.for("gamblium.console")];
  if (!buf) return { ok: true, watching: false, count: 0, messages: [] };
  let re = null;
  if (pattern) {
    try { re = new RegExp(pattern, "i"); } catch (e) { return { ok: false, error: "pattern is not a regular expression: " + e.message }; }
  }
  const all = buf.filter((m) => (!onlyErrors || m.level === "error" || m.level === "exception") && (!re || re.test(m.text)));
  const messages = all.slice(-limit).map((m) => ({ ...m, at: new Date(m.at).toISOString() }));
  if (clear) buf.length = 0;
  return { ok: true, watching: true, url: location.href, count: all.length, messages };
}

const CONSOLE_KEY = "agentConsoleTabs";
async function consoleTabs() {
  try { return (await chrome.storage.session.get({ [CONSOLE_KEY]: [] }))[CONSOLE_KEY]; } catch { return []; }
}
async function setConsoleTabs(list) {
  try { await chrome.storage.session.set({ [CONSOLE_KEY]: list.slice(-50) }); } catch { /* not kept */ }
}
/** "https://x.com/a" -> "https://x.com/*" (match patterns take no port), or null. */
export function sitePattern(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.hostname}/*` : null;
  } catch { return null; }
}
function consoleInject(tabId) {
  return chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: "MAIN", injectImmediately: true, files: [CONSOLE_HOOK] }).catch(() => {});
}
// The document-start registration follows the sites of the watched tabs.
async function consoleRegister(list) {
  const sites = new Set();
  for (const id of list) {
    const t = await chrome.tabs.get(id).catch(() => null);
    const p = t && sitePattern(t.pendingUrl || t.url);
    if (p) sites.add(p);
  }
  const have = await chrome.scripting.getRegisteredContentScripts({ ids: [CONSOLE_SCRIPT_ID] }).catch(() => []);
  if (!sites.size) {
    if (have.length) await chrome.scripting.unregisterContentScripts({ ids: [CONSOLE_SCRIPT_ID] }).catch(() => {});
    return;
  }
  const script = { id: CONSOLE_SCRIPT_ID, matches: [...sites], js: [CONSOLE_HOOK], runAt: "document_start", world: "MAIN", persistAcrossSessions: false };
  await (have.length ? chrome.scripting.updateContentScripts([script]) : chrome.scripting.registerContentScripts([script])).catch(() => {});
}
/** Called once at the worker's top level: watched tabs get the hook again at each navigation. */
export function consoleWatch() {
  chrome.webNavigation.onCommitted.addListener(async (d) => {
    if (d.frameId !== 0) return;
    const list = await consoleTabs();
    if (!list.includes(d.tabId)) return;
    consoleInject(d.tabId);
    consoleRegister(list);
  });
  chrome.tabs.onRemoved.addListener(async (id) => {
    const list = await consoleTabs();
    if (list.includes(id)) {
      const left = list.filter((t) => t !== id);
      await setConsoleTabs(left);
      consoleRegister(left);
    }
  });
}

/** "ctrl+shift" -> the debugger's modifier bits (alt 1, ctrl 2, meta 4, shift 8); null if unknown. */
export function modifierBits(raw) {
  if (raw === undefined || raw === null || raw === "") return 0;
  let bits = 0;
  for (const part of String(raw).toLowerCase().split(/[+, ]+/).filter(Boolean)) {
    const b = MODIFIERS[part];
    if (b === undefined) return null;
    bits |= b;
  }
  return bits;
}

/** "120,340" -> [120, 340], or null. */
export function point(raw) {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(raw ?? ""));
  return m ? [Math.round(Number(m[1])), Math.round(Number(m[2]))] : null;
}

/** direction + ticks -> [dx, dy] in pixels (one wheel tick = 100 px, as Chrome scrolls). */
export function wheelDelta(direction, amount) {
  const n = Math.max(1, Math.min(20, Number(amount) || 3)) * 100;
  return { up: [0, -n], down: [0, n], left: [-n, 0], right: [n, 0] }[String(direction).toLowerCase()] || null;
}

// Async: a Promise the code returns is waited for (inside the command's time) instead of coming back
// as {} (ih-pm session's report, Nov 24 2026). json=true parses a JSON string the code returns.
// The page's console.log lines during the eval come back as `logs` (at most 200, 500 characters
// each): a long fetch loop can say how far it got (ih-pm session, Nov 24 2026).
export async function pageEval(code, json) {
  const logs = [];
  const was = console.log;
  console.log = (...a) => {
    if (logs.length < 200) logs.push(a.map((x) => (typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ").slice(0, 500));
    return was.apply(console, a);
  };
  try {
    // eslint-disable-next-line no-eval
    let value = await (0, eval)(code);
    if (json && typeof value === "string") value = JSON.parse(value);
    return { ok: true, value: value === undefined ? null : JSON.parse(JSON.stringify(value)), ...(logs.length ? { logs } : {}) };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e), ...(logs.length ? { logs } : {}) };
  } finally {
    console.log = was;
  }
}

// ---- Real input (agent profile) --------------------------------------------------
// A click made by script is marked as not coming from a person, and some pages
// ignore it. The agent profile's copy of the extension may attach a debugger
// to one tab for the length of one command and send real mouse and keyboard
// input through it. This works on a tab that is not showing, in a minimised
// window, and with no window at all. The debugger is detached straight away,
// because an attached debugger stops tabs from sleeping.

const KEY_CODES = {
  Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  Home: 36, End: 35, PageUp: 33, PageDown: 34, Space: 32,
};

// Modifier names an agent may put before a key: "Control+v", "ctrl+shift+z", "Alt+Tab".
const MODIFIERS = { alt: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, win: 4, shift: 8 };
// Editing commands the browser runs for a chord. Not copy, cut or paste: those use the person's
// own clipboard (an agent's paste would put whatever they copied into the page). paste text= does it.
const CHORD_COMMANDS = { "2:a": "selectAll", "2:z": "undo", "2:y": "redo", "10:z": "redo" };

// What to send for one key: a named key ("Enter"), one character ("a"), or either after
// modifiers ("Control+v", "Shift+Tab"). `modifiers` is the browser's bit mask.
export function keyEvent(raw) {
  const parts = String(raw).split("+");
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.splice(-2, 2, "+"); // "Control++"
  let modifiers = 0;
  for (const m of parts.slice(0, -1)) {
    const bit = MODIFIERS[m.trim().toLowerCase()];
    if (!bit) return { ok: false, error: "unknown modifier '" + m + "' in '" + raw + "'. Use Control, Shift, Alt or Meta, e.g. Control+v" };
    modifiers |= bit;
  }
  const one = parts[parts.length - 1];
  // Never the person's clipboard: the page engine maps these to copy, cut and paste for trusted
  // key events whatever command is sent. paste text= puts text in without it.
  const k1 = one.toLowerCase();
  if (((modifiers & 6) && ["c", "x", "v", "insert"].includes(k1)) || ((modifiers & 8) && ["delete", "insert"].includes(k1))) {
    return { ok: false, error: "'" + raw + "' would use the person's own clipboard: use paste text=<text> to put text in" };
  }
  const k = plainKey(parts.length > 1 && one.length === 1 && /^[A-Z]$/.test(one) ? one.toLowerCase() : one, raw);
  if (!k.ok || !modifiers) return k;
  const ev = { ...k.event, modifiers };
  // With Control, Alt or Meta held a letter types nothing; the browser's command does the work.
  if (modifiers & 7) {
    delete ev.text;
    const cmd = CHORD_COMMANDS[`${modifiers}:${ev.key.toLowerCase()}`];
    if (cmd) ev.commands = [cmd];
  } else if (ev.text && /^[a-z]$/.test(ev.key)) {
    ev.key = ev.key.toUpperCase();
    ev.text = ev.key;
  }
  return { ok: true, event: ev, chord: true };
}
function plainKey(raw, asked = raw) {
  const key = raw === " " ? "Space" : String(raw);
  if (KEY_CODES[key]) {
    const text = key === "Enter" ? "\r" : key === "Space" ? " " : key === "Tab" ? "\t" : undefined;
    return { ok: true, event: { key: key === "Space" ? " " : key, code: key, windowsVirtualKeyCode: KEY_CODES[key], ...(text ? { text } : {}) } };
  }
  if ([...key].length !== 1) return { ok: false, error: "unknown key '" + asked + "'. Use one character, a named key (" + Object.keys(KEY_CODES).join(", ") + "), or either after modifiers: Control+v, Shift+Tab, Control+Shift+z" };
  const upper = key.toUpperCase();
  const code = /^[a-z]$/i.test(key) ? "Key" + upper : /^[0-9]$/.test(key) ? "Digit" + key : "";
  return { ok: true, event: { key, code, windowsVirtualKeyCode: /^[a-z0-9]$/i.test(key) ? upper.charCodeAt(0) : 0, text: key } };
}

// Runs in the page: a paste of `text` on the focused element, as the browser sends one.
function pagePaste(text) {
  const el = document.activeElement || document.body;
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
  const handled = !el.dispatchEvent(ev);
  // A plain field no script handles: the text goes in where the cursor is.
  if (!handled && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? el.value.length;
    el.setRangeText(text, a, b, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  } else if (!handled && el.isContentEditable) {
    document.execCommand("insertText", false, text);
  }
  return { ok: true, pasted: text.length, into: el.tagName.toLowerCase() + (el.id ? "#" + el.id : el.className && typeof el.className === "string" ? "." + el.className.split(/\s+/)[0] : ""), handledByPage: handled };
}

// The width of a PNG given as base64 (its header), or null.
function pngWidth(b64) {
  try {
    const head = atob(String(b64).slice(0, 44));
    if (head.slice(1, 4) !== "PNG") return null;
    return ((head.charCodeAt(16) << 24) | (head.charCodeAt(17) << 16) | (head.charCodeAt(18) << 8) | head.charCodeAt(19)) >>> 0;
  } catch { return null; }
}

async function withDebugger(tabId, fn, limitMs = 8000) {
  if (!chrome.debugger) {
    return { ok: false, needsAgentProfile: true, error: "real input needs the agent profile: gamblium launch --agent" };
  }
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch (e) {
    return { ok: false, error: "could not reach the tab for real input: " + errText(e) };
  }
  const send = (method, params) =>
    Promise.race([
      chrome.debugger.sendCommand(target, method, params || {}),
      new Promise((_, reject) => setTimeout(() => reject(new Error(method + ` got no answer from the tab within ${limitMs / 1000} s`)), limitMs)),
    ]);
  try {
    return await fn(send);
  } catch (e) {
    return { ok: false, error: errText(e) };
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

// A minimised window gives its page no area at all (0 x 0), so nothing can be
// pointed at or photographed. For the length of one command the page is lent
// a size; it is taken back when the debugger detaches.
const LENT = { width: 1280, height: 800 };
// A whole-page picture: slices of this height, and never taller than FULL_MAX in all.
const FULL_SLICE = 8000;
const FULL_MAX = 100000;
// A wide picture: the page laid out at most this wide.
const WIDE_MAX = 8000;
async function lendViewport(send) {
  const m = await send("Page.getLayoutMetrics");
  const v = m.cssLayoutViewport || m.layoutViewport;
  if (v && v.clientWidth > 0 && v.clientHeight > 0) return null;
  await send("Emulation.setDeviceMetricsOverride", { ...LENT, deviceScaleFactor: 1, mobile: false });
  return LENT.width + " x " + LENT.height + ", lent because the window is minimised";
}

async function mouseSequence(send, x, y, action, modifiers = 0) {
  const button = action === "right" ? "right" : "left";
  const buttons = button === "right" ? 2 : 1;
  const mouse = (type, more) => send("Input.dispatchMouseEvent", { type, x, y, pointerType: "mouse", modifiers, ...more });
  await mouse("mouseMoved", { button: "none" });
  if (["down", "click", "right", "double", "triple"].includes(action)) await mouse("mousePressed", { button, buttons, clickCount: 1 });
  if (["up", "click", "right", "double", "triple"].includes(action)) await mouse("mouseReleased", { button, clickCount: 1 });
  for (const n of action === "triple" ? [2, 3] : action === "double" ? [2] : []) {
    await mouse("mousePressed", { button, buttons, clickCount: n });
    await mouse("mouseReleased", { button, clickCount: n });
  }
}

const MOUSE_ACTIONS = ["click", "double", "triple", "right", "move", "down", "up"];
// action: click | double | triple | right | move | down | up
function realMouse(tabId, x, y, action = "click", modifiers = 0) {
  if (!MOUSE_ACTIONS.includes(action)) {
    return Promise.resolve({ ok: false, error: "action must be click, double, triple, right, move, down or up" });
  }
  return withDebugger(tabId, async (send) => {
    const viewport = await lendViewport(send);
    await mouseSequence(send, x, y, action, modifiers);
    return { ok: true, real: true, action, x, y, ...(modifiers ? { modifiers } : {}), ...(viewport ? { viewport } : {}) };
  });
}

// Finds the element, scrolls it into view and clicks its centre for real.
function realClickElement(tabId, selector, text, modifiers = 0, nth = 1) {
  return withDebugger(tabId, async (send) => {
    const viewport = await lendViewport(send);
    const expression = "(" + pageClick.toString() + ")(" + JSON.stringify(selector) + "," + JSON.stringify(text) + ",true,null,null," + JSON.stringify(nth || 1) + ")";
    const r = await send("Runtime.evaluate", { expression, returnByValue: true });
    const found = r.result && r.result.value;
    if (!found) return { ok: false, error: "the page gave no answer" };
    if (found.ok === false) return found;
    await mouseSequence(send, found.x, found.y, "click", modifiers);
    return { ok: true, real: true, action: "click", clicked: found.clicked, text: found.text, x: found.x, y: found.y, ...(viewport ? { viewport } : {}) };
  });
}

function realKey(tabId, key) {
  const k = keyEvent(key);
  if (!k.ok) return Promise.resolve(k);
  return withDebugger(tabId, async (send) => {
    await send("Input.dispatchKeyEvent", { type: k.event.text ? "keyDown" : "rawKeyDown", ...k.event });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...k.event, text: undefined, commands: undefined });
    return { ok: true, real: true, pressed: String(key) };
  });
}

function realText(tabId, text, submit) {
  return withDebugger(tabId, async (send) => {
    await send("Input.insertText", { text });
    if (submit) {
      const enter = keyEvent("Enter").event;
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...enter });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...enter, text: undefined });
    }
    return { ok: true, real: true, typed: text.length, submitted: !!submit };
  });
}

function realEval(tabId, code, limitMs = 8000) {
  return withDebugger(tabId, async (send) => {
    const r = await send("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) {
      const ex = r.exceptionDetails.exception;
      return { ok: false, error: (ex && (ex.description || ex.value)) || r.exceptionDetails.text || "the code threw" };
    }
    return { ok: true, real: true, value: r.result.value === undefined ? null : r.result.value };
  }, limitMs);
}

// A drag with the real mouse: pressed at one point, moved in steps, let go at the other.
function realDrag(tabId, from, to, moves, mods) {
  return withDebugger(tabId, async (send) => {
    const viewport = await lendViewport(send);
    const mouse = (type, x, y, more) => send("Input.dispatchMouseEvent", { type, x, y, pointerType: "mouse", modifiers: mods, ...more });
    await mouse("mouseMoved", from[0], from[1], { button: "none" });
    await mouse("mousePressed", from[0], from[1], { button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i <= moves; i++) {
      const x = Math.round(from[0] + ((to[0] - from[0]) * i) / moves);
      const y = Math.round(from[1] + ((to[1] - from[1]) * i) / moves);
      await mouse("mouseMoved", x, y, { button: "left", buttons: 1 });
      await sleepMs(16);
    }
    await mouse("mouseReleased", to[0], to[1], { button: "left", buttons: 0, clickCount: 1 });
    return { ok: true, real: true, dragged: { from, to }, ...(viewport ? { viewport } : {}) };
  });
}

// The real mouse wheel at a point: whatever scrolls there scrolls, as under a person's hand.
function realWheel(tabId, x, y, dx, dy) {
  return withDebugger(tabId, async (send) => {
    const viewport = await lendViewport(send);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", pointerType: "mouse" });
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy, pointerType: "mouse" });
    await sleepMs(150);
    return { ok: true, real: true, wheel: { x, y, dx, dy }, ...(viewport ? { viewport } : {}) };
  });
}

// A key pressed `times` times, all under one attach.
function realKeyRepeat(tabId, key, times) {
  const k = keyEvent(key);
  if (!k.ok) return Promise.resolve(k);
  return withDebugger(tabId, async (send) => {
    for (let i = 0; i < times; i++) {
      await send("Input.dispatchKeyEvent", { type: k.event.text ? "keyDown" : "rawKeyDown", ...k.event });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...k.event, text: undefined, commands: undefined });
    }
    return { ok: true, real: true, pressed: String(key), times };
  });
}

// Files from this computer put into a file field (Claude in Chrome's file_upload). The browser
// reads them itself (no size limit of a message); gamblium-cli makes the paths whole first.
function realUploadFiles(tabId, selector, files) {
  return withDebugger(tabId, async (send) => {
    const r = await send("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)})` });
    const objectId = r.result && r.result.objectId;
    if (!objectId) return { ok: false, error: "nothing matches " + selector };
    const kind = await send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function () { return this.tagName === 'INPUT' && this.type === 'file' ? (this.multiple ? 'many' : 'one') : this.tagName.toLowerCase(); }", returnByValue: true });
    const k = kind.result && kind.result.value;
    if (k !== "one" && k !== "many") return { ok: false, error: `${selector} is a ${k}, not a file field: find the <input type=file> (tree filter=all, or elements selector="input[type=file]"); a drop zone takes a picture with shot=true x= y=` };
    if (k === "one" && files.length > 1) return { ok: false, error: "that file field takes one file" };
    await send("DOM.setFileInputFiles", { objectId, files });
    return { ok: true, real: true, uploaded: files.map((f) => f.split(/[\\/]/).pop()) };
  });
}

const PAPER = { a3: [11.69, 16.54], a4: [8.27, 11.69], a5: [5.83, 8.27], letter: [8.5, 11], legal: [8.5, 14] };
// What `pdf` asks of the browser, checked. Inches, as the browser counts.
export function pdfOptions(c) {
  const paper = PAPER[String(c.format ?? "A4").toLowerCase()];
  if (!paper) throw new Error("format must be A3, A4, A5, Letter or Legal");
  const scale = c.scale === undefined ? 1 : Number(c.scale);
  if (!(scale >= 0.1 && scale <= 2)) throw new Error("scale must be a number from 0.1 to 2");
  const margin = c.margin === undefined ? 1 : Number(c.margin);
  if (!(margin >= 0 && margin <= 5)) throw new Error("margin must be 0 to 5 (cm)");
  const pages = c.pages === undefined ? "" : String(c.pages).replace(/\s/g, "");
  if (pages && !/^\d+(-\d*)?(,\d+(-\d*)?)*$/.test(pages)) throw new Error("pages must look like 1-3 or 1,4,6-");
  const m = margin / 2.54;
  return { paperWidth: paper[0], paperHeight: paper[1], landscape: c.landscape === true, printBackground: c.background !== false, scale, pageRanges: pages, marginTop: m, marginBottom: m, marginLeft: m, marginRight: m };
}
function realPdf(tabId, options) {
  return withDebugger(tabId, async (send) => {
    const r = await send("Page.printToPDF", options);
    return { ok: true, tab: tabId, dataUrl: "data:application/pdf;base64," + r.data };
  }, 25000);
}

// What an agent may ask of a picture (owner, Nov 14 2026: "through the CLI we control the
// area, the scroll, anything we want from the screenshot engine"). Checked here, before the
// tab is touched; the answer names what was wrong.
//   full=true                      the whole page
//   x= y= width= height=           an area of the page (CSS px, from the top left of the page)
//   selector=<css>                 one element, all of it, also where it runs beyond the window
//   scroller=<css> [y=] [height=]  a box that scrolls on its own (a chat, a mail list): its content
//                                  from row y, height rows (all of it by default), joined
//   scroll=<px>|bottom scrollx=<px> scroll the page first (and leave it there)
//   viewport=<w>x<h> mobile=true   the page laid out at this size (a phone: 390x844 mobile=true)
//   scale=<0.1..4>                 picture size against the page's CSS pixels (0.5: half as wide)
//   format=png|jpeg|webp quality=<1..100>   jpeg and webp are much smaller; one picture only
//   delay=<ms>                     wait before taking it (animations, late content), up to 10 s
export function shotOptions(c) {
  const o = { full: c.full === true, mobile: c.mobile === true };
  const num = (k, min, max) => {
    if (c[k] === undefined) return undefined;
    const n = Number(c[k]);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${k} must be a number from ${min} to ${max}`);
    return n;
  };
  const area = ["x", "y", "width", "height"].filter((k) => c[k] !== undefined);
  if (c.scroller !== undefined) {
    o.scroller = String(c.scroller);
    o.from = num("y", 0, 1e7) ?? 0;
    o.rows = num("height", 1, 1e7) ?? null;
  } else if (area.length) {
    if (area.length < 4) throw new Error("an area needs all four: x= y= width= height= (CSS pixels of the page)");
    o.area = { x: num("x", 0, 1e6), y: num("y", 0, 1e7), width: num("width", 1, 1e5), height: num("height", 1, 1e7) };
  }
  if (c.selector !== undefined) o.selector = String(c.selector);
  const picked = [o.full, !!o.area, !!o.selector, !!o.scroller].filter(Boolean).length;
  if (picked > 1) throw new Error("pick one of full=true, an area (x y width height), selector= or scroller=");
  if (c.scroll !== undefined) {
    if (String(c.scroll) === "bottom") o.scrollY = "bottom";
    else o.scrollY = num("scroll", 0, 1e7);
  }
  o.scrollX = num("scrollx", 0, 1e6);
  if (c.viewport !== undefined) {
    const m = /^(\d{2,5})\s*[x*]\s*(\d{2,5})$/i.exec(String(c.viewport));
    if (!m) throw new Error("viewport must be WIDTHxHEIGHT, such as 1280x800 or 390x844");
    const [w, h] = [Number(m[1]), Number(m[2])];
    if (w < 200 || w > 4000 || h < 200 || h > 16000) throw new Error("viewport: width 200 to 4000, height 200 to 16000");
    o.viewport = { width: w, height: h };
  }
  o.scale = num("scale", 0.1, 4) ?? 1;
  const format = c.format === undefined ? "png" : String(c.format).toLowerCase().replace("jpg", "jpeg");
  if (!["png", "jpeg", "webp"].includes(format)) throw new Error("format must be png, jpeg or webp");
  o.format = format;
  o.quality = num("quality", 1, 100);
  if (o.quality !== undefined && format === "png") throw new Error("quality is for format=jpeg or webp");
  o.delay = num("delay", 0, 10000) ?? 0;
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

/** What a picture's options say in an answer, so an agent sees what it got. */
const shotParams = (o) => ({ format: o.format, ...(o.quality !== undefined ? { quality: Math.round(o.quality) } : {}) });

// In the page: elements that stay put on screen hidden for the slices after the first, and back.
const HIDE_FIXED = `(() => { let n = 0; for (const el of document.querySelectorAll("body *")) { const p = getComputedStyle(el).position; if ((p === "fixed" || p === "sticky") && el.style.visibility !== "hidden") { el.dataset.gambliumShotHidden = el.style.visibility || "-"; el.style.visibility = "hidden"; n++; } } return n; })()`;
const SHOW_FIXED = `(() => { for (const el of document.querySelectorAll("[data-gamblium-shot-hidden]")) { const v = el.dataset.gambliumShotHidden; el.style.visibility = v === "-" ? "" : v; delete el.dataset.gambliumShotHidden; } })()`;

// A picture without showing the tab, as shotOptions describes. Everything is taken from inside
// the page's visible area, which is made to hold it (the browser does not draw beyond the
// window for hidden and minimised pages: tester, #234); the page is scrolled to each part and
// put back where it was unless scroll= was asked for.
function realScreenshot(tabId, o) {
  return withDebugger(tabId, async (send) => {
    const evalIn = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    };
    const view = async () => {
      const m = await send("Page.getLayoutMetrics");
      const v = m.cssLayoutViewport || m.layoutViewport;
      const size = m.cssContentSize || m.contentSize;
      return { vw: Math.round(v.clientWidth), vh: Math.round(v.clientHeight), pageWidth: Math.ceil(size.width), pageHeight: Math.ceil(size.height) };
    };
    const setViewport = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: o.mobile });
    // Waits happen here, never in the page: a page with no window draws no frames and its own
    // timers are held back, so a wait inside it did not end within 8 s.
    const scrollTo = async (x, y) => {
      await evalIn(`window.scrollTo({ left: ${x}, top: ${y}, behavior: "instant" })`);
      await sleepMs(80);
      return evalIn("[scrollX, scrollY]");
    };
    const picture = (clip, fmt = o.format) => takePicture(send, {
      format: fmt, ...(fmt !== "png" && o.quality !== undefined ? { quality: Math.round(o.quality) } : {}),
      ...(clip ? { clip: { ...clip, scale: o.scale } } : {}),
    });
    const url = (fmt, data) => `data:image/${fmt};base64,${data}`;
    const out = (w, h) => ({ width: Math.round(w * o.scale), height: Math.round(h * o.scale) });

    // The size the page is laid out at. Always given back at the end: in a session with no
    // window it outlived the debugger (the next picture came out 6800 px tall).
    try {
      return await shoot();
    } finally {
      await send("Emulation.clearDeviceMetricsOverride").catch(() => {});
    }
    async function shoot() {
    let lent = null;
    if (o.viewport) await setViewport(o.viewport.width, o.viewport.height);
    else lent = await lendViewport(send);
    let v = await view();
    const [x0, y0] = await evalIn("[scrollX, scrollY]");
    if (o.scrollY !== undefined || o.scrollX !== undefined) {
      const y = o.scrollY === "bottom" ? "document.scrollingElement.scrollHeight" : o.scrollY ?? y0;
      await evalIn(`window.scrollTo({ left: ${o.scrollX ?? x0}, top: ${y}, behavior: "instant" })`);
    }
    if (o.delay) await sleepMs(o.delay);
    const keepScroll = o.scrollY !== undefined || o.scrollX !== undefined;
    // Picture pixels are the page's own (CSS) pixels times scale, whatever the screen's scaling:
    // x and y read off a picture taken at scale 1 are what click x= y= wants (an agent had to
    // divide by 1.25 by hand, Nov 16 2026).
    const dpr = await evalIn("devicePixelRatio").catch(() => 1);
    const base = { ok: true, real: true, tab: tabId, ...shotParams(o), viewport: `${v.vw}x${v.vh}`, screenScale: dpr, ...(lent ? { lent } : {}) };

    // A box that scrolls on its own: its content, step by step, joined by the program (out=).
    if (o.scroller) {
      // The box where it really is, with the page unscrolled (a sticky header covered its top
      // when it was scrolled into view); a box deeper than 16000 px is brought into view.
      const at = await evalIn(`(() => { const el = document.querySelector(${JSON.stringify(o.scroller)}); if (!el) return null; const r = el.getBoundingClientRect(); return r.bottom + scrollY; })()`);
      if (at !== null && at <= FULL_SLICE * 2) {
        if (at > v.vh) await setViewport(v.vw, Math.ceil(at));
        await scrollTo(0, 0);
      }
      const box = await evalIn(`(() => { const el = document.querySelector(${JSON.stringify(o.scroller)}); if (!el) return null;
        if (${at === null ? "true" : at > FULL_SLICE * 2}) el.scrollIntoView({ block: "center", behavior: "instant" }); const r = el.getBoundingClientRect();
        return { left: r.left + el.clientLeft + scrollX, top: r.top + el.clientTop + scrollY, width: el.clientWidth, height: el.clientHeight, scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight, scrollHeight: el.scrollHeight }; })()`);
      if (!box) return { ok: false, error: `no element matches scroller=${o.scroller}` };
      if (box.width < 1 || box.height < 1) return { ok: false, error: "that box takes no room on the page" };
      const end = Math.min(box.scrollHeight, o.from + (o.rows ?? box.scrollHeight), o.from + 100000);
      const steps = partsForScroller(o.from, end, box.height, box.maxScroll);
      const sel = JSON.stringify(o.scroller);
      const parts = [];
      try {
        for (const s of steps) {
          await evalIn(`document.querySelector(${sel}).scrollTo({ top: ${s.scroll}, behavior: "instant" })`);
          await sleepMs(100);
          const actual = await evalIn(`document.querySelector(${sel}).scrollTop`);
          const offset = s.start - actual;
          const rows = Math.min(s.end - s.start, box.height - offset);
          if (rows <= 0) continue;
          const shot = await picture({ x: box.left, y: box.top + offset, width: box.width, height: rows }, "png");
          parts.push(url("png", shot.data));
        }
      } finally {
        await evalIn(`(() => { const el = document.querySelector(${sel}); if (el) el.scrollTo({ top: ${box.scrollTop}, behavior: "instant" }); })()`).catch(() => {});
      }
      return { ...base, format: "png", ...(parts.length === 1 ? { dataUrl: parts[0] } : { parts }), region: { scroller: o.scroller, from: o.from, rows: end - o.from }, ...out(box.width, end - o.from), truncated: end < Math.min(box.scrollHeight, o.from + (o.rows ?? box.scrollHeight)) };
    }

    // The region of the page wanted, in page coordinates; null: what is visible.
    let region = null;
    if (o.full) region = { x: 0, y: 0, width: Math.min(Math.max(v.vw, v.pageWidth), WIDE_MAX), height: Math.min(v.pageHeight, FULL_MAX) };
    else if (o.area) region = { ...o.area };
    else if (o.selector) {
      const r = await evalIn(`(() => { const el = document.querySelector(${JSON.stringify(o.selector)}); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, width: b.width, height: b.height }; })()`);
      if (!r) return { ok: false, error: `no element matches selector=${o.selector}` };
      if (r.width < 1 || r.height < 1) return { ok: false, error: "that element takes no room on the page (hidden?)" };
      region = { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) };
    }
    // At most about 64 million pixels laid out at once (8000 x 16000 was 512 MB in the page and
    // graphics processes): a wide picture is cut to fit, whatever asked for it (review 2, 3.8).
    if (region && region.width > v.vw) region.width = Math.max(v.vw, Math.min(region.width, Math.floor(64e6 / Math.min(Math.max(region.height, 1), FULL_SLICE * 2))));
    if (!region) {
      const [sx, sy] = await evalIn("[scrollX, scrollY]");
      const shot = await picture({ x: sx, y: sy, width: v.vw, height: v.vh });
      // Measured, not assumed: picture pixels per page pixel (the screen's scaling counts in).
      const w = pngWidth(shot.data);
      const ratio = w ? Math.round((w / v.vw) * 1000) / 1000 : null;
      return { ...base, ...(ratio ? { pixelsPerCss: ratio, cssPixels: ratio === 1 } : {}), dataUrl: url(o.format, shot.data), ...(w ? { width: w, height: Math.round(v.vh * ratio) } : out(v.vw, v.vh)), region: { x: sx, y: sy, width: v.vw, height: v.vh }, ...(ratio && ratio !== 1 ? { hint: `divide picture x and y by ${ratio} for click x= y=` } : {}) };
    }
    region.width = Math.min(region.width, Math.max(1, v.pageWidth - region.x));
    region.height = Math.min(region.height, Math.max(1, v.pageHeight - region.y));
    if (region.x >= v.pageWidth || region.y >= v.pageHeight) return { ok: false, error: `the page is ${v.pageWidth} x ${v.pageHeight}: that area lies outside it` };
    // Wider than the window (owner, Nov 16 2026: wide pictures as well as long ones): the page is
    // laid out that wide first, so what lies to the right is drawn (a sheet draws more columns).
    if (region.x + region.width > v.vw) {
      await setViewport(Math.min(region.x + region.width, WIDE_MAX), v.vh);
      v = await view();
    }
    const width = Math.min(region.width, Math.max(1, v.vw - region.x));

    // A picture's clip is measured from the top left of the page. The browser draws only what
    // the visible area holds (hidden and minimised pages: tester, #234), so:
    // - a region within the first 16000 px: the visible area is made tall enough to hold it with
    //   the page unscrolled, one picture, sticky headers where they really are;
    // - deeper or taller: the visible area one slice tall, scrolled to each slice in turn.
    const bottom = region.y + region.height;
    const parts = [];
    let cut = false;
    let got = 0;
    try {
      if (bottom <= FULL_SLICE * 2) {
        if (bottom > v.vh) {
          await setViewport(v.vw, bottom);
          v = await view();
        }
        await scrollTo(0, 0);
        const shot = await picture({ x: region.x, y: region.y, width, height: region.height });
        parts.push(shot.data);
        got = region.height;
      } else {
        await setViewport(v.vw, FULL_SLICE);
        v = await view();
        for (let at = 0; at < region.height; at += FULL_SLICE) {
          const top = region.y + at;
          // From the second slice on, what stays put on screen (sticky headers, fixed bars) is
          // hidden, or it is drawn again at the top of every slice over the page below it.
          if (at > 0 && at === FULL_SLICE) await evalIn(HIDE_FIXED);
          const [, sy] = await scrollTo(0, top);
          const rows = Math.min(FULL_SLICE, region.height - at, sy + v.vh - top);
          if (rows <= 0) { cut = true; break; }
          const shot = await picture({ x: region.x, y: top, width, height: rows }, "png");
          parts.push(shot.data);
          got += rows;
          // A window cannot draw a visible area over about 16000 px of page: the rest of a
          // taller one comes only with no window (gamblium-cli hide).
          if (!/Headless/.test(navigator.userAgent) && top + rows >= FULL_SLICE * 2 && at + rows < region.height) { cut = true; break; }
        }
      }
    } finally {
      await evalIn(SHOW_FIXED).catch(() => {});
      if (!keepScroll) await evalIn(`window.scrollTo({ left: ${x0}, top: ${y0}, behavior: "instant" })`).catch(() => {});
    }
    const fmt = parts.length === 1 ? o.format : "png";
    const answer = { ...base, format: fmt, region: { ...region, width }, ...out(width, got), pageHeight: v.pageHeight, truncated: cut || got < region.height };
    if (cut && !/Headless/.test(navigator.userAgent)) answer.hint = "in a window a picture stops at 16000 px; hide the session (gamblium-cli hide) for the whole of it";
    return parts.length === 1 ? { ...answer, dataUrl: url(fmt, parts[0]) } : { ...answer, parts: parts.map((p) => url("png", p)) };
    }
  });
}

// An address an agent may open: a web page, or a blank tab. Files on this
// computer and the browser's own pages are refused: an agent that could open
// file:///C:/... could read any file the user can.
export function openableUrl(raw) {
  const text = String(raw ?? "").trim();
  if (text === "about:blank") return { ok: true, url: text };
  let u;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: "'" + text.slice(0, 80) + "' is not an address. Give a full one, such as https://example.com/" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, error: "only http and https addresses can be opened, not " + u.protocol + " (files on this computer and browser pages are off limits to agents)" };
  }
  return { ok: true, url: u.href };
}

// A checkpoint name an agent may use: short, printable, no path characters.
export function sessionNameError(raw) {
  const name = String(raw ?? "");
  if (!name.trim()) return "give the session a name";
  if (name.length > 64) return "a session name can be at most 64 characters";
  if (/[\\/:*?"<>|\x00-\x1f]/.test(name) || name.includes("..")) return "a session name cannot contain / \\ : * ? \" < > | or ..";
  return null;
}

// ---- The command runner ----------------------------------------------------------

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const ids = (v) => list(v).map(Number).filter(Number.isInteger);
const errText = (e) => String(e && e.message ? e.message : e);

const tabRow = (t) => ({
  id: t.id, window: t.windowId, index: t.index, title: t.title || "", url: t.pendingUrl || t.url || "", icon: /^https:/.test(t.favIconUrl || "") ? t.favIconUrl : "",
  active: !!t.active, pinned: !!t.pinned, audible: !!t.audible, muted: !!(t.mutedInfo && t.mutedInfo.muted),
  group: t.groupId === undefined || t.groupId === -1 ? null : t.groupId, state: t.discarded ? "asleep" : "awake", loading: t.status === "loading", private: !!t.incognito,
});

const windowRow = (w) => ({
  id: w.id, focused: w.focused, state: w.state, left: w.left, top: w.top, width: w.width, height: w.height, tabs: w.tabs ? w.tabs.length : undefined,
});

// One id per tab for its whole life (owner, Nov 13 2026). The browser gives
// a tab a NEW id when it is put to sleep (chrome.tabs.discard) and on some
// wakes, so an agent holding the id `open` returned would lose its tab.
// `fwd` maps every id a tab had to the one it has now (chains collapsed);
// `origin` maps the id it has now to the first one. Commands take any of
// them; every answer names the tab by its first id.
const ALIAS_LIMIT = 4000;

function trim(o) {
  const keys = Object.keys(o);
  for (const k of keys.slice(0, Math.max(0, keys.length - ALIAS_LIMIT))) delete o[k];
  return o;
}

export function emptyIdMaps() {
  return { fwd: {}, origin: {} };
}

export function noteReplaced(maps, added, removed) {
  const fwd = {};
  for (const [k, v] of Object.entries((maps && maps.fwd) || {})) fwd[k] = v === removed ? added : v;
  fwd[removed] = added;
  delete fwd[added];
  const origin = { ...((maps && maps.origin) || {}) };
  const first = origin[removed] ?? removed;
  delete origin[removed];
  origin[added] = first;
  return { fwd: trim(fwd), origin: trim(origin) };
}

// ---- GIF recorder (record-start) state, shared with background.js ------------------------------
export const REC_KEY = "agentRecording";
// Ops that change what the page shows (a new document, a reload, history). The default recording
// mode frames only on these, so a run full of silent background evals does not fill the GIF.
const FRAME_ON_NAVIGATE = new Set(["open", "navigate", "reload", "full-reload", "back", "forward", "activate"]);
/** Does an auto (per-command) frame get taken for this op, in this recording mode? */
export function recordWants(mode, op, snapEval) {
  if (mode === "command") return true;
  if (mode === "manual") return false;
  // "navigate" (default): page-changing ops, plus eval when the recording opted into snapping on it.
  return FRAME_ON_NAVIGATE.has(op) || (!!snapEval && op === "eval");
}
/** A hidden tab is discarded and comes back under a new id: keep the recording bound to it, so a
 *  freeze/discard mid-run does not silently stop the GIF (called from background.js onReplaced). */
export async function recordingTabReplaced(added, removed) {
  const st = (await chrome.storage.local.get({ [REC_KEY]: null }))[REC_KEY];
  if (st && st.on && st.tab === removed) await chrome.storage.local.set({ [REC_KEY]: { ...st, tab: added } });
}

export function followId(maps, id) {
  let i = id;
  const fwd = (maps && maps.fwd) || {};
  for (let n = 0; n < 20 && fwd[i] !== undefined; n++) i = fwd[i];
  return i;
}

export function firstId(maps, id) {
  const origin = (maps && maps.origin) || {};
  return typeof id === "number" && origin[id] !== undefined ? origin[id] : id;
}

// An answer with every tab named by its first id.
export function answerIds(answer, maps) {
  if (!answer || typeof answer !== "object" || !maps) return answer;
  const one = (x) => (x && typeof x === "object" && typeof x.id === "number" ? { ...x, id: firstId(maps, x.id) } : firstId(maps, x));
  const out = { ...answer };
  for (const key of ["tab", "tabs", "slept", "closed"]) {
    if (Array.isArray(out[key])) out[key] = out[key].map(one);
    else if (out[key] !== undefined && key === "tab") out[key] = one(out[key]);
  }
  if (typeof out.tabId === "number") out.tabId = firstId(maps, out.tabId);
  return out;
}

// After a restart (a session shown or hidden, stopped and started) every tab
// is new. The tabs it had are opened again, and each takes over the id it had.
export function adoptIds(maps, pairs) {
  const fwd = { ...((maps && maps.fwd) || {}) };
  const origin = { ...((maps && maps.origin) || {}) };
  for (const [old, now] of pairs) {
    if (!Number.isInteger(old) || !Number.isInteger(now) || old === now) continue;
    delete fwd[now];
    fwd[old] = now;
    origin[now] = old;
  }
  return { fwd: trim(fwd), origin: trim(origin) };
}

export function idPairs(text) {
  return list(text).map((p) => p.split(":").map(Number)).filter((p) => p.length === 2 && p.every(Number.isInteger));
}

// Set by makeCtl: the tab's id now, and the last address it was on.
let idNow = async (id) => id;
let lastUrlOf = async () => null;

async function resolveTab(tab) {
  if (typeof tab === "number") return chrome.tabs.get(tab);
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!active) throw new Error("there is no active tab; pass tab=<id>");
  return active;
}

function tabIds(cmd) {
  const many = ids(cmd.tabs);
  if (many.length) return many;
  if (typeof cmd.tab === "number") return [cmd.tab];
  throw new Error("pass tab=<id> or tabs=<id,id,...>");
}

// Follows the tab if the browser gives it a new id meanwhile (a wake can).
async function tabNow(tabId) {
  try {
    return await chrome.tabs.get(tabId);
  } catch (e) {
    const id = await idNow(tabId);
    if (id === tabId) throw e;
    return chrome.tabs.get(id);
  }
}

async function waitLoaded(tabId, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = await tabNow(tabId);
    if (t.status === "complete") return t;
    tabId = t.id;
    await sleepMs(50);
  }
  return tabNow(tabId);
}

// A sleeping tab holds no page. A command for it wakes that one tab (and
// only that one) and waits for its page, so a session can keep every tab
// asleep until it is worked on.
// It wakes on the page it was last on: a sleeping tab can hold an earlier
// address than the one the agent had moved it to (tester, Nov 13 2026).
async function wake(tab) {
  if (!tab.discarded) return tab;
  const last = await lastUrlOf(tab.id);
  if (last && last !== tab.url && /^https?:/.test(last)) await chrome.tabs.update(tab.id, { url: last });
  else await chrome.tabs.reload(tab.id);
  return waitLoaded(tab.id, 15000);
}

/** In the page: fills the sign-in form (the visible password field and the user name field
 *  before it) and submits it. Nothing is returned but what was done. */
function pageLogin(user, pass, submit, site) {
  // The tab may have moved on since the login was asked for, or sent the sign-in to another site:
  // the same rule as the helper's (logins.rs host_matches), looked at right before typing.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname) || /\.localhost$/i.test(location.hostname);
  const bare = (h) => String(h).toLowerCase().replace(/^www\./, "");
  const here = bare(local ? location.host : location.hostname);
  const own = here === bare(site) || ["accounts.", "login.", "signin.", "auth.", "id.", "sso."].some((p) => here === p + bare(site));
  if (!own || !(location.protocol === "https:" || local)) return { ok: false, elsewhere: true, error: "the sign-in moved to " + location.host + ", which this saved login is not for: nothing was typed there" };
  const visible = (e) => !!e && e.offsetParent !== null && !e.disabled && !e.readOnly;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  const put = (e, v) => {
    e.focus();
    setter.call(e, v);
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const userSel = 'input[type=email], input[autocomplete~=username], input[name*=user i], input[name*=login i], input[name*=email i], input[id*=user i], input[id*=email i], input[id*=login i], input[type=text], input:not([type])';
  const pw = [...document.querySelectorAll("input[type=password]")].find(visible) || null;
  let u = null;
  if (pw) {
    const scope = pw.form || document;
    u = [...scope.querySelectorAll(userSel)].filter(visible).filter((e) => e.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null;
  } else {
    u = [...document.querySelectorAll(userSel)].find(visible) || null;
  }
  if (!pw && !u) return { ok: false, error: "no sign-in form on this page" };
  if (u && user) put(u, user);
  if (pw) put(pw, pass);
  if (submit) {
    const field = pw || u;
    const form = field.form;
    const buttons = [...(form || document).querySelectorAll('button, input[type=submit], [role=button]')].filter(visible);
    const btn = buttons.find((b) => b.type === "submit" && form) || buttons.find((b) => /^(log ?in|sign ?in|next|continue|submit)$/i.test((b.textContent || b.value || "").trim()));
    if (btn) btn.click();
    else if (form) form.requestSubmit ? form.requestSubmit() : form.submit();
    else field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  }
  return { ok: true, step: pw ? "password" : "username" };
}

/** The tab, aimed at one of its frames when a command names it (frame=<address>): the exact
 *  address, else the same page with other parameters, else the only frame of that site. */
async function inFrame(tab, address) {
  if (address === undefined || address === null || address === "") return tab;
  if (typeof address === "number") return { ...tab, inFrame: address };
  const frames = ((await chrome.webNavigation.getAllFrames({ tabId: tab.id }).catch(() => null)) || []).filter((f) => f.frameId !== 0);
  const cut = (u, n) => { try { const x = new URL(u); return n ? x.origin : x.origin + x.pathname; } catch { return ""; } };
  const only = (list) => (list.length === 1 ? list[0] : null);
  const f = frames.find((x) => x.url === address) || only(frames.filter((x) => cut(x.url) === cut(address))) || only(frames.filter((x) => cut(address, 1) && cut(x.url, 1) === cut(address, 1))) || only(frames.filter((x) => x.url.includes(address)));
  if (!f) throw new Error("the page has no frame " + String(address).slice(0, 120) + (frames.length ? "; its frames: " + frames.slice(0, 8).map((x) => x.url.slice(0, 120)).join(", ") : "") + ". Any part of the address that fits one frame will do, and tree gives refs inside frames");
  return { ...tab, inFrame: f.frameId };
}

async function inPage(tab, func, args, world, again = false, limitMs = 10000) {
  const frame = tab.inFrame;
  tab = await wake(tab);
  const run = chrome.scripting.executeScript({ target: { tabId: tab.id, ...(frame ? { frameIds: [frame] } : {}) }, func, args, ...(world ? { world } : {}) });
  const timeout = new Promise((r) => setTimeout(() => r("timeout"), limitMs));
  let result;
  try {
    result = await Promise.race([run, timeout]);
  } catch (e) {
    const msg = errText(e);
    // A tab caught while waking or loading (tester, Nov 15 2026: an https page answered "cannot
    // be scripted" after 96 s): look at the tab as it is now, let it finish, and try once more.
    if (/permission|Cannot access/i.test(msg) && !again) {
      const now = await chrome.tabs.get(tab.id).catch(() => null);
      const url = now ? now.pendingUrl || now.url || "" : "";
      if (now && (/^https?:/i.test(url) || !url || url === "about:blank" || now.status === "loading")) {
        const loaded = await waitLoaded(tab.id, 15000).catch(() => now);
        return inPage({ ...(loaded || now), inFrame: frame }, func, args, world, true, limitMs);
      }
      if (now) tab = now;
    }
    if (/permission|Cannot access/i.test(msg) && !/^https?:/i.test(tab.url || tab.pendingUrl || "")) {
      // A new session starts on Gamblium's New Tab page: say what to do instead of why it failed
      // (Dec 18 2026, trying the CLI as an agent: "text" right after "create" gave the long reason).
      if (String(tab.url || "").startsWith(chrome.runtime.getURL("newtab/")) || /^chrome:\/\/newtab/.test(tab.url || "")) {
        return { ok: false, error: "this tab is the New Tab page, which has nothing to read: open a web page first (gamblium-cli <session> open https://...)" };
      }
      // No extension may script these, in any profile (tester, Nov 14 2026: the advice below was wrong for them).
      return { ok: false, error: "this kind of page (data:, chrome:, file:, the Web Store, other extensions) cannot be scripted by an extension; open its content from an http(s) address. (" + msg + ")" };
    }
    if (/permission|Cannot access/i.test(msg)) {
      return { ok: false, needsPageAccess: true, error: "Gamblium may not look at this page. Use a named session (gamblium-cli), or ask the person to switch on Settings > Agents > \"Let command-line agents control this profile\". (" + msg + ")" };
    }
    return { ok: false, error: msg };
  }
  if (result === "timeout") return { ok: false, timedOut: true, error: "the page did not answer; it may be frozen in the background. Use activate first." };
  // A function that threw in the page comes back as null: nearly always a selector the page cannot read.
  if (!result || !result[0] || result[0].result === null || result[0].result === undefined) {
    const selector = (args || []).find((a) => typeof a === "string" && /[.#[\]>:=]/.test(a));
    return { ok: false, error: "the page gave no answer" + (selector ? "; is this a valid CSS selector? " + selector.slice(0, 120) : "") };
  }
  return result[0].result;
}

function pageHistory(step) {
  history.go(step);
  return { ok: true };
}

// Back or forward. The browser's own Back skips pages that moved on without a
// real click, which is every page an agent drove, so fall back to the page's
// history, which does not skip them.
async function historyStep(tab, step) {
  const before = tab.url;
  try {
    await (step < 0 ? chrome.tabs.goBack(tab.id) : chrome.tabs.goForward(tab.id));
  } catch (e) {
    const r = await inPage(tab, pageHistory, [step]);
    if (!r || r.ok === false) return { ok: false, error: errText(e) };
  }
  for (let i = 0; i < 40; i++) {
    await sleepMs(150);
    const t = await chrome.tabs.get(tab.id);
    if (t.url !== before && t.status === "complete") return { ok: true, tab: tabRow(t) };
  }
  return { ok: false, error: "there is no page to go " + (step < 0 ? "back" : "forward") + " to" };
}

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => typeof obj[k] === "number").map((k) => [k, obj[k]]));
const need = (cmd, ...keys) => {
  const missing = keys.filter((k) => cmd[k] === undefined || cmd[k] === "");
  if (missing.length) throw new Error(cmd.op + " needs " + missing.map((k) => k + "=...").join(" "));
};
// Where an empty value means something: clearing a field, an option with no value.
const needGiven = (cmd, ...keys) => {
  const missing = keys.filter((k) => cmd[k] === undefined);
  if (missing.length) throw new Error(cmd.op + " needs " + missing.map((k) => k + "=...").join(" "));
};

// deps: functions from the background script that commands reuse.
// Commands that change browser or Gamblium settings. An agent may run them
// only while the user's permission is in force (asked in the user's own
// Gamblium: not now, 30 minutes, 1, 2 or 6 hours, or never ask).
export const NEEDS_PERMISSION = new Set(["settings-set", "proxy-set"]);

// A page that is a check for people ("verify you are human"), by its title
// or address. An agent cannot pass one and must not try; left running in a
// session with no window such a page took 10 to 70% of one core and grew by
// about 4 MB a second (tester). The command's answer names it, the tab is
// stopped, and a person can open the session in a window to pass the check.
export function wallOf(title, url) {
  const t = String(title || "").trim().toLowerCase();
  const u = String(url || "").toLowerCase();
  if (u.includes("/cdn-cgi/challenge-platform") || t === "just a moment..." || t.startsWith("attention required")) return "cloudflare";
  if (/^(verify(ing)? (that )?you are (a )?human|are you a robot|human verification|security check)/.test(t)) return "check";
  return null;
}
export const WALL_HINT = "This page is a check for people. Show the session in a window (gamblium-cli open <name>), pass the check there, then hide it again. The tab has been stopped meanwhile.";
// Cloudflare's automatic check ("Just a moment...") passes by itself in an
// ordinary browser window and never in a hidden (headless) one, whose
// clearance also does not carry over (tester, Nov 13 2026). Gamblium does not
// disguise a hidden browser; the session can run as a real window instead.
export const AUTO_CHECK_HINT_HIDDEN = "This site runs an automatic check that a hidden browser does not pass. Run `gamblium-cli set <name> window=on`, then repeat the command with wait=true: the session then runs as an ordinary, minimised browser window, where this check usually passes by itself within 10 s. If the check asks for a click or a picture, a person must do it: `gamblium-cli open <name>`. The tab has been stopped meanwhile.";
export const AUTO_CHECK_HINT_WINDOW = "The site is checking the browser. In a window this usually passes by itself in about 10 s: `wait-load`, or repeat the command shortly. If it asks for a click or a picture, a person must do it in the session's window.";
const CHECK_WAIT_MS = 30000;
async function waitPastCheck(tabId, ms) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    await sleepMs(500);
    const t = await tabNow(tabId).catch(() => null);
    if (!t) return null;
    tabId = t.id;
    if (t.status === "complete" && !wallOf(t.title, t.url)) return { ...t, waitedMs: Date.now() - start };
  }
  return null;
}

export function wallHint(wall, noWindow) {
  if (wall === "cloudflare") return noWindow ? AUTO_CHECK_HINT_HIDDEN : AUTO_CHECK_HINT_WINDOW;
  return WALL_HINT;
}

// The agent profile's own copy of the extension (it may read every page). The normal copy has the
// cookies permission too (for downloads behind a login), so that is no test (review 2, 3.1).
const agentProfileOnly = () => (chrome.runtime.getManifest().host_permissions || []).includes("<all_urls>");

export function makeCtl(deps) {
  // Hidden Chromium batches persistent cookie writes. Remember only when a
  // change happened, never a cookie or site. A worker restart can drop this hint.
  let cookieChangedAt = 0;
  if (deps.noWindow) globalThis.chrome?.cookies?.onChanged?.addListener(({ cookie }) => {
    if (!cookie.session) cookieChangedAt = Date.now();
  });
  const idMaps = async () => (deps.idMaps ? deps.idMaps() : null);
  if (deps.idMaps) idNow = async (id) => followId(await deps.idMaps(), id);
  if (deps.lastUrl) lastUrlOf = (id) => deps.lastUrl(id);
  // Gamblium's downloader's ids are 16 hex characters; the browser's are numbers.
  const ownId = (id) => /^[0-9a-f]{16}$/.test(String(id));
  const ownDo = async (id, action) => {
    const r = await deps.ownAction(String(id), action);
    return r && r.ok === false ? { ok: false, error: r.error || "failed" } : { ok: true, id: String(id), engine: "gamblium" };
  };

  const net = deps.net || null;
  const NOT_HERE = { ok: false, needsAgentProfile: true, error: "this works only in an agent's own browser (a named session, or gamblium launch --agent), not in a person's window" };
  const held = (work) => async (c) => (net ? work(c) : NOT_HERE);
  const captureFilter = (c) => {
    const filter = {};
    if (c.q !== undefined) filter.text = String(c.q);
    if (c.method) filter.method = String(c.method).toUpperCase();
    if (c.status !== undefined) filter.statusClass = Number(String(c.status)[0]);
    if (c.errors === true) filter.errorsOnly = true;
    if (typeof c.tab === "number") filter.tabId = c.tab;
    return filter;
  };

  const handlers = {
    // ---- browser
    help: async () => ({ ok: true, ops: Object.fromEntries(Object.entries(OPS).map(([k, [group, args, about]]) => [k, { group, args, about }])) }),
    info: async () => {
      const m = chrome.runtime.getManifest();
      const helper = await deps.native({ type: "ping" });
      return {
        ok: true, extension: m.version_name || m.version, name: m.name, agentProfile: (m.host_permissions || []).includes("<all_urls>"),
        pageAccess: await chrome.permissions.contains({ origins: ["<all_urls>"] }),
        cookies: !!chrome.cookies, realInput: !!chrome.debugger, hidden: /Headless/.test(navigator.userAgent), helper: helper.ok ? helper.version : null, browserPid: helper.browserPid ?? null,
        profile: await deps.profileInfo(), commands: Object.keys(OPS).length,
      };
    },

    // ---- tabs
    tabs: async (c) => {
      // A tab our freezer holds answers no page command until it is shown: say so before an agent tries.
      const frozen = deps.frozenTabs ? await deps.frozenTabs() : {};
      let tabs = (await chrome.tabs.query({})).map((t) => (frozen[t.id] && !t.discarded && (!t.active || deps.noWindow) ? { ...tabRow(t), state: "frozen" } : tabRow(t)));
      if (c.q !== undefined) {
        const q = String(c.q).toLowerCase();
        tabs = tabs.filter((t) => t.title.toLowerCase().includes(q) || t.url.toLowerCase().includes(q));
      }
      if (c.closing && cookieChangedAt) {
        return { ok: true, tabs, cookieWaitMs: Math.max(0, 31000 - (Date.now() - cookieChangedAt)) };
      }
      return { ok: true, tabs };
    },
    // The body of an address, fetched with this session's sign-ins, with no tab and no download
    // (a CSV export, an API's JSON, a sheet as text). Text only, at most max characters.
    fetch: async (c) => {
      need(c, "url");
      const addr = openableUrl(c.url);
      if (!addr.ok || addr.url === "about:blank") return { ok: false, error: addr.error || "fetch needs a web address" };
      const max = Math.min(Math.max(1000, Number(c.max) || 200000), 2000000);
      try {
        const r = await fetch(addr.url, { credentials: "include", redirect: "follow" });
        const type = r.headers.get("content-type") || "";
        if (!/^(text\/|application\/(json|xml|javascript|csv|x-www-form-urlencoded)|[^;]*\+(json|xml))/i.test(type) && type) {
          return { ok: false, status: r.status, contentType: type, error: "not text (" + type + "): open it, or download it" };
        }
        // Read only up to max (a large body read whole could take the worker down).
        const reader = r.body ? r.body.getReader() : null;
        const dec = new TextDecoder();
        let body = "";
        let truncated = false;
        if (reader) {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            body += dec.decode(value, { stream: true });
            if (body.length >= max) { truncated = true; reader.cancel().catch(() => {}); break; }
          }
          body += dec.decode();
        }
        if (!type && /[\x00-\x08\x0e-\x1f]/.test(body.slice(0, 1024))) return { ok: false, status: r.status, error: "not text (no content type, binary): open it, or download it" };
        return { ok: r.ok, ...(r.ok ? {} : { error: "the site answered " + r.status }), status: r.status, url: r.url, contentType: type, length: Math.min(body.length, max), truncated, text: body.slice(0, max) };
      } catch (e) {
        return { ok: false, error: "could not fetch it: " + errText(e) };
      }
    },
    // Text pasted into the focused field or the selected cell, as a person's Ctrl+V would bring
    // it (Sheets and Docs take a whole tab-separated block). selector= focuses a field first.
    paste: async (c) => {
      need(c, "text");
      const t = await resolveTab(c.tab);
      if (c.selector) {
        const focused = await inPage(t, pageAct, ["focus", c.selector, null]);
        if (!focused || focused.ok === false) return focused;
      }
      return inPage(t, pagePaste, [String(c.text)]);
    },
    open: async (c) => {
      need(c, "url");
      const addr = openableUrl(c.url);
      if (!addr.ok) return addr;
      c = { ...c, url: addr.url };
      // With rules or a trace on, the tab is made ready before its page is asked for: they hold from
      // the first request.
      const first = !!net && net.active();
      let t = await chrome.tabs.create({ url: first ? "about:blank" : c.url, active: !c.background, ...(typeof c.window === "number" ? { windowId: c.window } : {}) });
      const id = t.id;
      if (first) {
        await net.ensure(id);
        await chrome.tabs.update(id, { url: c.url });
      }
      // An address that is a file (a CSV export) becomes a download and its tab goes away: say so,
      // not a tab id that answers nothing (Nov 16 2026). `fetch url=` reads such a body as text.
      const gone = { ok: false, becameDownload: true, error: "that address is a file: it became a download and its tab closed. Read it as text with: fetch url=<address>" };
      try {
        if (c.wait) t = await waitLoaded(id);
      } catch (e) {
        if (!(await chrome.tabs.get(id).catch(() => null))) return gone;
        return { ok: false, tab: id, error: "the page did not load: " + errText(e) };
      }
      // A page that is there cannot become a download any more: no waiting for that (it was 0.3 s,
      // or 0.9 s without wait=true, on every page).
      const there = (x) => x && /^https?:/.test(x.url || "") && !x.pendingUrl;
      for (const end = Date.now() + (c.wait ? 300 : 900); Date.now() < end && t && !there(t);) {
        await sleepMs(30);
        t = await chrome.tabs.get(id).catch(() => null);
      }
      t = await chrome.tabs.get(id).catch(() => null);
      if (t && first && c.url !== "about:blank" && t.url === "about:blank" && !t.pendingUrl) {
        await chrome.tabs.remove(id).catch(() => {});
        return gone;
      }
      if (!t) return gone;
      return { ok: true, tab: tabRow(t) };
    },
    close: async (c) => {
      const list = c.tab === undefined && c.tabs === undefined ? [(await resolveTab()).id] : tabIds(c);
      await chrome.tabs.remove(list);
      return { ok: true, closed: list };
    },
    activate: async (c) => {
      const t = await resolveTab(c.tab);
      // In a person's window, an agent wakes the tab where it is; it is shown (the person's view
      // changed, their window raised) only when asked with show=true (review 2, 3.4).
      if (!agentProfileOnly() && c.show !== true) {
        if (t.discarded) await chrome.tabs.reload(t.id);
        return { ok: true, tab: tabRow(await waitLoaded(t.id, 15000)), shown: false, note: "woken in place: this is a person's window (add show=true to show it to them)" };
      }
      await chrome.tabs.update(t.id, { active: true });
      await chrome.windows.update(t.windowId, { focused: true });
      return { ok: true, tab: tabRow(await waitLoaded(t.id, 15000)) };
    },
    navigate: async (c) => {
      need(c, "url");
      const addr = openableUrl(c.url);
      if (!addr.ok) return addr;
      const t = await resolveTab(c.tab);
      await chrome.tabs.update(t.id, { url: addr.url });
      return { ok: true, tab: tabRow(c.wait ? await waitLoaded(t.id) : await chrome.tabs.get(t.id)) };
    },
    reload: async (c) => {
      const t = await resolveTab(c.tab);
      await chrome.tabs.reload(t.id);
      return { ok: true, tab: tabRow(c.wait ? await waitLoaded(t.id) : await chrome.tabs.get(t.id)) };
    },
    "full-reload": async (c) => {
      const t = await resolveTab(c.tab);
      if (!deps.fullReload) return { ok: false, error: "full-reload is for an agent's profile" };
      await deps.fullReload(t);
      return { ok: true, full: true, tab: tabRow(await waitLoaded(t.id)) };
    },
    lean: async (c) => (deps.lean ? deps.lean(c.on !== false) : { ok: false, error: "not available in this profile" }),
    back: async (c) => historyStep(await resolveTab(c.tab), -1),
    forward: async (c) => historyStep(await resolveTab(c.tab), 1),
    duplicate: async (c) => ({ ok: true, tab: tabRow(await chrome.tabs.duplicate((await resolveTab(c.tab)).id)) }),
    pin: async (c) => ({ ok: true, tab: tabRow(await chrome.tabs.update((await resolveTab(c.tab)).id, { pinned: c.on !== false })) }),
    mute: async (c) => ({ ok: true, tab: tabRow(await chrome.tabs.update((await resolveTab(c.tab)).id, { muted: c.on !== false })) }),
    move: async (c) => {
      need(c, "tab");
      const moved = await chrome.tabs.move(c.tab, { index: typeof c.index === "number" ? c.index : -1, ...(typeof c.window === "number" ? { windowId: c.window } : {}) });
      return { ok: true, tab: tabRow(moved) };
    },
    zoom: async (c) => {
      const t = await resolveTab(c.tab);
      const factor = Number(c.factor);
      if (c.factor !== undefined) {
        if (!(factor >= 0.25 && factor <= 5)) return { ok: false, error: "factor must be between 0.25 and 5" };
        await chrome.tabs.setZoom(t.id, factor);
      }
      return { ok: true, tab: t.id, factor: await chrome.tabs.getZoom(t.id) };
    },
    group: async (c) => {
      const groupId = await chrome.tabs.group({ tabIds: tabIds(c) });
      const update = {};
      if (c.title !== undefined) update.title = String(c.title);
      if (c.color !== undefined) update.color = String(c.color);
      if (Object.keys(update).length) await chrome.tabGroups.update(groupId, update);
      return { ok: true, group: groupId };
    },
    ungroup: async (c) => {
      await chrome.tabs.ungroup(tabIds(c));
      return { ok: true };
    },
    sleep: async (c) => {
      const slept = [];
      for (const id of tabIds(c)) {
        try {
          await discardTab(id);
          slept.push(id);
        } catch {
          // The showing tab of a window cannot sleep.
        }
      }
      return { ok: true, slept };
    },
    "tab-ids-adopt": async (c) => {
      const pairs = idPairs(c.pairs);
      if (deps.adoptIds) await deps.adoptIds(pairs);
      return { ok: true, adopted: pairs.length };
    },
    "sleep-others": async () => {
      const tabs = await chrome.tabs.query({ active: false, discarded: false });
      const slept = [];
      for (const t of tabs) {
        if (t.audible || t.pinned) continue;
        try {
          await discardTab(t.id);
          slept.push(t.id);
        } catch {
          // Could not sleep this one.
        }
      }
      return { ok: true, slept };
    },

    // ---- windows
    windows: async () => ({ ok: true, windows: (await chrome.windows.getAll({ populate: true })).map(windowRow) }),
    "window-open": async (c) => {
      if (c.url !== undefined) {
        const addr = openableUrl(c.url);
        if (!addr.ok) return addr;
        c = { ...c, url: addr.url };
      }
      const first = !!net && net.active() && !!c.url; // as in open
      const w = await chrome.windows.create({ ...(c.url ? { url: first ? "about:blank" : c.url } : {}), ...pick(c, ["left", "top", "width", "height"]) });
      if (first) {
        await net.ensure(w.tabs[0].id);
        await chrome.tabs.update(w.tabs[0].id, { url: c.url });
      }
      return { ok: true, window: windowRow(w), tab: w.tabs && w.tabs[0] ? w.tabs[0].id : null };
    },
    "window-close": async (c) => {
      need(c, "window");
      await chrome.windows.remove(c.window);
      return { ok: true };
    },
    "window-focus": async (c) => {
      need(c, "window");
      if (!agentProfileOnly() && c.show !== true) return { ok: false, error: "this is a person's window: it is raised only with show=true" };
      return { ok: true, window: windowRow(await chrome.windows.update(c.window, { focused: true })) };
    },
    "window-set": async (c) => {
      need(c, "window");
      if (!agentProfileOnly() && c.show !== true) return { ok: false, error: "this is a person's window: it is moved or resized only with show=true" };
      const bounds = pick(c, ["left", "top", "width", "height"]);
      let w = null;
      // The browser refuses a position together with maximized, minimized or fullscreen.
      if (Object.keys(bounds).length) w = await chrome.windows.update(c.window, { state: "normal", ...bounds });
      if (c.state) w = await chrome.windows.update(c.window, { state: String(c.state) });
      if (!w) return { ok: false, error: "window-set needs left, top, width, height or state" };
      return { ok: true, window: windowRow(w) };
    },

    // ---- read
    page: async (c) => inPage(await inFrame(await resolveTab(c.tab), c.frame), pageInfo, []),
    text: async (c) => inPage(await inFrame(await resolveTab(c.tab), c.frame), pageText, [c.selector || null, Number(c.max) || 50000]),
    html: async (c) => inPage(await inFrame(await resolveTab(c.tab), c.frame), pageHtml, [c.selector || null, Number(c.max) || 200000]),
    links: async (c) => inPage(await inFrame(await resolveTab(c.tab), c.frame), pageLinks, [Number(c.max) || 300]),
    elements: async (c) => {
      need(c, "selector");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageElements, ["selector", c.selector, Number(c.max) || 50]);
    },
    forms: async (c) => inPage(await inFrame(await resolveTab(c.tab), c.frame), pageElements, ["forms", null, Number(c.max) || 200]),
    find: async (c) => {
      if (c.query !== undefined) return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageFind, [String(c.query), Math.max(1, Math.min(50, Number(c.max) || 20))]);
      if (c.text === undefined) return { ok: false, error: "find needs text=<text it shows> or query=<what it is, e.g. \"search box\">" };
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageElements, ["text", String(c.text), Number(c.max) || 30]);
    },
    attr: async (c) => {
      need(c, "selector", "name");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageAttr, [c.selector, String(c.name)]);
    },
    storage: async (c) => inPage(await inFrame(await resolveTab(c.tab), c.frame), pageStorage, [c.kind === "session" ? "session" : "local"]),
    screenshot: async (c) => {
      // until=<css> (or untiltext=<text>): a page drawn by its scripts is pictured once that is there.
      if (c.until !== undefined || c.untiltext !== undefined) {
        const w = await handlers.wait({ tab: c.tab, ...(c.until !== undefined ? { selector: String(c.until) } : { text: String(c.untiltext) }), ...(c.ms !== undefined ? { ms: c.ms } : {}) });
        if (!w || w.ok === false) return { ...(w || {}), ok: false, error: "screenshot: " + ((w && w.error) || "the wait failed") };
      }
      const t = await resolveTab(c.tab);
      let o;
      try {
        o = shotOptions(c);
      } catch (e) {
        return { ok: false, error: errText(e) };
      }
      const plain = !o.full && !o.area && !o.selector && !o.scroller && o.scrollY === undefined && o.scrollX === undefined && !o.viewport && o.scale === 1 && o.format === "png" && !o.delay;
      if (chrome.debugger) {
        // No need to show the tab; works minimised and with no window.
        await wake(t);
        const shot = await realScreenshot(t.id, o);
        if (shot.ok || !plain) return shot;
      } else if (!plain) {
        return { ok: false, needsAgentProfile: true, error: "these picture options need the agent profile: gamblium launch --agent (or a named session)" };
      }
      if (!t.active) {
        await chrome.tabs.update(t.id, { active: true });
        await waitLoaded(t.id, 15000);
        await sleepMs(300);
      }
      try {
        return { ok: true, tab: t.id, dataUrl: await chrome.tabs.captureVisibleTab(t.windowId, { format: "png" }) };
      } catch (e) {
        return { ok: false, needsPageAccess: true, error: "Gamblium may not take a picture of this page: " + errText(e) };
      }
    },

    // ---- act
    click: async (c) => {
      const at = typeof c.x === "number" && typeof c.y === "number";
      if (!c.selector && c.text === undefined && !at) return { ok: false, error: "click needs selector=<css>, text=<visible text> or x=<px> y=<px>" };
      const t = await resolveTab(c.tab);
      const text = c.text === undefined ? null : String(c.text);
      const mods = modifierBits(c.modifiers);
      if (mods === null) return { ok: false, error: "modifiers are ctrl, shift, alt, meta (joined with +)" };
      if (mods) {
        // Ctrl+click and the like: only real input carries the keys to the page.
        if (!chrome.debugger) return { ok: false, needsAgentProfile: true, error: "a click with modifiers needs real input: the agent profile or a named session" };
        return at ? realMouse(t.id, c.x, c.y, "click", mods) : realClickElement(t.id, c.selector || null, text, mods, c.nth);
      }
      if (c.real !== true) {
        const r = await inPage(await inFrame(t, c.frame), pageClick, [c.selector || null, text, false, at ? c.x : null, at ? c.y : null, c.nth ?? 1]);
        // A point in a minimised window: only real input can reach it.
        if (at && r && r.ok === false && chrome.debugger && /window is minimised/.test(r.error || "")) return realMouse(t.id, c.x, c.y, "click");
        return r;
      }
      if (at) return realMouse(t.id, c.x, c.y, "click");
      return realClickElement(t.id, c.selector || null, text, 0, c.nth);
    },
    mouse: async (c) => {
      const t = await resolveTab(c.tab);
      const mods = modifierBits(c.modifiers);
      if (mods === null) return { ok: false, error: "modifiers are ctrl, shift, alt, meta (joined with +)" };
      let x = c.x;
      let y = c.y;
      if ((typeof x !== "number" || typeof y !== "number") && c.selector) {
        const p = await inPage(t, pagePoint, [c.selector]);
        if (!p || p.ok === false) return p;
        x = p.x;
        y = p.y;
      }
      if (typeof x !== "number" || typeof y !== "number") return { ok: false, error: "mouse needs x=<px> y=<px> (from the top left of the visible page), selector=<css> or ref=<ref>" };
      return realMouse(t.id, x, y, c.action === undefined ? "click" : String(c.action), mods);
    },
    type: async (c) => {
      // real=true with no selector types into whatever has the focus (Claude in Chrome's type).
      if (c.real === true && !c.selector) {
        need(c, "text");
        return realText((await resolveTab(c.tab)).id, String(c.text), !!c.submit);
      }
      need(c, "selector");
      needGiven(c, "text");
      const t = await inFrame(await resolveTab(c.tab), c.frame);
      if (c.real !== true) return inPage(t, pageType, [c.selector, String(c.text), !!c.submit]);
      const focused = await inPage(t, pageAct, ["focus", c.selector, null]);
      if (!focused || focused.ok === false) return focused;
      return realText(t.id, String(c.text), !!c.submit);
    },
    press: async (c) => {
      need(c, "key");
      const t = await resolveTab(c.tab);
      const times = Math.max(1, Math.min(100, Number(c.repeat) || 1));
      if (c.real !== true) {
        // "Control+k" is one chord, not a key with that name.
        const chord = String(c.key).length > 1 && String(c.key).includes("+") ? keyEvent(String(c.key)) : null;
        if (chord && !chord.ok) return chord;
        const key = chord ? { key: chord.event.key, modifiers: chord.event.modifiers || 0 } : String(c.key);
        let r;
        for (let i = 0; i < times; i++) {
          r = await inPage(await inFrame(i ? await chrome.tabs.get(t.id) : t, c.frame), pageAct, ["press", i ? null : c.selector || null, key]);
          if (!r || r.ok === false) return r;
        }
        return times > 1 ? { ...r, times } : r;
      }
      if (c.selector) {
        const focused = await inPage(t, pageAct, ["focus", c.selector, null]);
        if (!focused || focused.ok === false) return focused;
      }
      return times > 1 ? realKeyRepeat(t.id, String(c.key), times) : realKey(t.id, String(c.key));
    },
    // The owner's saved login, typed into this page without the agent seeing it (logins.rs).
    login: async (c) => {
      const t = await resolveTab(c.tab);
      let host = "";
      try {
        const u = new URL(t.url);
        // A dev site on this computer is saved with its port (logins.rs site_of).
        host = isLocalHost(u.hostname) ? u.host : u.hostname;
      } catch { /* not a web page */ }
      // https only; plain http only on this computer (local dev sites: localhost, *.localhost, 127.0.0.1).
      if (!host || !(/^https:/i.test(t.url || "") || isLocalHost(host.replace(/:\d+$/, "")))) return { ok: false, error: "log in only on an https page (or a dev site on this computer): open the site's sign-in page first" };
      const r = await deps.native({ type: "login-fill", host, ...(c.username ? { username: String(c.username) } : {}) });
      if (!r || r.ok === false) return { ok: false, error: (r && r.error) || "the helper did not answer" };
      if (r.allowed === false) {
        return { ok: false, needsPermission: true, error: r.asked ? "the owner was asked to let agents use saved logins; try again once they have answered" : "agents may not use saved logins; the owner allows it in their own Gamblium (Settings > Agents)" };
      }
      if (r.none) return { ok: false, error: `no saved login for ${host}; the owner adds one in their own Gamblium, Settings > Agents` };
      const submit = c.submit !== false;
      let done = await inPage(t, pageLogin, [r.username, r.password, submit, r.site]);
      // Sign-in in two steps (the name first, then the password on the next screen).
      if (done && done.ok && done.step === "username" && submit) {
        for (let i = 0; i < 16; i++) {
          await sleepMs(600);
          const has = await inPage(t, () => [...document.querySelectorAll("input[type=password]")].some((e) => e.offsetParent !== null), []).catch(() => false);
          if (has === true) {
            done = await inPage(t, pageLogin, ["", r.password, true, r.site]);
            break;
          }
        }
      }
      if (!done || done.ok === false) return { ok: false, site: r.site, error: (done && done.error) || "could not fill the sign-in form" };
      return { ok: true, site: r.site, filled: done.step === "password" ? "user name and password" : "user name only (no password field appeared)", submitted: submit };
    },
    select: async (c) => {
      need(c, "selector");
      needGiven(c, "value");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageAct, ["select", c.selector, String(c.value)]);
    },
    check: async (c) => {
      need(c, "selector");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageAct, ["check", c.selector, c.on !== false]);
    },
    hover: async (c) => {
      need(c, "selector");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageAct, ["hover", c.selector, null]);
    },
    focus: async (c) => {
      need(c, "selector");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageAct, ["focus", c.selector, null]);
    },
    submit: async (c) => {
      need(c, "selector");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageAct, ["submit", c.selector, null]);
    },
    scroll: async (c) => {
      const t = await resolveTab(c.tab);
      if (c.direction !== undefined) {
        const d = wheelDelta(c.direction, c.amount);
        if (!d) return { ok: false, error: "direction must be up, down, left or right" };
        const at = typeof c.x === "number" && typeof c.y === "number";
        if (c.real === true) {
          if (!chrome.debugger) return { ok: false, needsAgentProfile: true, error: "the real wheel needs the agent profile or a named session" };
          const mid = at ? null : await inPage(t, () => ({ x: Math.round(innerWidth / 2) || 640, y: Math.round(innerHeight / 2) || 400 }), []);
          return realWheel(t.id, at ? c.x : mid.x, at ? c.y : mid.y, d[0], d[1]);
        }
        return inPage(t, pageWheel, [at ? c.x : null, at ? c.y : null, d[0], d[1]]);
      }
      return inPage(t, pageScroll, [typeof c.y === "number" ? c.y : null, typeof c.by === "number" ? c.by : null, c.selector || null, c.to || null]);
    },
    wait: async (c) => {
      if (!c.selector && c.text === undefined && c.ms !== undefined) {
        // A plain pause (Claude in Chrome's wait): at most 30 s.
        const ms = Math.max(0, Math.min(30000, Number(c.ms) || 0));
        await sleepMs(ms);
        return { ok: true, waitedMs: ms };
      }
      if (!c.selector && c.text === undefined) return { ok: false, error: "wait needs selector=<css>, text=<text>, or ms=<pause> alone" };
      const t = await resolveTab(c.tab);
      const end = Date.now() + (Number(c.ms) || 10000);
      const wantGone = c.gone === true;
      for (;;) {
        const at = await inFrame(await chrome.tabs.get(t.id), c.frame).catch(() => null); // its frame may still be on the way
        const found = !at ? false : await inPage(at, pageHas, [c.selector || null, c.text === undefined ? null : String(c.text)]);
        if (found && found.ok === false && (found.needsPageAccess || found.badSelector)) return found;
        // A page that gave no answer (moving on, frozen) says neither "there" nor "gone".
        if (typeof found === "boolean" && found !== wantGone) return { ok: true, found: found === true };
        if (Date.now() >= end) return { ok: false, found: found === true, error: "timed out waiting for " + (c.selector || c.text) + (wantGone ? " to go away" : "") };
        await sleepMs(250);
      }
    },
    "wait-load": async (c) => {
      const t = await waitLoaded((await resolveTab(c.tab)).id, Number(c.ms) || 20000);
      return { ok: t.status === "complete", tab: tabRow(t), ...(t.status === "complete" ? {} : { error: "still loading" }) };
    },
    eval: async (c) => {
      need(c, "code");
      const t = await resolveTab(c.tab);
      const json = c.json === true || c.json === "true";
      const parsed = (r) => {
        if (!json || !r || r.ok === false || typeof r.value !== "string") return r;
        try { return { ...r, value: JSON.parse(r.value) }; } catch (e) { return { ok: false, error: "json=true: the value is not JSON (" + String(e.message || e) + ")" }; }
      };
      // limit=<seconds>: longer than the page's usual 10 s, for this one eval (at most 120; give the
      // command a --timeout above it). `wait` already means "wait for the page" elsewhere.
      const limitS = Math.min(120, Math.max(10, Number(c.limit) || 10));
      if (c.real === true) return parsed(await realEval(t.id, String(c.code), limitS * 1000));
      const r = await inPage(t, pageEval, [String(c.code), json], "MAIN", false, limitS * 1000);
      if (r && r.timedOut) return { ok: false, error: `the code ran longer than ${limitS} s and was left running in the page; give it limit=<seconds> (up to 120) and a --timeout above that, or log progress with console.log` };
      // A site that forbids eval: in the agent profile, run it the other way.
      if (r && r.ok === false && chrome.debugger && /unsafe-eval|Content Security Policy|Trusted ?Type|EvalError/i.test(r.error || "")) {
        return parsed(await realEval(t.id, String(c.code), limitS * 1000));
      }
      return r;
    },

    // ---- Claude in Chrome parity (owner, Nov 29 2026) -------------------------------------------
    tree: async (c) => {
      const filter = c.filter === "interactive" ? "interactive" : "all";
      const tab = await resolveTab(c.tab);
      const max = Math.max(1000, Number(c.max) || 50000);
      const read = (at, ref, left) => inPage(at, pageTree, [filter, Math.max(1, Math.min(60, Number(c.depth) || 15)), ref, left]);
      const mark = (r, id) => (r && r.tree ? { ...r, tree: r.tree.replace(/\[(ref_\d+)\]/g, `[f${id}_$1]`) } : r);
      const from = c.ref ? refFrame(c.ref) : null;
      if (from !== null) return mark(await read(await inFrame(tab, from), String(c.ref).replace(/^f\d+_/, ""), max), from);
      if (c.frame) {
        const at = await inFrame(tab, c.frame);
        return mark(await read(at, null, max), at.inFrame);
      }
      const page = await read(tab, c.ref ? String(c.ref) : null, max);
      if (c.ref || !page || page.ok === false || typeof page.tree !== "string") return page;
      // What its frames hold comes after the page, each element with a ref that says its frame.
      const frames = ((await chrome.webNavigation.getAllFrames({ tabId: tab.id }).catch(() => null)) || []).filter((f) => f.frameId !== 0 && /^(https?:|about:srcdoc)/.test(f.url)).slice(0, 12);
      for (const f of frames) {
        const left = max - page.tree.length;
        if (left < 1000) break;
        const r = mark(await read({ ...tab, inFrame: f.frameId }, null, left).catch(() => null), f.frameId);
        if (!r || !r.tree) continue;
        page.tree += `${page.tree ? "\n" : ""}- frame ${JSON.stringify(f.url.slice(0, 160))}\n` + r.tree.split("\n").map((l) => "  " + l).join("\n");
        page.nodes += r.nodes || 0;
      }
      return page;
    },
    fill: async (c) => {
      need(c, "selector");
      needGiven(c, "value");
      return inPage(await inFrame(await resolveTab(c.tab), c.frame), pageFill, [c.selector, c.value]);
    },
    drag: async (c) => {
      const from = point(c.from);
      const to = point(c.to);
      if (!from || !to) return { ok: false, error: "drag needs from=<x,y> to=<x,y>, points of the visible page" };
      const mods = modifierBits(c.modifiers);
      if (mods === null) return { ok: false, error: "modifiers are ctrl, shift, alt, meta (joined with +)" };
      return realDrag((await resolveTab(c.tab)).id, from, to, Math.max(2, Math.min(60, Number(c.moves) || 12)), mods);
    },
    upload: async (c) => {
      const t = await resolveTab(c.tab);
      if (c.shot === true) {
        // A picture of a tab (this one by default), given to a field or dropped at a point.
        const at = typeof c.x === "number" && typeof c.y === "number";
        if (!c.selector && !at) return { ok: false, error: "upload shot=true needs selector=<css>|ref=<ref> (a file field) or x= y= (a drop zone)" };
        const shot = await handlers.screenshot({ tab: typeof c.from === "number" ? c.from : Number(c.from) || t.id });
        if (!shot || !shot.ok || !shot.dataUrl) return shot && shot.ok === false ? shot : { ok: false, error: "no picture was taken" };
        return inPage(await chrome.tabs.get(t.id), pagePutFile, [c.selector || null, at ? c.x : null, at ? c.y : null, shot.dataUrl, String(c.filename || "screenshot.png")]);
      }
      need(c, "selector");
      const files = Array.isArray(c.files) ? c.files.map(String) : [];
      if (!files.length) return { ok: false, error: "upload needs files=<path,path,...> (files on this computer) or shot=true" };
      // Files from this computer only into an agent's browser, never into a person's window
      // (their signed-in sites), whatever else they allowed.
      if (!chrome.debugger || !agentProfileOnly()) return { ok: false, needsAgentProfile: true, error: "uploading files from this computer works only in an agent's browser (a named session or gamblium launch --agent), not in a person's window" };
      await wake(t);
      return realUploadFiles(t.id, c.selector, files);
    },
    console: async (c) => {
      const t = await resolveTab(c.tab);
      const list = await consoleTabs();
      if (c.stop === true) {
        const left = list.filter((id) => id !== t.id);
        await setConsoleTabs(left);
        await consoleRegister(left);
        return { ok: true, tab: t.id, watching: false };
      }
      let started = false;
      if (!list.includes(t.id)) {
        await setConsoleTabs([...list, t.id]);
        started = true;
      }
      await consoleRegister(await consoleTabs());
      // Into the page now as well.
      await consoleInject(t.id);
      const r = await inPage(await chrome.tabs.get(t.id), consoleRead, [c.pattern ? String(c.pattern) : null, c.errors === true, Math.max(1, Math.min(1000, Number(c.limit) || 100)), c.clear === true], "MAIN");
      return started && r && r.ok ? { ...r, tab: t.id, note: "this tab is watched from now on (also after it navigates); earlier messages are not known: run console again to read new ones" } : r && r.ok ? { ...r, tab: t.id } : r;
    },
    "record-start": async (c) => recordStart(await resolveTab(c.tab), c),
    "record-frame": async (c) => recordFrameNow(c.label),
    "record-stop": async () => recordStop(),
    "record-save": async (c) => {
      if (!c.out) return { ok: false, error: "record-save needs out=<file.gif>" };
      return recordSave({ labels: c.labels !== false, clicks: c.clicks !== false, progress: c.progress !== false, width: Number(c.width) || 900, delayMs: Number(c.ms) || 1200 });
    },
    "record-clear": async () => recordClear(),
    "video-start": held(async (c) => net.videoStart(await wake(await resolveTab(c.tab)), c)),
    "video-stop": held(async (c) => (need(c, "out"), net.videoStop())),
    "trace-start": held((c) => net.traceStart(c)),
    "trace-stop": held(async (c) => (need(c, "out"), net.traceStop())),
    pdf: async (c) => {
      need(c, "out");
      const options = pdfOptions(c);
      return realPdf((await wake(await resolveTab(c.tab))).id, options);
    },

    // ---- downloads
    // Every download goes through Gamblium's downloader (owner, Nov 14 2026); only what the
    // browser alone can fetch (blob:, data:) is the browser's, and the answer says so
    // (engine: "browser"). Our ids are 16 hex characters, the browser's are numbers.
    downloads: async (c) => {
      const limit = Number(c.limit) || 50;
      const ours = (await deps.ownJobs()).map((j) => ({ ...j, engine: "gamblium" }));
      const browser = (await deps.downloadsList(limit)).map((d) => ({
        id: d.id, engine: "browser", url: d.url, path: d.filename, name: String(d.filename || "").split(/[\\/]/).pop(),
        state: d.state === "complete" ? "done" : d.state === "interrupted" ? "error" : d.paused ? "paused" : "downloading",
        done: d.bytesReceived, size: d.totalBytes, error: d.error,
      }));
      let items = [...ours, ...browser];
      if (c.state) items = items.filter((d) => d.state === c.state);
      return { ok: true, downloads: items.slice(0, limit) };
    },
    download: async (c) => {
      need(c, "url");
      const url = String(c.url);
      if (/^https?:\/\//i.test(url)) {
        const r = await deps.ownDownload(url, c.filename);
        if (!r || r.ok === false || !r.download) return { ok: false, error: (r && r.error) || "Gamblium's downloader did not start" };
        if (c.wait) return handlers["download-wait"]({ id: r.download, ms: c.ms });
        return { ok: true, id: r.download, engine: "gamblium" };
      }
      const id = await chrome.downloads.download({ url, ...(c.filename ? { filename: String(c.filename), conflictAction: "uniquify" } : {}) });
      const note = "a blob: or data: address is fetched by the browser itself";
      if (c.wait) return { ...(await handlers["download-wait"]({ id, ms: c.ms })), engine: "browser", note };
      return { ok: true, id, engine: "browser", note };
    },
    "download-wait": async (c) => {
      need(c, "id");
      if (ownId(c.id)) {
        const end = Date.now() + (Number(c.ms) || 25000);
        for (;;) {
          const j = (await deps.ownJobs()).find((x) => x.id === String(c.id));
          if (!j) return { ok: false, error: "no download " + c.id };
          if (j.state === "done") return { ok: true, download: j };
          if (j.state === "error") return { ok: false, download: j, error: "the download failed: " + (j.error || "error") };
          if (j.state === "paused") return { ok: false, download: j, error: "the download is paused; download-resume continues it" };
          if (Date.now() >= end) return { ok: false, download: j, error: "still downloading; ask again with download-wait" };
          await sleepMs(500);
        }
      }
      const end = Date.now() + (Number(c.ms) || 25000);
      for (;;) {
        const [d] = await chrome.downloads.search({ id: c.id });
        if (!d) return { ok: false, error: "no download " + c.id };
        const row = { id: d.id, state: d.state, filename: d.filename, bytesReceived: d.bytesReceived, totalBytes: d.totalBytes, error: d.error || null };
        if (d.state === "complete") return { ok: true, download: row };
        if (d.state === "interrupted") return { ok: false, download: row, error: "the download failed: " + (d.error || "interrupted") };
        if (Date.now() >= end) return { ok: false, download: row, error: "still downloading; ask again with download-wait" };
        await sleepMs(300);
      }
    },
    "download-pause": async (c) => (need(c, "id"), ownId(c.id) ? ownDo(c.id, "pause") : deps.downloadsAction(c.id, "pause")),
    "download-resume": async (c) => (need(c, "id"), ownId(c.id) ? ownDo(c.id, "resume") : deps.downloadsAction(c.id, "resume")),
    "download-cancel": async (c) => (need(c, "id"), ownId(c.id) ? ownDo(c.id, "cancel") : deps.downloadsAction(c.id, "cancel")),
    "download-erase": async (c) => (need(c, "id"), ownId(c.id) ? ownDo(c.id, "remove") : deps.downloadsAction(c.id, "erase")),
    "download-delete": async (c) => {
      need(c, "id");
      if (ownId(c.id)) return ownDo(c.id, "delete");
      await chrome.downloads.removeFile(c.id).catch(() => {}); // already gone is fine
      await chrome.downloads.erase({ id: c.id });
      return { ok: true };
    },
    "download-rules": async (c) => {
      if (c.enabled !== undefined) await chrome.storage.local.set({ routingEnabled: c.enabled === true });
      const s = await chrome.storage.local.get({ routingEnabled: false, rules: null });
      return { ok: true, enabled: s.routingEnabled, rules: s.rules || deps.defaultDownloadRules };
    },

    // ---- network capture
    route: held((c) => net.route(c)),
    "route-list": held(() => net.routeList()),
    "route-remove": held((c) => net.routeRemove(c.id)),
    "capture-start": async (c) => {
      if (c.bodies !== true) return deps.capture.start();
      if (!net) return NOT_HERE;
      const r = await deps.capture.start();
      return r.ok ? { ...r, bodies: true, ...(await net.bodiesOn(c.tab)) } : r;
    },
    "capture-stop": async () => {
      if (net) await net.bodiesOff();
      return deps.capture.stop();
    },
    "capture-status": async () => ({ ok: true, ...(await deps.capture.status()) }),
    "capture-list": async (c) => {
      return { ok: true, requests: await deps.capture.list(captureFilter(c), Number(c.limit) || 100) };
    },
    "capture-get": async (c) => {
      need(c, "id");
      const r = await deps.capture.get(String(c.id));
      if (!r) return { ok: false, error: "no recorded request " + c.id };
      // An agent sees sign-in headers as their length (review 2, 3.2); the person's own Security
      // page keeps them, for a replay on a target they may test.
      const hide = (list) => (Array.isArray(list) ? list.map((h) => (h && SECRET_HEADER.test(h.name) ? { ...h, value: `(${String(h.value ?? "").length} characters)` } : h)) : list);
      const out = JSON.parse(JSON.stringify(r));
      // Every headers list wherever it sits (record.requestHeaders, ...; review 3, A5).
      const walk = (o) => { if (!o || typeof o !== "object") return; for (const k of Object.keys(o)) { if (/headers$/i.test(k)) o[k] = hide(o[k]); else walk(o[k]); } };
      walk(out);
      // A curl command carries the same headers: given only when it holds none of them.
      if (typeof out.curl === "string" && /-H\s+'(cookie|set-cookie|authorization|proxy-authorization|x-api-key|x-auth-token|x-csrf-token)\s*:/i.test(out.curl)) out.curl = "(not given to agents: it holds sign-in headers)";
      const body = net ? net.bodyOf(r.record, { max: Math.max(1, Number(c.max) || 20000), file: c.out !== undefined }) : {};
      if (c.out !== undefined && !body.dataUrl) return { ok: false, error: "there is no body to save: " + (body.bodyNote || "bodies are kept only in an agent's own browser") };
      return { ok: true, ...out, ...body };
    },
    "capture-save": held(async (c) => (need(c, "out"), net.har(captureFilter(c)))),
    "capture-clear": async () => {
      if (net) net.bodiesClear();
      return deps.capture.clear();
    },

    // ---- security (through the helper; the scope rule applies and an agent cannot widen the scope)
    "scope-list": async () => deps.native({ type: "scope-list" }),
    "scope-check": async (c) => (need(c, "host"), deps.native({ type: "scope-check", host: String(c.host) })),
    audit: async (c) => (need(c, "url"), deps.native({ type: "audit", url: String(c.url), cve: c.cve === true })),
    scan: async (c) => (need(c, "target"), deps.native({ type: "scan", target: String(c.target), ...(c.ports !== undefined ? { ports: String(c.ports) } : {}) })),
    cve: async (c) => (need(c, "product", "version"), deps.native({ type: "cve", product: String(c.product), version: String(c.version) })),
    trace: async (c) => (need(c, "host"), deps.native({ type: "trace", host: String(c.host) })),

    // ---- settings
    settings: async () => ({ ok: true, settings: await deps.settingsGet() }),
    "settings-set": async (c) => {
      const changes = {};
      for (const [key, raw] of Object.entries(c)) {
        if (key === "op") continue;
        const v = validateSetting(key, raw);
        if (!v.ok) return v;
        changes[key] = v.value;
      }
      if (!Object.keys(changes).length) return { ok: false, error: "settings-set needs at least one <key>=<value>" };
      await chrome.storage.local.set(changes);
      return { ok: true, changed: changes, settings: await deps.settingsGet() };
    },
    proxy: async () => deps.proxyGet(),
    "proxy-set": async (c) => deps.proxySet({ mode: c.mode, scheme: c.scheme, host: c.host, port: c.port, bypass: list(c.bypass) }),

    // ---- memory
    stats: async () => deps.tabStats(),
    freeze: async (c) => deps.native({ type: "freeze", pids: ids(c.pids) }),
    thaw: async (c) => deps.native({ type: "thaw", pids: ids(c.pids) }),
    trim: async (c) => deps.native({ type: "trim", pids: ids(c.pids) }),

    // ---- sessions
    "session-list": async () => ({ ok: true, sessions: await deps.sessionList() }),
    fork: async (c) => (need(c, "name"), deps.fork ? deps.fork(String(c.name), c.hidden !== false) : { ok: false, error: "fork is not available here" }),
    "session-save": async (c) => {
      const bad = sessionNameError(c.name);
      if (bad) return { ok: false, error: bad };
      return deps.sessionSave({ name: c.name, scope: "all", closeAfter: c.closeAfter === true, withPages: c.withPages !== false });
    },
    "session-restore": async (c) => deps.sessionRestore({ name: c.name, withSettings: c.withSettings === true }),
    "session-delete": async (c) => (need(c, "name"), deps.sessionDelete({ name: String(c.name) })),
    "session-export": async (c) => {
      need(c, "name");
      const session = await deps.sessionExport(String(c.name));
      return session ? { ok: true, session } : { ok: false, error: "no session named " + c.name };
    },
    "session-import": async (c) => deps.sessionImport({ session: c.session }),

    // ---- cookies (only where the extension was given the permission: the agent profile)
    cookies: async (c) => {
      if (!agentProfileOnly()) return { ok: false, error: "cookies are only available in the agent profile" };
      if (!c.url && !c.domain) return { ok: false, error: "cookies needs url=<address> or domain=<domain>" };
      const found = await chrome.cookies.getAll(c.url ? { url: String(c.url) } : { domain: String(c.domain) });
      return { ok: true, cookies: found.map((k) => ({ name: k.name, value: k.value, domain: k.domain, path: k.path, secure: k.secure, httpOnly: k.httpOnly, sameSite: k.sameSite, expires: k.expirationDate || null })) };
    },
    "cookie-set": async (c) => {
      if (!agentProfileOnly()) return { ok: false, error: "cookies are only available in the agent profile" };
      need(c, "url", "name");
      needGiven(c, "value");
      const set = await chrome.cookies.set({ url: String(c.url), name: String(c.name), value: String(c.value), ...(c.path ? { path: String(c.path) } : {}), ...(c.secure === true ? { secure: true } : {}), ...(c.httpOnly === true ? { httpOnly: true } : {}) });
      return set ? { ok: true, cookie: { name: set.name, domain: set.domain, path: set.path } } : { ok: false, error: "the browser refused that cookie" };
    },
    "cookie-remove": async (c) => {
      if (!agentProfileOnly()) return { ok: false, error: "cookies are only available in the agent profile" };
      need(c, "url", "name");
      const removed = await chrome.cookies.remove({ url: String(c.url), name: String(c.name) });
      return { ok: !!removed, ...(removed ? {} : { error: "no such cookie" }) };
    },
    "state-save": held(async (c) => (need(c, "out"), net.stateSave(c))),
    "state-load": held((c) => (c.state === undefined ? { ok: false, error: "state-load needs file=<file.json>" } : net.stateLoad(c.state))),
  };

  // ---- GIF recording (Claude in Chrome's gif_creator) -----------------------------------------
  // record-start takes a first picture of the tab; then every command that acts on that tab adds
  // one (with where it clicked and what it did, never what was typed); record-stop takes the last;
  // record-save out=<file.gif> draws them into an animated GIF. Pictures are kept in the
  // extension's storage, not in the worker, so a worker restart in between loses nothing.
  const REC = REC_KEY;
  const REC_MAX = 300;
  const recState = async () => (await chrome.storage.local.get({ [REC]: null }))[REC];
  const frameKey = (i) => `agentRecFrame:${i}`;
  // `auto` frames (one per command) obey the recording's mode; explicit frames (start / end /
  // record-frame) always take. Identical consecutive pictures are dropped (a frozen or just-woken
  // tab repaints the same view), and the recording stops growing at its cap.
  async function recordFrame(tabId, label, at, { auto = false, op } = {}) {
    const st = await recState();
    if (!st || !st.on || st.tab !== tabId) return;
    if (auto && !recordWants(st.mode, op, st.eval)) return;
    if (st.frames >= (st.cap || REC_MAX)) return;
    const shot = await handlers.screenshot(chrome.debugger ? { tab: tabId, format: "jpeg", quality: 60 } : { tab: tabId }).catch(() => null);
    if (!shot || !shot.ok || !shot.dataUrl) return;
    if (st.frames > 0) {
      const k = frameKey(st.frames - 1);
      const prev = (await chrome.storage.local.get(k))[k];
      if (prev && prev.dataUrl === shot.dataUrl) return; // same pixels as the last one: a repaint, not a change
    }
    await chrome.storage.local.set({ [frameKey(st.frames)]: { dataUrl: shot.dataUrl, label: String(label || "").slice(0, 80), at: at || null }, [REC]: { ...st, frames: st.frames + 1 } });
  }
  async function recordClear() {
    const st = await recState();
    if (st) await chrome.storage.local.remove([REC, ...Array.from({ length: st.frames }, (_, i) => frameKey(i))]);
    return { ok: true, cleared: st ? st.frames : 0 };
  }
  async function recordStart(t, c = {}) {
    await recordClear();
    const mode = ["navigate", "command", "manual"].includes(c.on) ? c.on : "navigate";
    const cap = Math.max(2, Math.min(REC_MAX, Number(c.cap) || 60));
    const snapEval = c.eval === true || c.eval === "true";
    await chrome.storage.local.set({ [REC]: { on: true, tab: t.id, frames: 0, started: Date.now(), mode, eval: snapEval, cap } });
    await recordFrame(t.id, "start");
    const how = mode === "manual" ? "only record-frame adds a picture" : mode === "command" ? "every command on this tab adds a picture" : `a picture when the page changes${snapEval ? " or an eval changes it" : ""}`;
    return { ok: true, recording: true, tab: t.id, mode, cap, frames: (await recState()).frames, note: `${how}; record-frame for an exact moment; record-stop, then record-save out=<file.gif>` };
  }
  // record-frame: take one picture of the recorded tab right now (an exact moment the agent chose).
  async function recordFrameNow(label) {
    const st = await recState();
    if (!st || !st.on) return { ok: false, error: "nothing is being recorded: record-start first" };
    const before = st.frames;
    await recordFrame(st.tab, label || "mark");
    const now = await recState();
    return now.frames > before ? { ok: true, frames: now.frames } : { ok: true, frames: now.frames, note: "same as the last picture (dropped) or the cap is reached" };
  }
  async function recordStop() {
    const st = await recState();
    if (!st) return { ok: false, error: "nothing is being recorded: record-start first" };
    if (st.on) await recordFrame(st.tab, "end");
    const now = await recState();
    await chrome.storage.local.set({ [REC]: { ...now, on: false } });
    return { ok: true, recording: false, frames: now.frames };
  }
  // A command on the recorded tab: one picture, labelled with what it did.
  function recordLabel(cmd, answer) {
    const target = cmd.ref || cmd.selector || (cmd.op === "click" && cmd.text !== undefined ? JSON.stringify(String(cmd.text).slice(0, 40)) : "");
    if (cmd.op === "navigate" || cmd.op === "open") return `${cmd.op} ${String(cmd.url || "").slice(0, 60)}`;
    if (cmd.op === "press") return `press ${cmd.key}`;
    if (cmd.op === "type" || cmd.op === "fill" || cmd.op === "paste") return `${cmd.op} ${target}`.trim(); // never the text
    if (typeof answer.x === "number" && !target) return `${cmd.op} at ${answer.x},${answer.y}`;
    return `${cmd.op} ${target}`.trim();
  }
  async function recordSave(o) {
    const st = await recState();
    if (!st || !st.frames) return { ok: false, error: "no pictures recorded: record-start, act on the tab, record-stop" };
    if (typeof OffscreenCanvas === "undefined") return { ok: false, error: "this browser cannot draw the GIF here" };
    const keys = Array.from({ length: st.frames }, (_, i) => frameKey(i));
    const stored = await chrome.storage.local.get(keys);
    const frames = keys.map((k) => stored[k]).filter(Boolean);
    const first = await createImageBitmap(await (await fetch(frames[0].dataUrl)).blob());
    const scale = Math.min(1, o.width / first.width);
    const W = Math.max(2, Math.round(first.width * scale));
    const H = Math.max(2, Math.round(first.height * scale));
    const canvas = new OffscreenCanvas(W, H);
    const g = canvas.getContext("2d", { willReadFrequently: true });
    const out = [];
    for (const [i, f] of frames.entries()) {
      const img = await createImageBitmap(await (await fetch(f.dataUrl)).blob());
      g.fillStyle = "#000";
      g.fillRect(0, 0, W, H);
      g.drawImage(img, 0, 0, W, Math.round(img.height * (W / img.width)));
      if (o.clicks && f.at) {
        g.strokeStyle = "#ff7a1a";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(f.at[0] * scale, f.at[1] * scale, 14, 0, Math.PI * 2);
        g.stroke();
      }
      if (o.labels && f.label) {
        g.font = "bold 14px sans-serif";
        const w = Math.min(W - 16, g.measureText(f.label).width + 16);
        g.fillStyle = "rgba(0,0,0,0.75)";
        g.fillRect(8, H - 38, w, 24);
        g.fillStyle = "#fff";
        g.fillText(f.label, 16, H - 21, W - 32);
      }
      if (o.progress) {
        g.fillStyle = "#ff7a1a";
        g.fillRect(0, H - 4, Math.round((W * (i + 1)) / frames.length), 4);
      }
      out.push({ rgba: g.getImageData(0, 0, W, H).data, delayCs: (i === frames.length - 1 ? 2 : 1) * Math.round(o.delayMs / 10) });
    }
    const gif = encodeGif(out, W, H);
    return { ok: true, frames: frames.length, width: W, height: H, dataUrl: "data:image/gif;base64," + toBase64(gif) };
  }

  // ---- run: a list of commands in one call (agents: one round trip instead of forty; Nov 16 2026)
  // Each step goes through ctl like a single command (permission, wake, ids). tab= given to run
  // is every step's tab unless the step names its own. {"op":"pause","ms":n} waits n ms.
  const RUN_MAX_STEPS = 200;
  const RUN_MAX_MS = 120000;
  handlers.run = async (c) => {
    const steps = c.steps;
    if (!Array.isArray(steps) || !steps.length) return { ok: false, error: "run needs steps: a JSON list given with file=<steps.json> (or file=- for standard input)" };
    if (steps.length > RUN_MAX_STEPS) return { ok: false, error: `at most ${RUN_MAX_STEPS} steps in one run` };
    // Every step checked before any runs: a typo in step 30 must not leave steps 1 to 29 done.
    for (const [i, st] of steps.entries()) {
      if (!st || typeof st !== "object" || Array.isArray(st) || typeof st.op !== "string") return { ok: false, step: i, error: `step ${i}: each step is an object with "op"` };
      if (st.op === "run") return { ok: false, step: i, error: `step ${i}: a run cannot hold another run` };
      if (st.op === "pause") {
        if (!(Number(st.ms) >= 0 && Number(st.ms) <= 30000)) return { ok: false, step: i, error: `step ${i}: pause needs ms between 0 and 30000` };
        continue;
      }
      if (!Object.hasOwn(handlers, st.op)) return { ok: false, step: i, error: `step ${i}: unknown command '${st.op}'` };
    }
    const started = Date.now();
    const results = [];
    for (const [i, st] of steps.entries()) {
      if (Date.now() - started > RUN_MAX_MS) return { ok: false, done: i, results, step: i, error: `the run took over ${RUN_MAX_MS / 1000} s: stopped before step ${i}` };
      if (st.op === "pause") {
        // Never past the run's own limit (review 1, #23).
        await sleepMs(Math.max(0, Math.min(Number(st.ms), RUN_MAX_MS - (Date.now() - started))));
        results.push({ step: i, op: "pause", ok: true });
        continue;
      }
      const cmd = { ...st, ...(st.tab === undefined && c.tab !== undefined ? { tab: c.tab } : {}) };
      let r;
      const left = RUN_MAX_MS - (Date.now() - started);
      try {
        r = await Promise.race([ctl(cmd), sleepMs(Math.max(1000, left)).then(() => ({ ok: false, error: `the run reached its ${RUN_MAX_MS / 1000} s limit during step ${i}` }))]);
      } catch (e) {
        r = { ok: false, error: errText(e) };
      }
      results.push({ step: i, op: st.op, ...r });
      if (!r || r.ok === false) {
        // What the page shows now, so the agent can decide without another call.
        const page = await ctl({ op: "text", max: 3000, ...(cmd.tab !== undefined ? { tab: cmd.tab } : {}) }).catch(() => null);
        return { ok: false, done: i, step: i, op: st.op, error: (r && r.error) || "the step failed", results, ...(page && page.ok ? { pageText: page.text } : {}) };
      }
    }
    return { ok: true, done: steps.length, results, ms: Date.now() - started };
  };

  // What a trace leaves out (a run's steps are written down one by one), and what changes the page
  // among the tab commands.
  const NOT_TRACED = new Set(["run", "help", "info", "trace-start", "trace-stop"]);
  const PAGE_CHANGES = new Set(["open", "navigate", "reload", "full-reload", "back", "forward", "activate"]);

  async function ctl(cmd) {
    const handler = Object.hasOwn(handlers, cmd.op) ? handlers[cmd.op] : null;
    if (!handler) return { ok: false, error: "unknown command '" + cmd.op + "'. Try: gamblium ctl help" };
    // Switching download rules on or off is a settings change too (review 2, 3.3).
    if ((NEEDS_PERMISSION.has(cmd.op) || (cmd.op === "download-rules" && cmd.enabled !== undefined)) && deps.permit) {
      const p = await deps.permit(NEEDS_PERMISSION.has(cmd.op) ? cmd.op : "settings-set");
      if (!p || p.allowed !== true) {
        const asked = !!(p && p.asked);
        return {
          ok: false, needsPermission: true, asked,
          error: asked
            ? "Changing settings needs the user's permission. They have been asked (a question on their screen); run the command again once they have answered."
            : "Changing settings needs the user's permission, and their Gamblium is not open to ask. Ask them to open Gamblium, then run the command again.",
        };
      }
    }
    // ref=<ref> (from tree, find, elements, forms) wherever selector= is taken; tree reads from it.
    const asked = cmd.ref;
    if (asked !== undefined && cmd.op !== "tree") {
      const sel = refSelector(asked);
      if (!sel) return { ok: false, error: `ref=${asked} is not a ref: refs look like ref_12 and come from tree, find, elements or forms` };
      if (cmd.selector === undefined) cmd = { ...cmd, selector: sel };
      const inside = refFrame(asked);
      if (inside !== null) {
        if (!FRAME_OPS.has(cmd.op) || cmd.real === true || cmd.modifiers) return { ok: false, error: `${asked} is inside a frame: click, fill, press, type, select, check and the reading commands work there, without real=true or modifiers` };
        cmd = { ...cmd, frame: inside };
      }
    }
    if (cmd.tab !== undefined && typeof cmd.tab !== "number") {
      const n = Number(cmd.tab);
      if (!Number.isInteger(n) || String(cmd.tab).trim() === "") return { ok: false, error: `tab=${String(cmd.tab).slice(0, 40)} is not a tab id: ids are the numbers that tabs lists` };
      cmd = { ...cmd, tab: n };
    }
    try {
      // Any id the tab ever had means the tab it is now.
      const before = await idMaps();
      if (before) {
        if (typeof cmd.tab === "number") cmd = { ...cmd, tab: followId(before, cmd.tab) };
        if (cmd.tabs !== undefined) cmd = { ...cmd, tabs: ids(cmd.tabs).map((i) => followId(before, i)) };
      }
      // A tab the freezer stopped is woken before its command, and the tab
      // counts as in use from now.
      const group = OPS[cmd.op] ? OPS[cmd.op][0] : "";
      const touched = deps.touch ? await deps.touch(typeof cmd.tab === "number" ? cmd.tab : null, group, cmd.op) : null;
      const began = Date.now();
      if (net && typeof touched === "number") await net.ensure(touched).catch(() => {});
      let answer;
      if (asked !== undefined && cmd.op !== "tree" && cmd.selector === refSelector(asked)) {
        const at = await resolveTab(cmd.tab).catch(() => null);
        const way = at ? await inPage(typeof cmd.frame === "number" ? { ...at, inFrame: cmd.frame } : at, pageRefPath, [REF_ATTR, String(asked).replace(/^f\d+_/, "")]).catch(() => null) : null;
        if (typeof way === "string" && way.includes(" >>> ")) cmd = { ...cmd, selector: way };
      }
      try {
        answer = await handler(cmd);
      } catch (e) {
        answer = { ok: false, error: errText(e) };
      }
      if (net && net.traceOn() && !NOT_TRACED.has(cmd.op)) {
        const failed = !answer || answer.ok === false;
        const tab = answer && answer.tab && typeof answer.tab === "object" ? answer.tab.id : touched;
        await net.traceStep(
          { label: recordLabel(cmd, answer || {}), at: began, ms: Date.now() - began, ok: !failed, error: failed ? answer && answer.error : null, tab, picture: failed || group === "act" || PAGE_CHANGES.has(cmd.op) },
          async (id) => ((await handlers.screenshot({ tab: id, format: "jpeg", quality: 55 })) || {}).dataUrl || null,
        ).catch(() => {});
      }
      if (asked !== undefined && answer && answer.ok === false && String(answer.error || "").includes(REF_ATTR)) {
        answer = { ...answer, stale: true, error: `${asked} is no longer on the page (it changed since it was read): read it again with tree or find` };
      }
      // A GIF being recorded of this tab: an auto picture after a command that acts on it (which
      // ones depends on the recording's mode — navigate-only by default, so silent evals do not fill
      // the GIF with duplicate frames).
      if (answer && answer.ok && ["act", "tabs"].includes(group) && !["tabs", "tab-ids-adopt", "sleep", "sleep-others", "close", "run"].includes(cmd.op)) {
        const recTab = answer.tab && typeof answer.tab === "object" ? answer.tab.id : typeof cmd.tab === "number" ? cmd.tab : touched;
        if (typeof recTab === "number") await recordFrame(recTab, recordLabel(cmd, answer), typeof answer.x === "number" && typeof answer.y === "number" ? [answer.x, answer.y] : null, { auto: true, op: cmd.op }).catch(() => {});
      }
      if (answer && answer.ok && deps.park) {
        const tab = answer.tab && typeof answer.tab === "object" ? answer.tab : null;
        const wall = tab ? wallOf(tab.title, tab.url) : wallOf(answer.title, answer.url);
        const id = tab ? tab.id : touched;
        // In a window an automatic check passes by itself within seconds: a
        // command that asked to wait gets the real page, not the check.
        if (wall === "cloudflare" && !deps.noWindow && cmd.wait && tab && typeof id === "number") {
          const passed = await waitPastCheck(id, CHECK_WAIT_MS);
          if (passed) return answerIds({ ...answer, tab: tabRow(passed), checkPassedAfterMs: passed.waitedMs }, await idMaps());
        }
        if (wall && typeof id === "number") {
          // Hidden: stopped (it will not pass). In a window an automatic
          // check is left to run: freezing it would stop it passing.
          if (deps.noWindow || wall !== "cloudflare") await deps.park(id);
          // Hidden and Cloudflare: its half-done check is dropped so a try in a window starts fresh.
          if (deps.noWindow && wall === "cloudflare" && deps.forgetCheck) await deps.forgetCheck(tab ? tab.url : answer.url);
          return answerIds({ ...answer, wall, hint: wallHint(wall, !!deps.noWindow) }, await idMaps());
        }
      }
      // With no window, a page is stopped again once its command is done
      // (after it has loaded and settled). full-reload leaves it running.
      if (deps.rest && answer && answer.ok && cmd.op !== "full-reload") {
        const id = answer.tab && typeof answer.tab === "object" ? answer.tab.id : touched;
        if (typeof id === "number") deps.rest(id);
      }
      return answerIds(answer, await idMaps());
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  }
  // For the test that keeps the command list, the code and the docs in step.
  ctl.ops = Object.keys(handlers);
  return ctl;
}
