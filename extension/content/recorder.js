// The macro recorder (macro.js), put into a tab only while it records (its frames too, and tabs
// opened from it) and into each new page as it starts. It notes what the person does as steps of the agent command language and
// sends each to the worker ('macro-step'); the worker keeps them only for the tab it records.
// Password fields are noted as "sign in here", never with their value.
(() => {
  if (window.__gambliumRecorder) return void window.__gambliumRecorder();

  // The bar on the page being recorded: that it is, how many steps, and Stop. In its own closed
  // component, so the page's styles do not reach it and what is done in it is no step.
  let bar = null;
  let count = null;
  const steps = (n) => { if (count && Number.isFinite(n)) count.textContent = `${n} step${n === 1 ? '' : 's'}`; };
  function showBar() {
    if (window !== window.top || bar) return;
    bar = document.createElement('gamblium-macro-bar');
    const root = bar.attachShadow({ mode: 'closed' });
    const css = new CSSStyleSheet();
    css.replaceSync(`:host { all: initial; position: fixed; z-index: 2147483647; left: 50%; bottom: 20px; transform: translateX(-50%); }
      div { display: flex; align-items: center; gap: 10px; padding: 7px 7px 7px 16px; border-radius: 999px; background: #17181b; color: #e6e8ec; font: 500 13px/1 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; white-space: nowrap; box-shadow: 0 0 0 1px rgb(255 255 255 / 0.14), 0 8px 28px rgb(0 0 0 / 0.35); }
      i { width: 9px; height: 9px; border-radius: 50%; background: #e5484d; }
      span { color: #a3a7b0; font-variant-numeric: tabular-nums; }
      button { height: 30px; padding: 0 16px; border: 0; border-radius: 999px; background: #e6e8ec; color: #121316; font: inherit; font-weight: 600; cursor: pointer; }
      button:hover { background: #fff; } button:focus-visible { outline: 2px solid #8fb4ff; outline-offset: 2px; }`);
    root.adoptedStyleSheets = [css];
    const box = document.createElement('div');
    box.setAttribute('role', 'status');
    count = document.createElement('span');
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = 'Stop';
    stop.addEventListener('click', (e) => { if (e.isTrusted) { stop.disabled = true; chrome.runtime.sendMessage({ type: 'macro-record-finish' }).catch(() => {}); } });
    box.append(document.createElement('i'), 'Recording', count, stop);
    root.append(box);
    const put = () => { if (bar && !bar.isConnected) document.documentElement?.append(bar); };
    if (document.body) put(); else addEventListener('DOMContentLoaded', put, { once: true });
    chrome.runtime.sendMessage({ type: 'macro-step', step: { op: 'count' } }).then((r) => steps(r?.count), () => {});
  }
  window.__gambliumRecorder = showBar;
  chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'macro-bar-off') { bar?.remove(); bar = null; } });
  showBar();
  const page = `${location.href}#${Date.now()}`;

  const esc = (s) => (globalThis.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, (c) => `\\${c}`));
  const visibleText = (el) => (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();

  // The most lasting way to find this element again: an id, a test id, a name, an aria-label, a
  // short path of tags and classes that is unique on the page.
  // Inside a web component the path goes through it: "my-card >>> button" (agent.js reads that).
  function selectorOf(el) {
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? `${selectorOf(root.host)} >>> ${selectorIn(el, root)}` : selectorIn(el, document);
  }
  function selectorIn(el, root) {
    const unique = (sel) => { try { return root.querySelectorAll(sel).length === 1; } catch { return false; } };
    if (el.id && !/\d{4,}|[:]/.test(el.id) && unique(`#${esc(el.id)}`)) return `#${esc(el.id)}`;
    for (const a of ['data-testid', 'data-test', 'data-qa', 'name', 'aria-label', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v && v.length < 80) {
        const s = `${el.tagName.toLowerCase()}[${a}="${v.replace(/"/g, '\\"')}"]`;
        if (unique(s)) return s;
      }
    }
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.body && parts.length < 6; n = n.parentElement) {
      let p = n.tagName.toLowerCase();
      const cls = [...n.classList].filter((c) => /^[a-z][\w-]{1,30}$/i.test(c) && !/\d{3,}/.test(c)).slice(0, 2);
      if (cls.length) p += cls.map((c) => `.${esc(c)}`).join('');
      const sib = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
      if (sib.length > 1) p += `:nth-of-type(${sib.indexOf(n) + 1})`;
      parts.unshift(p);
      const s = parts.join(' > ');
      if (unique(s)) return s;
    }
    return parts.join(' > ');
  }

  const labelOf = (el) => {
    const id = el.id && el.getRootNode().querySelector(`label[for="${esc(el.id)}"]`);
    return (el.getAttribute('aria-label') || (id && visibleText(id)) || el.getAttribute('placeholder') || el.getAttribute('name') || '').slice(0, 60);
  };
  const send = (step) => { try { chrome.runtime.sendMessage({ type: 'macro-step', step: { ...step, ...(window === window.top ? {} : { frame: location.href }), at: Date.now(), page } }).then((r) => steps(r?.count), () => {}); } catch {} };
  // What the person really used: `target` stops at a web component's outer element.
  const usedBy = (e) => e.composedPath().find((n) => n instanceof Element) || e.target;
  const ours = (e) => !!bar && e.composedPath().includes(bar);
  // A rich-text box (chat, mail, comments): its outermost editable element.
  const richBox = (el) => { let box = null; for (let n = el; n instanceof Element; n = n.parentElement) if (n.isContentEditable) box = n; return box; };
  const missed = (why) => send({ op: 'missed', why });

  // A click: on the button or link the person meant (not the icon inside it). Buttons and links
  // with a short, unique text are found again by that text, which survives restyling.
  const CLICKABLE = 'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [onclick]';
  let enterAt = -1000;
  addEventListener('click', (e) => {
    if (!e.isTrusted || ours(e)) return;
    // Enter in a field makes the browser click the form's button itself: the Enter is the step.
    if (e.detail === 0 && performance.now() - enterAt < 150) return;
    // The page itself as the target (seen on a link's edge, design session Dec 18 2026): the
    // element under the pointer instead; a click on nothing in particular is not a step.
    const used = usedBy(e);
    const at = /^(html|body)$/i.test(used?.tagName || '') && e.clientX >= 0 ? document.elementFromPoint(e.clientX, e.clientY) : used;
    // The nearest thing meant to be clicked, looking out through components as well.
    const el = e.composedPath().find((n) => n instanceof Element && n.matches(CLICKABLE)) || at?.closest?.(CLICKABLE) || at;
    if (el instanceof Element && !el.shadowRoot && el.tagName.includes('-') && globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el)) return missed('closed');
    if (!(el instanceof Element) || /^(html|body)$/i.test(el.tagName) || el.closest('gamblium-menu, gamblium-macro-bar')) return;
    if (/^(input|textarea|select)$/i.test(el.tagName) && !/^(button|submit|checkbox|radio|reset)$/i.test(el.type || '')) return; // fields: their value is the step
    if (el === richBox(el)) return; // a rich-text box: what is typed there is the step
    const text = visibleText(el);
    const byText = el.getRootNode() === document && /^(a|button|summary)$/i.test(el.tagName) || /button|link|tab|menuitem|option/.test(el.getAttribute('role') || '');
    const sameText = byText && text && text.length <= 40 && [...document.querySelectorAll('a, button, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"]')].filter((x) => visibleText(x) === text).length === 1;
    send(sameText ? { op: 'click', text } : { op: 'click', selector: selectorOf(el), label: text.slice(0, 40) || labelOf(el) });
  }, true);

  // A field's value, once it is changed (typing comes as many; macro.js keeps the last).
  const onField = (e) => {
    const el = usedBy(e);
    if (!e.isTrusted || !(el instanceof Element)) return;
    const box = richBox(el);
    if (box) return void send({ op: 'fill', selector: selectorOf(box), label: labelOf(box), value: box.innerText.replace(/\u00a0/g, ' ').replace(/\n$/, '') });
    if (!/^(input|textarea|select)$/i.test(el.tagName)) return;
    // A saved login fills the page's own form; one in a frame is out of its reach.
    if (el.type === 'password') { if (window === window.top) send({ op: 'login' }); else missed('frame-password'); return; }
    if (el.type === 'file') return missed('file');
    if (/^(button|submit|reset|hidden)$/i.test(el.type || '')) return;
    const value = /^(checkbox|radio)$/i.test(el.type || '') ? el.checked : el.value;
    send({ op: 'fill', selector: selectorOf(el), label: labelOf(el), value });
  };
  addEventListener('input', onField, true);
  addEventListener('change', onField, true);

  // Enter, Escape and Tab in a field (Enter often sends a search).
  addEventListener('keydown', (e) => {
    if (!e.isTrusted || !['Enter', 'Escape'].includes(e.key)) return;
    const used = usedBy(e);
    const box = used instanceof Element ? richBox(used) : null;
    if (box && e.shiftKey) return; // a new line, not a sent message
    const el = box || used;
    if (el instanceof Element && (box || /^(input|textarea)$/i.test(el.tagName)) && el.type !== 'password') { if (e.key === 'Enter') enterAt = performance.now(); send({ op: 'press', key: e.key, selector: selectorOf(el) }); }
  }, true);
})();
