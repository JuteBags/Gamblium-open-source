// Photographs the real Gamblium for the film, on a throwaway profile with no window:
//   node marketing/demo-film/capture.mjs            -> shots/*.png and shots/facts.json
// LOCALAPPDATA points at a temporary folder, so nothing of the person's own (name, sites, sessions) can appear.
// Raw debugging socket: a tool that stays attached to a page stops Gamblium from freezing it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
const HERE = import.meta.dirname, OUT = path.join(HERE, 'shots');
const exe = path.join(process.env.LOCALAPPDATA, 'Gamblium', 'app', 'gamblium.exe');
const X = 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// host, title, MB the page holds, icon colour
const SITES = [
  ['fieldnotes', 'A week on the Konkan coast', 38, '#3b3f47'], ['atlas', 'Sprint board', 96, '#7a5c3e'], ['mail', 'Inbox (3)', 84, '#a04a3c'],
  ['harbourprint', 'Invoice 2041', 22, '#4d6b57'], ['kitchen', 'Slow-cooked dal makhani', 46, '#b0803a'], ['reference', 'Array.flatMap()', 30, '#56606e'],
  ['tidetables', 'Tide tables, January', 18, '#4a6a7a'], ['nightradio', 'Night radio, live', 58, '#6a4f7a'], ['paperlane', 'The Monsoon Atlas', 41, '#1f4d3a'],
  ['maps', 'Ferry routes', 120, '#5a7a4a'], ['docs', 'Trip budget', 72, '#8a6a3a'], ['forum', 'Best rain jackets?', 27, '#7a4a4a'],
];
const css = `html{scrollbar-width:none}body{margin:0;background:#fbfbfa;color:#1b1c1f;font:20px/1.7 Georgia,serif}main{max-width:720px;margin:0 auto;padding:64px 32px 500px}h1{font-size:46px;line-height:1.15;margin:0 0 10px}.by{color:#6b6f77;font:15px "Segoe UI",sans-serif;margin-bottom:36px}h2{font-size:28px;margin:44px 0 8px}.pic{height:300px;border-radius:10px;margin:30px 0;background:linear-gradient(#dfe3e6 0 46%,#aeb8bd 46% 60%,#8b979c 60% 76%,#d9d2c4 76%)}form{margin-top:48px;border-top:1px solid #d9dbdf;padding-top:24px}.re{font:18px/1.6 "Segoe UI",sans-serif;margin:26px 0}label{font:600 17px "Segoe UI",sans-serif}textarea{display:block;width:100%;box-sizing:border-box;height:130px;margin-top:12px;padding:14px 16px;border:1px solid #9a9ea6;border-radius:10px;font:18px/1.5 "Segoe UI",sans-serif;background:#fff;color:#1b1c1f}`;
const para = ['The road drops to the sea after the second bend. By four the light goes copper and the fishing boats come in one at a time, engines off for the last stretch.', 'We had planned two nights in the village and stayed for six. Nobody minded. The ferry runs when there are enough people to fill it, which is a better timetable than most.', 'On the third day it rained from breakfast until dark, and we sat under the tin roof reading the same newspaper in turns.', 'If you go, take the early boat. The tide decides everything here: when the shop opens, when the road floods, when lunch is.'];
const ferry = ['It leaves from the end of the fish market, past the ice crates, and nobody sells you a ticket until you are already on board.', 'We shared the deck with two scooters, a wardrobe and a man taking a clock home to be mended. The crossing takes eleven minutes and he told us the whole story of the clock.', 'On the far side the lane climbs through cashew trees to a lighthouse that is open on Thursdays. We were there on a Friday, so we sat on the wall and watched the boat go back without us.', 'Take cash, a hat and something to read. If the flag at the jetty is down, so is the ferry.'];
const readers = [['Meera', 'The lighthouse opens on Sundays too now. Ask for the key at the tea stall.'], ['Joseph', 'I think I met the same man. The clock still runs ten minutes slow.'], ['Anita', 'Is the lane all right after rain? We are going in the first week of July with my parents.'], ['Tomas', 'Read this on the ferry itself. The wardrobe was not on board this time.']];
const article = `<h1>A week on the Konkan coast</h1><div class="by">Field Notes · 9 min read</div>${para.map((p) => `<p>${p}</p>`).join('')}<div class="pic"></div><h2>The ferry</h2>${ferry.map((p) => `<p>${p}</p>`).join('')}<form><label for="c">Leave a comment</label><textarea id="c"></textarea></form>${readers.map(([n, p]) => `<p class="re"><b>${n}</b><br>${p}</p>`).join('')}`;
const srv = http.createServer((q, r) => {
  const s = SITES.find((x) => q.headers.host.startsWith(x[0] + '.'));
  if (!s) { r.writeHead(404); return r.end(); }
  if (q.url === '/i.svg') { r.writeHead(200, { 'content-type': 'image/svg+xml' }); return r.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${s[3]}"/><circle cx="16" cy="16" r="6" fill="#fff"/></svg>`); }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  r.end(`<!doctype html><title>${s[1]}</title><link rel="icon" href="/i.svg"><style>${css}</style><main>${s[0] === 'fieldnotes' ? article : s[0] === 'nightradio' ? `<h1>Night radio</h1><div class="by">On air now · until 02:00</div><div class="pic" style="height:220px"></div><h2>Slow trains, low tides</h2><p>Three hours of quiet records for people who are still at their desk. Tonight: field recordings from a ferry crossing, and a piano that needs tuning.</p><p>Leave it on. It plays until you stop it.</p>` : `<h1>${s[1]}</h1><p>${para.join('</p><p>')}</p>`}</main><script>window.born=Math.random();window.hold=new Float64Array(${s[2]}*131072).map((_,i)=>Math.random());setInterval(()=>{window.beats=(window.beats||0)+1},1000)</script>`);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gamblium-film-')), prof = path.join(root, 'profile');
const env = { ...process.env, LOCALAPPDATA: root }; delete env.GAMBLIUM_HOME;
const port = 9400 + Math.floor(Math.random() * 300);
let ws, n = 1; const waiting = new Map();
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = n++, t = setTimeout(() => { waiting.delete(id); rej(new Error(method + ': no answer')); }, 25000);
  waiting.set(id, (m) => { clearTimeout(t); m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result); });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const on = async (targetId, fn) => { const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }); try { return await fn((m, p) => send(m, p, sessionId), async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(e.slice(0, 80) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; }); } finally { await send('Target.detachFromTarget', { sessionId }).catch(() => {}); } };
const size = (c, w, h, s = 2) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: false }).then(() => c('Emulation.setScrollbarsHidden', { hidden: true }));
const shot = async (c, name) => { const { data } = await c('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64')); console.log(name); };
const facts = {};
try {
  execFileSync(exe, ['launch', '--user-data-dir', prof, '--debug-port', String(port), '--', '--headless=new', '--mute-audio', `--host-resolver-rules=MAP *.example 127.0.0.1:${srv.address().port}`, 'about:blank'], { env, stdio: 'pipe' });
  let url; for (let i = 0; i < 60 && !url; i++) { await sleep(500); url = (await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => ({}))).webSocketDebuggerUrl; }
  ws = new WebSocket(url); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
  let sw; for (let i = 0; i < 80 && !sw; i++) { await sleep(500); sw = (await send('Target.getTargets')).targetInfos.find((x) => x.type === 'service_worker' && x.url === X + 'background.js'); }
  if (!sw) throw new Error('the extension did not start');
  const blank = (await send('Target.getTargets')).targetInfos.filter((x) => x.type === 'page').map((x) => x.targetId);
  const ids = {};
  for (const [h] of SITES) { ids[h] = (await send('Target.createTarget', { url: `http://${h}.example/`, background: false })).targetId; await sleep(700); }
  for (const id of blank) await send('Target.closeTarget', { targetId: id });
  // The article, scrolled half way with a comment half typed. Done through the extension: a debugger on any tab
  // makes Gamblium stand down from freezing, on purpose.
  const inArticle = (fn) => on(sw.targetId, (c, ev) => ev(`(async()=>{const [t]=await chrome.tabs.query({url:'http://fieldnotes.example/*'});const [r]=await chrome.scripting.executeScript({target:{tabId:t.id},world:'MAIN',func:${fn}});return r.result})()`));
  await send('Target.activateTarget', { targetId: ids.fieldnotes }); await sleep(800);
  await inArticle(`()=>{const c=document.getElementById('c');c.focus({preventScroll:true});c.value='Thank you for this. We took the early boat last year and';scrollTo(0,c.getBoundingClientRect().top+scrollY-innerHeight*.58)}`); await sleep(500);
  const look = `()=>({y:Math.round(scrollY),text:document.getElementById('c').value,born})`;
  facts.before = await inArticle(look);
  // Two tabs kept awake (what "Keep this tab awake" stores), four put to sleep; the others freeze by themselves.
  await on(sw.targetId, (c, ev) => ev(`(async()=>{const t=await chrome.tabs.query({}),id=(h)=>t.find(x=>x.url.includes('//'+h+'.')).id;await chrome.storage.session.set({awakeTabs:[id('nightradio'),id('mail')]});for(const h of ['reference','forum','harbourprint','tidetables'])await chrome.tabs.discard(id(h));})()`));
  // The dashboard is in front; every other tab is hidden and freezes by itself.
  const dash = (await send('Target.createTarget', { url: X + 'ui/dashboard.html?raw', background: false })).targetId;
  const states = () => on(sw.targetId, (c, ev) => ev(`chrome.tabs.query({}).then(t=>t.filter(x=>/example/.test(x.url)).map(x=>({u:x.url,f:!!x.frozen,d:!!x.discarded})))`));
  let st; for (let i = 0; i < 30; i++) { await sleep(5000); st = await states(); if (st.filter((x) => x.f).length >= 6) break; }
  facts.states = st; facts.freezeLog = await on(sw.targetId, (c, ev) => ev(`chrome.storage.local.get(null).then(s=>({log:s.freezeLog,launch:s.launch||s.launchInfo,keys:Object.keys(s)}))`)); console.log(JSON.stringify(facts.freezeLog).slice(0,900)); console.log('frozen', st.filter((x) => x.f).length, 'asleep', st.filter((x) => x.d).length, 'of', st.length);
  if (st.filter((x) => x.f && !x.d).length !== 6 || st.filter((x) => x.d).length !== 4) throw new Error('the tabs are not in the states the film shows');
  // Back to the article: same place, same words, not loaded again. Then it is hidden and freezes once more.
  await send('Target.activateTarget', { targetId: ids.fieldnotes }); await sleep(1500);
  facts.after = await inArticle(look);
  facts.sameAsLeft = JSON.stringify(facts.before) === JSON.stringify(facts.after);
  await send('Target.activateTarget', { targetId: dash });
  for (let i = 0; i < 24; i++) { await sleep(5000); if ((await states()).filter((x) => x.f).length >= 6) break; }
  await on(dash, async (c, ev) => {
    for (let i = 0; i < 30 && !(await ev(`document.querySelectorAll('#states button').length`)); i++) { if (i === 8) await c('Page.reload'); await sleep(1500); }
    if (!(await ev(`document.querySelectorAll('#states button').length`))) { await size(c, 1440, 810); await sleep(500); await shot(c, 'fault'); throw new Error('Tabs and memory stayed empty: ' + (await ev('document.body.innerText')).slice(0, 300)); }
    for (const [mode, tag] of [['light', '']]) {
      await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
      for (const [w, h, k] of [[1440, 810, ''], [600, 960, '-v']]) {
        await size(c, w, h); await ev('scrollTo(0,0);0'); await sleep(18000 /* the page's own figures settle: photographing costs processor time */);
        await ev(`[...document.querySelectorAll('#states button')].find(b=>/^All/.test(b.textContent.trim())).click();0`); await sleep(500); if (k) { await ev(`scrollTo(0,document.getElementById('states').getBoundingClientRect().top+scrollY-24);0`); await sleep(500); } await shot(c, `tabs${k}${tag}`);
        facts['frozenButton' + k] = await ev(`(()=>{const b=[...document.querySelectorAll('#states button')].find(b=>/^Frozen/.test(b.textContent.trim())),r=b.getBoundingClientRect();b.click();${k ? `document.body.style.minHeight='2400px';` : ''}return {x:r.x,y:r.y,w:r.width,h:r.height,t:b.textContent.trim()}})()`); await sleep(700);
        await shot(c, `tabs-frozen${k}${tag}`);
      }
    }
    facts.dashText = (await ev(`document.body.innerText`)).slice(0, 1500);
  });
  await send('Target.activateTarget', { targetId: ids.fieldnotes }); await sleep(1500);
  await on(ids.fieldnotes, async (c, ev) => { for (const [w, h, k] of [[1440, 810, ''], [600, 960, '-v']]) { await size(c, w, h); await sleep(300); await ev(`scrollTo(0,document.getElementById('c').getBoundingClientRect().top+scrollY-innerHeight*.58);0`); await sleep(300); await shot(c, 'article' + k);
    for (const [n, s] of [' it', ' it was', ' it was worth', ' it was worth every', ' it was worth every wave.'].entries()) { await ev(`document.getElementById('c').value=${JSON.stringify('Thank you for this. We took the early boat last year and' + s)};0`); await sleep(120); await shot(c, `article-${n + 1}${k}`); }
    await ev(`document.getElementById('c').value='Thank you for this. We took the early boat last year and';0`); } });
  // The radio page's own right-click menu.
  await send('Target.activateTarget', { targetId: ids.nightradio }); await sleep(1500);
  await on(ids.nightradio, async (c) => {
    for (const [w, h, k] of [[1440, 810, ''], [600, 960, '-v']]) {
      await size(c, w, h); await sleep(500);
      const x = k ? 150 : 560, y = 300;
      const press = async (button, x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await c('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 }); await sleep(900); };
      // It is ticked already (see above): photograph that, untick it with a real click, photograph that, tick it again.
      await shot(c, 'radio' + k); await press('right', x, y); await shot(c, 'menu-on' + k); await press('left', x + 70, y + 70);
      await press('right', x, y); await shot(c, 'menu-off' + k); await press('left', x + 70, y + 70);
    }
  });
} finally {
  fs.writeFileSync(path.join(OUT, 'facts.json'), JSON.stringify(facts, null, 1));
  await send('Browser.close').catch(() => {}); try { execFileSync(exe, ['close', '--user-data-dir', prof], { env, stdio: 'ignore', timeout: 20000 }); } catch {}
  srv.closeAllConnections(); srv.close(); await sleep(2500);
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }); } catch { console.log('left behind', root); }
}
console.log('same as left:', facts.sameAsLeft, JSON.stringify(facts.after));
process.exit(facts.sameAsLeft ? 0 : 1);
