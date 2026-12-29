// The side navigation of every Gamblium page, from one list. A plain script placed where the
// navigation goes, so it is drawn with the page and nothing moves when the page's own code runs.
// Groups are shown by space (app.css): the pages you work in, your tools, then Settings.
(() => {
  const PAGES = [
    ['dashboard.html', 'Tabs and memory'],
    ['sessions.html', 'Sessions'],
    ['downloads.html', 'Downloads'],
    ['history.html', 'History'],
    ['phone.html', 'Phone'],
    ['macros.html', 'Macros'],
    ['watching.html', 'Watching'],
    ['security.html', 'Security'],
    ['settings.html', 'Settings'],
  ];
  globalThis.GAMBLIUM_PAGES = PAGES;
  const me = document.currentScript;
  if (!me) return;
  const here = location.pathname.split('/').pop();
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Gamblium pages');
  for (const [href, label] of PAGES) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    if (href === here) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  me.replaceWith(nav);
})();
