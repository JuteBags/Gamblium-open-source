// Stream capture for the media saver (owner, Dec 19 2026): the video playlists a page itself
// played (HLS .m3u8, DASH .mpd), tried when yt-dlp finds nothing at the page's own address.
// yt-dlp refuses encrypted streams (Widevine, PlayReady, FairPlay): those stay unsaveable and the
// sheet says the video is protected. Nothing here gets round any protection.

/** Address patterns for chrome.webRequest: only playlists wake the worker, never other requests. */
export const STREAM_PATTERNS = ["*://*/*.m3u8*", "*://*/*.mpd*"];
export const STREAMS_KEPT = 8;

/** Whether an address is a stream playlist (its path, not its query, ends in .m3u8 or .mpd). */
export function isStreamUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && /\.(m3u8|mpd)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** The tab's list with this playlist added: once each, newest last, at most STREAMS_KEPT. */
export function addStream(list, url, at) {
  if (!isStreamUrl(url)) return list || [];
  const old = (list || []).filter((s) => s.url !== url);
  if (old.length === (list || []).length - 1) return list; // already known: unchanged (a live playlist is asked again every few seconds)
  return [...old, { url, at }].slice(-STREAMS_KEPT);
}

/**
 * The playlists worth trying, best first: a DASH manifest or an HLS master playlist (it lists
 * every quality) before the per-quality ones; among equals, the one the page asked for first.
 */
export function streamCandidates(list, most = 3) {
  const rank = (s) => {
    const p = new URL(s.url).pathname.toLowerCase();
    if (p.endsWith(".mpd")) return 0;
    if (/master|index|playlist|manifest/.test(p.split("/").pop())) return 1;
    return 2;
  };
  return [...(list || [])].filter((s) => isStreamUrl(s.url)).sort((a, b) => rank(a) - rank(b) || a.at - b.at).slice(0, most);
}
