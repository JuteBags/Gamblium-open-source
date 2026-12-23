// The macro recorder (macro.js), put into a tab only while it records and again after each page
// load in that tab. It notes what the person does as steps of the agent command language and
// sends each to the worker ('macro-step'); the worker keeps them only for the tab it records.
// Password fields are noted as "sign in here", never with their value.
(() => {
  if (window.__gambliumRecorder) return;
  window.__gambliumRecorder = true;
  const page = `${location.href}#${Date.now()}`;

  const esc = (s) => (globalThis.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, (c) => `\\${c}`));
  const unique = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  const visibleText = (el) => (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();

  // The most lasting way to find this element again: an id, a test id, a name, an aria-label, a
  // short path of tags and classes that is unique on the page.
  function selectorOf(el) {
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
    const id = el.id && document.querySelector(`label[for="${esc(el.id)}"]`);
    return (el.getAttribute('aria-label') || (id && visibleText(id)) || el.getAttribute('placeholder') || el.getAttribute('name') || '').slice(0, 60);
  };
  const send = (step) => { try { chrome.runtime.sendMessage({ type: 'macro-step', step: { ...step, at: Date.now(), page } }); } catch {} };

  // A click: on the button or link the person meant (not the icon inside it). Buttons and links
  // with a short, unique text are found again by that text, which survives restyling.
  const CLICKABLE = 'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [onclick]';
  let enterAt = -1000;
  addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    // Enter in a field makes the browser click the form's button itself: the Enter is the step.
    if (e.detail === 0 && performance.now() - enterAt < 150) return;
    // The page itself as the target (seen on a link's edge, design session Dec 18 2026): the
    // element under the pointer instead; a click on nothing in particular is not a step.
    const at = /^(html|body)$/i.test(e.target?.tagName || '') && e.clientX >= 0 ? document.elementFromPoint(e.clientX, e.clientY) : e.target;
    const el = at?.closest?.(CLICKABLE) || at;
    if (!(el instanceof Element) || /^(html|body)$/i.test(el.tagName) || el.closest('gamblium-menu, gamblium-macro-bar')) return;
    if (/^(input|textarea|select)$/i.test(el.tagName) && !/^(button|submit|checkbox|radio|reset)$/i.test(el.type || '')) return; // fields: their value is the step
    const text = visibleText(el);
    const byText = /^(a|button|summary)$/i.test(el.tagName) || /button|link|tab|menuitem|option/.test(el.getAttribute('role') || '');
    const sameText = byText && text && text.length <= 40 && [...document.querySelectorAll('a, button, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"]')].filter((x) => visibleText(x) === text).length === 1;
    send(sameText ? { op: 'click', text } : { op: 'click', selector: selectorOf(el), label: text.slice(0, 40) || labelOf(el) });
  }, true);

  // A field's value, once it is changed (typing comes as many; macro.js keeps the last).
  const onField = (e) => {
    const el = e.target;
    if (!e.isTrusted || !(el instanceof Element) || !/^(input|textarea|select)$/i.test(el.tagName)) return;
    if (el.type === 'password') { send({ op: 'login' }); return; }
    if (/^(button|submit|reset|file|hidden)$/i.test(el.type || '')) return;
    const value = /^(checkbox|radio)$/i.test(el.type || '') ? el.checked : el.value;
    send({ op: 'fill', selector: selectorOf(el), label: labelOf(el), value });
  };
  addEventListener('input', onField, true);
  addEventListener('change', onField, true);

  // Enter, Escape and Tab in a field (Enter often sends a search).
  addEventListener('keydown', (e) => {
    if (!e.isTrusted || !['Enter', 'Escape'].includes(e.key)) return;
    const el = e.target;
    if (el instanceof Element && /^(input|textarea)$/i.test(el.tagName) && el.type !== 'password') { if (e.key === 'Enter') enterAt = performance.now(); send({ op: 'press', key: e.key, selector: selectorOf(el) }); }
  }, true);
})();
