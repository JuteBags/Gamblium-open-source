// Runs while the page is still being parsed, so the first frame already has
// the chosen background and only the parts the user switched on. A classic
// script on purpose. newtab.js keeps "gamblium.newtab" up to date.
(() => {
  const root = document.documentElement;
  // "#/<route>": this document is only the frame around one of our pages (boot.js).
  if (location.hash.startsWith('#/')) root.dataset.route = '';
  let prefs = null;
  try {
    prefs = JSON.parse(localStorage.getItem('gamblium.newtab') || 'null');
  } catch {}
  const widgets = prefs?.widgets;
  // Off unless switched on; a part this copy has never heard of stays off too.
  const quiet = ['browsers', 'sessions', 'downloads', 'notes', 'todo', 'playing', 'heavy', 'recent', 'marks', 'calendar', 'zones'];
  const hide = quiet.filter((id) => widgets?.[id] !== true);
  for (const id of Object.keys(widgets || {})) if (widgets[id] === false && !hide.includes(id)) hide.push(id);
  root.dataset.hide = hide.join(' ');
  // Lists that had nothing to show last time are not drawn, so none appears and vanishes again (newtab.js keeps this).
  let empty = null;
  try {
    empty = JSON.parse(localStorage.getItem('gamblium.newtab.empty') || 'null');
  } catch {}
  root.dataset.empty = (Array.isArray(empty) ? empty : ['closed', 'top', 'sessions', 'downloads', 'playing', 'recent', 'marks']).join(' ');
  // The line of Right now has its place from the first frame when the page before had one, so nothing moves down.
  try {
    root.dataset.now = localStorage.getItem('gamblium.newtab.now') === 'on' ? 'on' : 'off';
  } catch {}
  const backdrop = prefs?.backdrop || 'moon';
  root.dataset.backdrop = backdrop;
  if (backdrop === 'picture') {
    try {
      const picture = localStorage.getItem('gamblium.newtab.picture');
      if (picture) root.style.setProperty('--picture', `url("${picture}")`);
      else root.dataset.backdrop = 'moon';
    } catch {}
  }
})();
