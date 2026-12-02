// Everything Claude in Chrome does, done through `gamblium ctl` (owner, Nov 29 2026; the list is
// docs/claude-in-chrome-parity.md). A hidden agent browser (no window ever shows) against a local
// page: refs from tree / find / elements, fill by ref, a stale ref, triple click, Ctrl+click,
// drag, key repeat, wheel scroll of a box under a point, a plain wait, console messages (also
// after a navigation), a file upload and a screenshot dropped into a field, and a GIF recording.
//
//   node tools/parity-check.mjs            (uses target\release\gamblium.exe and this checkout)
//
// Fresh throwaway folder; the browser is closed and the folder removed when done, pass or fail.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const GAMBLIUM = path.resolve("target/release/gamblium.exe");
const HOME = path.resolve(".");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGE = `<!doctype html><meta charset=utf-8><title>Parity test</title>
<style>body{margin:0;font:16px sans-serif} #list{position:absolute;left:20px;top:300px;width:200px;height:100px;overflow:auto;border:1px solid}
#drag{position:absolute;left:400px;top:40px;width:60px;height:60px;background:#c33} #p{position:absolute;left:20px;top:200px;width:300px}</style>
<h1>Parity</h1>
<form><label>Your name <input id=name></label>
<label><input type=checkbox id=agree> I agree</label>
<select id=size><option value=s>Small</option><option value=l>Large</option></select>
<input type=search id=q placeholder="Search products">
<input type=password id=pw value=secret123>
<input type=file id=file multiple>
<button type=button id=go>Add to cart</button></form>
<p id=p>Triple click selects this whole paragraph of words.</p>
<div id=list>${Array.from({ length: 40 }, (_, i) => `<div>row ${i}</div>`).join("")}</div>
<div id=drag></div><div id=drop style="position:absolute;left:400px;top:150px;width:120px;height:60px;border:1px dashed">drop here</div>
<script>
  window.log = [];
  document.getElementById("go").addEventListener("click", (e) => log.push("go:" + (e.ctrlKey ? "ctrl" : "plain") + ":" + e.isTrusted));
  document.getElementById("q").addEventListener("keydown", (e) => log.push("key:" + e.key));
  const d = document.getElementById("drag");
  let down = null;
  d.addEventListener("mousedown", (e) => { down = [e.clientX, e.clientY]; });
  addEventListener("mouseup", (e) => { if (down) { log.push("drag:" + Math.round(e.clientX - down[0]) + "," + Math.round(e.clientY - down[1])); down = null; } });
  document.getElementById("drop").addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; log.push("dropped:" + (f ? f.name + ":" + f.type : "none")); });
  console.log("hello from the page");
  console.error("something broke");
  setTimeout(() => { throw new Error("late failure"); }, 10);
</script>`;
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  if (req.url.startsWith("/two")) return res.end(`<!doctype html><title>Two</title><script>console.warn("second page says hi")</script><p>two</p>`);
  res.end(PAGE);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}`;

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push(!!ok);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + String(detail).slice(0, 160) : ""}`);
};

const prof = fs.mkdtempSync(path.join(os.tmpdir(), "gamblium-parity-"));
const tag = path.basename(prof);
const work = fs.mkdtempSync(path.join(os.tmpdir(), "gamblium-parity-files-"));
const ctl = (...args) =>
  new Promise((res) => {
    execFile(GAMBLIUM, ["ctl", ...args, "--profile", tag], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, cwd: work }, (err, stdout) => {
      try { res(JSON.parse(stdout)); } catch { res({ ok: false, error: "not JSON: " + String(stdout).slice(0, 200) + (err ? " / " + err.message : "") }); }
    });
  });
try {
  execFileSync(GAMBLIUM, ["launch", "--agent", "--hidden", "--user-data-dir", prof, "--", "about:blank"], { encoding: "utf8", env: { ...process.env, GAMBLIUM_HOME: HOME } });
  let info = null;
  for (let i = 0; i < 50; i++) { await sleep(500); info = await ctl("info"); if (info.ok) break; }
  check("the hidden agent browser answers", info && info.ok, info && info.error);
  if (!info || !info.ok) throw new Error("no bridge");

  const opened = await ctl("open", `url=${site}/`, "wait=true");
  const T = `tab=${opened.tab.id}`;
  const log = async () => (await ctl("eval", T, "code=log.join(' ')")).value || "";
  await sleep(400);

  // read_page
  const tree = await ctl("tree", T);
  check("tree: roles, names and refs", tree.ok && /heading "Parity" \[ref_\d+\]/.test(tree.tree) && /button "Add to cart" \[ref_\d+\]/.test(tree.tree), tree.error || tree.tree?.slice(0, 300));
  check("tree: a password's value is never shown", tree.ok && !/secret123/.test(tree.tree) && /password/.test(tree.tree));
  const inter = await ctl("tree", T, "filter=interactive");
  check("tree filter=interactive: fields and buttons only", inter.ok && !/heading/.test(inter.tree) && /textbox "Your name"/.test(inter.tree), inter.tree?.slice(0, 200));
  const small = await ctl("tree", T, "max=1000");
  check("tree max=: cut, and says so", small.ok && small.truncated === true && small.tree.length <= 1000);
  const formRef = /form \[(ref_\d+)\]/.exec(tree.tree || "")?.[1];
  const part = await ctl("tree", T, `ref=${formRef}`);
  check("tree ref=: one part of the page", part.ok && /Add to cart/.test(part.tree) && !/Parity"/.test(part.tree), part.error);

  // find
  const found = await ctl("find", T, "query=search box");
  check("find query=: by what it is for", found.ok && found.elements?.[0]?.tag === "input" && /Search products/.test(found.elements[0].name), JSON.stringify(found.elements?.[0]));
  const cart = await ctl("find", T, "query=add to cart button");
  const cartRef = cart.elements?.[0]?.ref;
  check("find query=: the button comes first, with a ref", cart.ok && cart.elements?.[0]?.tag === "button" && /^ref_\d+$/.test(cartRef || ""), JSON.stringify(cart.elements?.[0]));

  // form_input + refs everywhere
  const nameRef = /textbox "Your name" \[(ref_\d+)\]/.exec(tree.tree)?.[1];
  const agreeRef = /checkbox "I agree" \[(ref_\d+)\]/.exec(tree.tree)?.[1];
  const sizeRef = /combobox[^\n]*\[(ref_\d+)\]/.exec(tree.tree)?.[1];
  const f1 = await ctl("fill", T, `ref=${nameRef}`, "value=Ada Lovelace");
  const f2 = await ctl("fill", T, `ref=${agreeRef}`, "value=true");
  const f3 = await ctl("fill", T, `ref=${sizeRef}`, "value=Large");
  const vals = (await ctl("eval", T, "code=['name', 'agree', 'size'].map((i) => { const e = document.getElementById(i); return e.type === 'checkbox' ? e.checked : e.value; }).join('|')")).value;
  check("fill by ref: text, checkbox, select", f1.ok && f2.ok && f3.ok && vals === "Ada Lovelace|true|l", vals || f1.error || f2.error || f3.error);
  const elems = await ctl("elements", T, "selector=input");
  check("elements: each row has a ref", elems.ok && elems.elements.every((e) => /^ref_\d+$/.test(e.ref)));
  await ctl("eval", T, "code=document.getElementById('go').replaceWith(Object.assign(document.createElement('button'), {id:'go', type:'button', textContent:'Add to cart'})); document.getElementById('go').addEventListener('click', (e) => log.push('go:' + (e.ctrlKey ? 'ctrl' : 'plain') + ':' + e.isTrusted)); 1");
  const stale = await ctl("click", T, `ref=${cartRef}`);
  check("a ref whose element was replaced: says it is gone", stale.ok === false && stale.stale === true && /no longer on the page/.test(stale.error), stale.error);
  check("a made-up ref is refused", (await ctl("click", T, "ref=#go")).ok === false);

  // computer: clicks
  const fresh = (await ctl("find", T, "query=add to cart button")).elements?.[0]?.ref;
  const ctrl = await ctl("click", T, `ref=${fresh}`, "modifiers=ctrl");
  check("click with modifiers=ctrl reaches the page as Ctrl+click", ctrl.ok && /go:ctrl:true/.test(await log()), ctrl.error || (await log()));
  const triple = await ctl("mouse", T, "selector=#p", "action=triple");
  const sel = (await ctl("eval", T, "code=String(getSelection())")).value || "";
  check("mouse action=triple selects the paragraph", triple.ok && /Triple click selects this whole paragraph/.test(sel), triple.error || sel);
  const hover = await ctl("mouse", T, `ref=${fresh}`, "action=move");
  check("mouse action=move with ref= (hover)", hover.ok && hover.action === "move", hover.error);
  const drag = await ctl("drag", T, "from=430,70", "to=530,120");
  check("drag from= to= with the real mouse", drag.ok && /drag:100,50/.test(await log()), drag.error || (await log()));

  // computer: keys, scroll, wait
  await ctl("click", T, "selector=#q", "real=true");
  const rep = await ctl("press", T, "key=ArrowDown", "repeat=5", "real=true");
  check("press repeat=5", rep.ok && ((await log()).match(/key:ArrowDown/g) || []).length === 5, rep.error || (await log()));
  const wheel = await ctl("scroll", T, "direction=down", "amount=2", "x=100", "y=340");
  check("scroll direction= under a point scrolls that box", wheel.ok && wheel.scrolled === "div" && wheel.moved.y > 0, JSON.stringify(wheel));
  const realWheel = await ctl("scroll", T, "direction=down", "amount=1", "x=100", "y=340", "real=true");
  const listTop = (await ctl("eval", T, "code=document.getElementById('list').scrollTop")).value;
  check("scroll real=true: the real wheel", realWheel.ok && listTop > wheel.moved.y, `${listTop} ${realWheel.error || ""}`);
  const t0 = Date.now();
  const w = await ctl("wait", T, "ms=1200");
  check("wait ms= alone pauses", w.ok && Date.now() - t0 >= 1150, JSON.stringify(w));

  // console
  const c1 = await ctl("console", T);
  check("console: the first call starts watching", c1.ok && c1.watching === true && /watched from now/.test(c1.note || ""), c1.error);
  await ctl("eval", T, "code=console.log('after watching'); console.error('bad thing'); setTimeout(() => { throw new Error('thrown later') }, 5); 1");
  await sleep(300);
  const c2 = await ctl("console", T);
  check("console: logs, errors and uncaught errors", c2.ok && c2.messages.some((m) => m.text === "after watching") && c2.messages.some((m) => m.level === "error" && m.text === "bad thing") && c2.messages.some((m) => m.level === "exception" && /thrown later/.test(m.text)), JSON.stringify(c2.messages));
  const c3 = await ctl("console", T, "errors=true", "pattern=bad");
  check("console errors=true pattern=", c3.ok && c3.messages.length === 1 && c3.messages[0].text === "bad thing", JSON.stringify(c3.messages));
  await ctl("navigate", T, `url=${site}/two`, "wait=true");
  await sleep(400);
  const c4 = await ctl("console", T);
  check("console: still watched after a navigation, from the page's start", c4.ok && c4.messages.some((m) => m.text === "second page says hi"), JSON.stringify(c4));
  const c5 = await ctl("console", T, "clear=true");
  const c6 = await ctl("console", T);
  check("console clear=true empties it", c5.ok && c6.ok && c6.count === 0);
  await ctl("console", T, "stop=true");
  await ctl("navigate", T, `url=${site}/`, "wait=true");
  await sleep(300);

  // file_upload / upload_image
  fs.writeFileSync(path.join(work, "a.txt"), "first file");
  fs.writeFileSync(path.join(work, "b.txt"), "second file");
  const up = await ctl("upload", T, "selector=#file", "files=a.txt,b.txt");
  const names = (await ctl("eval", T, "code=[...document.getElementById('file').files].map(f => f.name + ':' + f.size).join(',')")).value;
  check("upload files= (relative paths made whole)", up.ok && names === "a.txt:10,b.txt:11", up.error || names);
  check("upload of a file that is not there is refused", (await ctl("upload", T, "selector=#file", "files=nope.txt")).ok === false);
  check("upload into something that is not a file field is refused", (await ctl("upload", T, "selector=#name", `files=a.txt`)).ok === false);
  const shot = await ctl("upload", T, "selector=#file", "shot=true", "filename=page.png");
  const shotFile = (await ctl("eval", T, "code=[...document.getElementById('file').files].map(f => f.name + ':' + f.type + ':' + (f.size > 1000)).join(',')")).value;
  check("upload shot=true: a picture of the tab into the field", shot.ok && shotFile === "page.png:image/png:true", shot.error || shotFile);

  const dropped = await ctl("upload", T, "shot=true", "x=460", "y=180", "filename=drop.png");
  check("upload shot=true x= y=: dropped on a drop zone", dropped.ok && /dropped:drop.png:image\/png/.test(await log()), dropped.error || (await log()));
  const typedFocus = await ctl("type", T, "text=zz", "real=true");
  check("type real=true with no selector types at the focus", typedFocus.ok, typedFocus.error);

  // browser_batch, inline
  const chainShot = path.join(work, "chain.png");
  const t1 = Date.now();
  const chain = await ctl("click", T, "selector=#go", "then", "wait", "ms=1000", "then", "screenshot", `out=${chainShot}`);
  check("then: click, wait, screenshot in one call; the picture saved", chain.ok && chain.done === 3 && Date.now() - t1 >= 1000 && fs.existsSync(chainShot) && fs.statSync(chainShot).size > 1000 && chain.results[2].saved === chainShot, JSON.stringify(chain).slice(0, 200));
  const broken = await ctl("click", T, "selector=#nothing-here", "then", "wait", "ms=100");
  check("then: stops at the step that fails and says which", broken.ok === false && broken.step === 0 && typeof broken.pageText === "string", JSON.stringify(broken).slice(0, 160));

  // gif_creator
  const r1 = await ctl("record-start", T);
  await ctl("click", T, "selector=#go");
  await ctl("fill", T, "selector=#name", "value=typed secret");
  await ctl("scroll", T, "by=200");
  const r2 = await ctl("record-stop");
  check("record-start / record-stop: a picture per command", r1.ok && r2.ok && r2.frames >= 4, JSON.stringify(r2));
  const gifPath = path.join(work, "run.gif");
  const r3 = await ctl("record-save", `out=${gifPath}`);
  const head = fs.existsSync(gifPath) ? fs.readFileSync(gifPath).subarray(0, 6).toString() : "";
  check("record-save out=: an animated GIF on disk", r3.ok && head === "GIF89a" && fs.statSync(gifPath).size > 2000, r3.error || `${head} ${r3.bytes}`);
  if (process.env.PARITY_KEEP_GIF) fs.copyFileSync(gifPath, process.env.PARITY_KEEP_GIF);
  check("record-clear", (await ctl("record-clear")).ok);
} catch (e) {
  check("the run finished", false, e.message);
} finally {
  try { execFileSync(GAMBLIUM, ["close", "--user-data-dir", prof], { encoding: "utf8" }); } catch { /* already gone */ }
  await sleep(1500);
  for (const d of [prof, work]) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* still closing */ }
  server.close();
}
const failed = checks.filter((c) => !c).length;
console.log(failed ? `\n${failed} of ${checks.length} FAILED` : `\nall ${checks.length} passed`);
process.exit(failed ? 1 : 0);
