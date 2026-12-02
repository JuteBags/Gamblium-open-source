// Gamblium PDF loader. tools/rebrand/extra.py writes this over the start script (main.js) of the
// browser's own PDF viewer page in the rebranded copy, so every PDF (a website's, a file on this
// computer, one inside a page) opens in Gamblium PDF while the address bar keeps the PDF's own
// address. The viewer itself lives in the Gamblium extension (pdf/viewer.html, Rust engine);
// this page only gives it the PDF.
//
// Our viewer is asked first: it answers "ready" (or "off" when the person switched Gamblium PDF
// off), then gets the PDF's address and reads it itself (a website's again, with the person's
// cookies; a file through Gamblium's helper): the browser's stream is served only to its own
// viewer. No answer after a few tries (the extension missing or disabled), "off", or a PDF
// our viewer could not read (made after a form was sent, a link that expires): the browser's own
// viewer starts with the stream it still has, as main.js did before.
const OURS = 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia';

function streamInfo() {
  return new Promise((resolve) => {
    if (document.documentElement.hasAttribute('pdfOopifEnabled')) chrome.pdfViewerPrivate.getStreamInfo(resolve);
    else chrome.mimeHandlerPrivate.getStreamInfo(resolve);
  });
}

function nameOf(url) {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return last || 'document.pdf';
  } catch {
    return 'document.pdf';
  }
}

// The browser's own viewer: what main.js did, with its imports loaded only now.
async function browserViewer() {
  document.getElementById('gamblium-pdf')?.remove();
  const pending = [];
  const keep = (m) => pending.push(m);
  window.addEventListener('message', keep, false);
  const [{ createBrowserApi }] = await Promise.all([import('./browser_api.js'), import('./pdf_viewer_wrapper.js')]);
  let api = await createBrowserApi();
  if (chrome.contentSettings) {
    api = await new Promise((resolve) => chrome.contentSettings.javascript.get({ primaryUrl: api.getStreamInfo().originalUrl, secondaryUrl: window.location.origin }, (r) => {
      api.getStreamInfo().javascript = r.setting;
      resolve(api);
    }));
  }
  window.removeEventListener('message', keep, false);
  const viewer = document.querySelector('pdf-viewer');
  viewer.init(api);
  while (pending.length) viewer.handleScriptingMessage(pending.shift());
  Object.assign(window, { viewer });
}

// Our frame is mounted hidden behind a quiet cover and shown only once it answers (owner's QA,
// Dec 1 2026: a local PDF first showed "This page has been blocked by Gamblium" with a broken-page
// picture, then Brave's own viewer). That page is our frame while the extension is not running:
// on a browser's first start with new extension code, the extension reloads itself once, and a
// frame of it mounted meanwhile is blocked, or blocked again if it was already up. So a frame that
// does not answer, or loads a second time (navigated to the blocked page), is mounted again;
// only after a few tries does the browser's own viewer take over.
const TRY_MS = 2500;
const TRIES = 4;
// Our viewer could not read the PDF for a lasting reason (a site that will not send it again, a
// file that is not a PDF): straight to the browser's own viewer. Anything else is tried again.
const LASTING = /the site answered|did not open|no PDF|not a PDF/i;

function cover(name) {
  const c = document.createElement('div');
  c.id = 'gamblium-pdf-cover';
  Object.assign(c.style, { position: 'fixed', inset: '0', display: 'grid', placeItems: 'center', background: '#1A1B1F', color: '#8A909C', font: '13px system-ui, sans-serif', zIndex: '2' });
  c.textContent = `Opening ${name}\u2026`;
  document.body.append(c);
  return c;
}

async function main() {
  const info = await streamInfo();
  const name = nameOf(info.originalUrl);
  if (!info.embedded) document.title = name;
  const veil = cover(name);
  let frame = null, tries = 0, timer = 0, done = false;

  const giveUp = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    veil.remove();
    browserViewer();
  };
  const mount = () => {
    if (done) return;
    if (tries++ >= TRIES) return giveUp();
    frame?.remove();
    const f = document.createElement('iframe');
    f.id = 'gamblium-pdf';
    f.src = `${OURS}/pdf/viewer.html?embed=1&name=${encodeURIComponent(name)}&url=${encodeURIComponent(info.originalUrl)}`;
    f.allow = 'clipboard-read; clipboard-write';
    Object.assign(f.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', background: '#1A1B1F', visibility: 'hidden' });
    let loads = 0;
    // The first load is the viewer (or the blocked page, then no answer comes); a second one means
    // the frame was navigated away under us, i.e. the extension went away: mount again.
    f.addEventListener('load', () => { if (++loads > 1 && f === frame) { veil.style.display = 'grid'; f.style.visibility = 'hidden'; mount(); } });
    frame = f;
    document.body.append(f);
    clearTimeout(timer);
    timer = setTimeout(mount, TRY_MS);
  };

  window.addEventListener('message', (e) => {
    if (done || e.origin !== OURS || !frame || e.source !== frame.contentWindow) return;
    const type = e.data?.type;
    if (type === 'gamblium-pdf-ready') {
      clearTimeout(timer);
      if (e.data.off) return giveUp();
      frame.style.visibility = 'visible';
      veil.style.display = 'none'; // not .hidden: the inline display would win over it
      frame.contentWindow.postMessage({ type: 'gamblium-pdf-url', url: info.originalUrl, name }, OURS);
      frame.focus();
    } else if (type === 'gamblium-pdf-fallback') {
      if (LASTING.test(String(e.data.error || ''))) giveUp();
      else mount();
    }
  });
  mount();
}

main();
