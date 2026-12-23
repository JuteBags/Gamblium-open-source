// The page watcher's reader (offscreen document; ../watch.js): a fetched page's HTML is parsed here,
// never run (no scripts, no images, no network), and the text of the part watched is handed back.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'watch-read' || sender.id !== chrome.runtime.id) return;
  try {
    const doc = new DOMParser().parseFromString(String(msg.html || ''), 'text/html');
    for (const n of doc.querySelectorAll('script, style, noscript, template, svg')) n.remove();
    const part = msg.selector ? doc.querySelector(msg.selector) : doc.body;
    if (!part) {
      reply({ error: msg.selector ? 'The part watched is not in the page as the site sends it (the site may build it with scripts).' : 'The page is empty.' });
      return;
    }
    // Block elements end a line, so words of two paragraphs do not run together.
    for (const b of part.querySelectorAll('p, div, li, tr, br, h1, h2, h3, h4, h5, h6, section, article')) b.append(' ');
    // As read up to 1.4.1: a watch from then is compared by this once (afterCheck), so it does not
    // report a change that is only ours.
    const old = part.textContent || '';
    for (const b of part.querySelectorAll('p, div, li, br, h1, h2, h3, h4, h5, h6, section, article, header, footer, main, nav, aside, ul, ol, dl, dt, dd, table, tr, td, th, form, label, button, option, pre, blockquote, figure, figcaption')) { b.before(' '); b.after(' '); }
    reply({ text: part.textContent || '', old, title: doc.title || '' });
  } catch (e) {
    reply({ error: String(e?.message || e) });
  }
});
