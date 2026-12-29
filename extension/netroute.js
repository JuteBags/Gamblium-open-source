// Which way the helper's own connections go out. Downloads, saved videos, lyrics and the security
// tools are fetched by programs beside the browser, which know nothing of its proxy: with the VPN
// (Tor) or a proxy switched on they went out directly, showing the real address (Dec 23 2026).
// So every helper request that goes to the internet carries the browser's own route, worked out
// here, and what cannot follow that route is not started.

/** Whether the browser itself would skip its proxy for this address (chrome.proxy bypass rules). */
export function bypasses(url, list = []) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  const rules = list.map((r) => String(r).trim().toLowerCase()).filter(Boolean);
  // Chromium never sends this computer's own addresses to a proxy, unless told to.
  if (!rules.includes('<-loopback>') && (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '::1')) return true;
  return rules.some((r) => {
    if (r === '<local>') return !host.includes('.') && !host.includes(':');
    const p = r.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^\[|\]$/g, '');
    if (p.startsWith('.')) return host.endsWith(p);
    if (!p.includes('*')) return host === p;
    return new RegExp(`^${p.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(host);
  });
}

/**
 * The proxy for `url` under a chrome.proxy setting's value:
 *   { proxy: null }                     straight out, as the browser does
 *   { proxy: "socks5://127.0.0.1:9" }   through this one
 *   { unknown: true }                   a route our programs cannot follow (a PAC script, an HTTPS proxy)
 */
export function routeFor(value, url) {
  const mode = value?.mode || 'system';
  if (mode === 'direct' || mode === 'system' || mode === 'auto_detect') return { proxy: null };
  if (mode !== 'fixed_servers') return { unknown: true };
  const rules = value.rules || {};
  if (bypasses(url, rules.bypassList)) return { proxy: null };
  const secure = /^https:/i.test(url);
  const p = rules.singleProxy || (secure ? rules.proxyForHttps : rules.proxyForHttp) || rules.fallbackProxy;
  if (!p?.host) return { proxy: null };
  const scheme = String(p.scheme || 'http').toLowerCase();
  if (!['http', 'socks4', 'socks5'].includes(scheme)) return { unknown: true };
  return { proxy: `${scheme}://${p.host}:${p.port || (scheme === 'http' ? 80 : 1080)}` };
}

export const isTorrentAddress = (u) => /^magnet:/i.test(String(u || '')) || /\.torrent$/i.test(String(u || '').split(/[?#]/)[0]);

const DOWNLOADS = new Set(['dl-start', 'dl-resume', 'dl-action', 'media-info', 'media-get']);
const TOOLS = new Set(['pentest-send', 'audit', 'cve']);
const DIRECT_ONLY = new Set(['scan', 'trace', 'pentest-burst']);
/** Whether this helper request goes to the internet and so needs a route. */
export function needsRoute(request) {
  const t = request?.type;
  if (t === 'dl-action') return request.action === 'resume' || request.action === 'retry';
  return DOWNLOADS.has(t) || TOOLS.has(t) || DIRECT_ONLY.has(t);
}

/** The request with its route: { request } to send, or { error, route: true } when a proxy or Tor
 *  means it must not be started. `route` marks a routing refusal (the caller shows the reason)
 *  so callers never have to match the message text. */
export function withRoute(request, value, vpn = false) {
  const url = request.type === 'cve' ? 'https://services.nvd.nist.gov/' : request.url || (request.host || request.target ? `http://${request.host || request.target}/` : 'https://any.example/');
  // A torrent's peers are reached directly whatever its own address: judged as if on the web.
  const torrent = isTorrentAddress(url);
  const r = routeFor(value, torrent ? 'https://any.example/' : url);
  const name = vpn ? 'Tor' : 'your proxy';
  if (r.unknown) return { error: `This can't follow the proxy this browser uses, so it was not started: it would show your real address.`, route: true };
  if (!r.proxy) return { request: { ...request, proxy: null } };
  if (torrent) return { error: `Torrents can't go through ${name}: the other computers would see your real address. Switch ${name} off to start it.`, route: true };
  // A web proxy on this computer (Burp and the like) inspects, it hides nobody: the security tools
  // go on straight to the target there, as before. A SOCKS proxy (Tor) hides the address.
  const inspects = /^http:\/\/(127\.|localhost:|\[::1\])/.test(r.proxy);
  if (inspects && (DIRECT_ONLY.has(request.type) || TOOLS.has(request.type))) return { request: { ...request, proxy: null } };
  if (DIRECT_ONLY.has(request.type)) return { error: `This check can't go through ${name}: the target would see your real address. Switch ${name} off to run it.`, route: true };
  return { request: { ...request, proxy: r.proxy } };
}
