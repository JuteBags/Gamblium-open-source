// Which site a sign-in belongs to, and whether the browser really holds one (media saver).
// Sites set cookies for every visitor (YouTube: YSC, VISITOR_INFO1_LIVE), so "has cookies" is not
// "signed in": a fresh profile was asked "Use your youtube.com sign-in?" on every save (design
// session, Dec 18 2026). Known sites are judged by their own sign-in cookie; others by a cookie
// whose name says session, auth or token, never by visitor or analytics cookies.

/** The site a sign-in belongs to, as the helper names it (crates/gamblium/src/media.rs site_of). */
export function mediaSite(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return ''; }
  if (/^[\d.]+$/.test(host) || host.includes(':')) return host;
  const p = host.split('.');
  if (p.length >= 3 && ['co', 'com', 'org', 'net', 'ac', 'gov'].includes(p[p.length - 2])) return p.slice(-3).join('.');
  return p.slice(-2).join('.');
}

const SIGN_IN = {
  'youtube.com': ['SID', '__Secure-1PSID', '__Secure-3PSID', 'LOGIN_INFO'],
  'google.com': ['SID', '__Secure-1PSID', '__Secure-3PSID'],
  'instagram.com': ['sessionid'],
  'facebook.com': ['c_user'],
  'x.com': ['auth_token'],
  'twitter.com': ['auth_token'],
  'tiktok.com': ['sessionid', 'sid_tt'],
  'reddit.com': ['reddit_session', 'token_v2'],
  'twitch.tv': ['auth-token'],
  'vimeo.com': ['vimeo'],
  'bilibili.com': ['SESSDATA'],
  'dailymotion.com': ['access_token', 'dmaid', 'sdx'],
};
const VISITOR = /^(_ga|_gid|_gcl|_fbp|_ttp|YSC|VISITOR_|PREF|CONSENT|SOCS|NID|AEC|__cf|cf_|_cf|csrftoken|ig_did|datr|mid|ig_nrcb|ttwid|lang|locale|tz)/i;
const LOOKS_SIGNED_IN = /(^|[_-])(sess(ion)?(id)?|sid|auth|token|jwt|login|logged|remember|user_?id)([_-]|$)/i;

/** True when `cookies` (chrome.cookies objects for `site`) include a sign-in. */
export function hasSignIn(site, cookies) {
  const names = (cookies || []).filter((c) => c && c.value).map((c) => c.name);
  const known = SIGN_IN[site];
  if (known) return names.some((n) => known.includes(n));
  return names.some((n) => !VISITOR.test(n) && LOOKS_SIGNED_IN.test(n));
}
