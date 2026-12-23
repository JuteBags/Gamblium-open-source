// Which video of a post was clicked. The site's own name for a video is in the player's picture or
// file address, and in the addresses the helper lists for each video, so the two are matched by
// that; its place on the page never decides (an X post quoting another gave the wrong one,
// Dec 23 2026). Null when it cannot be told: the sheet then asks.

/** The names in a media address: file names and folder ids. content/menu.js has the same rule. */
export function mediaKeys(address) {
  let path = '';
  try { path = new URL(address).pathname; } catch { return []; }
  return path.split('/').map((s) => s.replace(/\.\w{2,5}$/, '')).filter((s) => s.length >= 10 && /\d/.test(s));
}

/** Index in `items` ({ ids, thumbnail, duration }) of the clicked video ({ keys, duration }), or null. */
export function pickClicked(items, clicked) {
  const keys = new Set(clicked.keys || []);
  const only = (list) => (list.length === 1 ? list[0] : null);
  const hits = items.map((v) => new Set([...(v.ids || []), ...mediaKeys(v.thumbnail)].filter((k) => keys.has(k))).size);
  const most = Math.max(0, ...hits);
  const named = most ? only(items.flatMap((_, i) => (hits[i] === most ? [i] : []))) : null;
  if (named !== null) return named;
  // By length only when exactly one is as long.
  const d = Number(clicked.duration) || 0;
  return d ? only(items.flatMap((v, i) => (v.duration && Math.abs(v.duration - d) < 1 ? [i] : []))) : null;
}

/** True when the only video found is plainly another one: no name in common and another length. */
export function looksOther(item, clicked) {
  const d = Number(clicked.duration) || 0;
  return !!(d && item.duration && Math.abs(item.duration - d) > 2 && pickClicked([item], clicked) === null);
}
