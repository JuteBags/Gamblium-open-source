// Applies the chosen colour scheme and the user's own colours before first
// paint. A classic script on purpose: it must run while the page is still being
// parsed. The choices live in localStorage: "gamblium.scheme" (no value means
// the default scheme) and "gamblium.colours" ({accent, bg} as #rrggbb, either
// may be missing). ui/page.js keeps both up to date from extension storage.
(() => {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
  };
  const ok = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  // A picked background decides the ink: light ink on a dark ground, dark on a light one.
  window.gambliumColours = (c) => {
    const s = document.documentElement.style;
    s.removeProperty('color-scheme');
    for (const p of ['--accent', '--accent-strong', '--on-accent', '--bg', '--text', '--text-muted', '--surface', '--surface-raised', '--border']) s.removeProperty(p);
    if (!c) return;
    if (ok(c.accent)) {
      s.setProperty('--accent', c.accent);
      s.setProperty('--accent-strong', c.accent);
      s.setProperty('--on-accent', lum(c.accent) > 0.4 ? '#0b0b0c' : '#ffffff');
    }
    if (ok(c.bg)) {
      const dark = lum(c.bg) < 0.3;
      s.setProperty('--bg', c.bg);
      s.setProperty('--text', dark ? '#e6e8ec' : '#121316');
      s.setProperty('--text-muted', dark ? '#a3a7b0' : '#50555f');
      // The surfaces are steps up from that ground, so cards never keep the scheme's own hue.
      const step = (n) => `color-mix(in oklab, #fff ${n}%, ${c.bg})`;
      s.setProperty('--surface', step(dark ? 6 : 60));
      s.setProperty('--surface-raised', step(dark ? 11 : 30));
      s.setProperty('--border', `color-mix(in oklab, ${dark ? '#fff' : '#000'} ${dark ? 18 : 14}%, ${c.bg})`);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    }
  };
  try {
    const scheme = localStorage.getItem('gamblium.scheme');
    if (scheme) document.documentElement.dataset.scheme = scheme;
    const colours = JSON.parse(localStorage.getItem('gamblium.colours') || 'null');
    if (colours) window.gambliumColours(colours);
  } catch {}
})();
// The fade from page to page (app.css, "Motion"), in the new tab's frame only: a page opened by its
// plain address moves on to its clean one at once, and the browser reports a fade cut short there.
if (window !== window.top) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }');
  document.adoptedStyleSheets.push(sheet);
}
