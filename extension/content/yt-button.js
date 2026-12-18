// Two small buttons in YouTube's own player controls: floating lyrics and Gamblium's pop-out (Fable's
// review, Dec 18 2026: right-click on the player shows YouTube's menu, so neither was reachable
// there; the lyrics had no direct way in at all). They look like YouTube's own buttons and do what
// Alt+L and Alt+P do. Only on youtube.com; nothing runs until the player's controls are there, and
// the watcher stops once they are.
(() => {
  if (window !== window.top) return;
  const MARK = 'gamblium-yt';
  const LYRICS = 'M6 12.5V3.8l7-1.3v8.7M6 12.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM13 11.2a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM6 6.2l7-1.3';
  const POP = 'M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM8.5 8h3.5v3H8.5z';
  const NS = 'http://www.w3.org/2000/svg';

  function button(title, d, what) {
    const b = document.createElement('button');
    b.className = 'ytp-button ' + MARK;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:top;';
    const s = document.createElementNS(NS, 'svg');
    for (const [k, v] of [['viewBox', '0 0 16 16'], ['width', '22'], ['height', '22'], ['fill', 'none'], ['stroke', '#fff'], ['stroke-width', '1.4'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) s.setAttribute(k, v);
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    s.append(p);
    b.append(s);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      chrome.runtime.sendMessage({ type: 'menu-do', what }).catch(() => {});
    });
    return b;
  }

  /** Puts the buttons in; true once the controls are there (with or without our buttons already). */
  function place() {
    const right = document.querySelector('#movie_player .ytp-right-controls');
    if (!right) return false;
    if (!right.querySelector('.' + MARK)) right.prepend(button('Floating lyrics (Alt+L)', LYRICS, 'lyrics'), button('Pop out with Gamblium (Alt+P)', POP, 'pip'));
    return true;
  }

  function watch() {
    if (place()) return;
    const seen = new MutationObserver(() => { if (place()) seen.disconnect(); });
    seen.observe(document.documentElement, { childList: true, subtree: true });
    // A page with no player at all (search, the home page): stop looking after a while.
    setTimeout(() => seen.disconnect(), 30000);
  }

  watch();
  // YouTube changes page without loading one; the player may be drawn again.
  document.addEventListener('yt-navigate-finish', watch);
})();
