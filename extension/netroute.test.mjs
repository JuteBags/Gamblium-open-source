import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bypasses, routeFor, needsRoute, withRoute } from './netroute.js';

const VPN = { mode: 'fixed_servers', rules: { singleProxy: { scheme: 'socks5', host: '127.0.0.1', port: 9150 }, bypassList: ['<local>'] } };

test('the VPN carries downloads, saved videos and the security tools', () => {
  for (const r of [{ type: 'dl-start', url: 'https://x.org/a.iso' }, { type: 'media-info', url: 'https://youtube.com/watch?v=1' }, { type: 'media-get', url: 'https://youtube.com/watch?v=1' }, { type: 'dl-resume', id: 'a' }, { type: 'audit', url: 'https://x.org/' }, { type: 'cve', product: 'nginx' }]) {
    assert.ok(needsRoute(r), r.type);
    assert.equal(withRoute(r, VPN, true).request.proxy, 'socks5://127.0.0.1:9150', r.type);
  }
});
test('what cannot follow the VPN is not started, and says why', () => {
  for (const r of [{ type: 'dl-start', url: 'magnet:?xt=urn:btih:a' }, { type: 'dl-start', url: 'https://x.org/a.torrent?x=1' }, { type: 'dl-start', url: 'C:\\Users\\me\\a.torrent' }, { type: 'scan', target: 'x.org' }, { type: 'trace', host: 'x.org' }]) {
    const w = withRoute(r, VPN, true);
    assert.equal(w.request, undefined, r.url || r.type);
    assert.match(w.error, /Tor/);
  }
  assert.match(withRoute({ type: 'dl-start', url: 'magnet:?x' }, VPN).error, /your proxy/);
});
test('a routing refusal is marked route:true, so callers never match the message text', () => {
  // The torrent-refusal path in background.js keys off this flag, not the wording (which is now "Tor").
  for (const r of [{ type: 'dl-start', url: 'magnet:?xt=urn:btih:a' }, { type: 'scan', target: 'x.org' }, { type: 'trace', host: 'x.org' }]) {
    const w = withRoute(r, VPN, true);
    assert.equal(w.route, true, r.type);
  }
  // A request that IS routed carries no refusal flag.
  assert.equal(withRoute({ type: 'dl-start', url: 'https://x.org/a.iso' }, VPN, true).route, undefined);
});
test('with no proxy nothing changes', () => {
  for (const v of [{ mode: 'system' }, { mode: 'direct' }, undefined]) {
    assert.deepEqual(withRoute({ type: 'dl-start', url: 'magnet:?x' }, v), { request: { type: 'dl-start', url: 'magnet:?x', proxy: null } });
  }
});
test('a PAC script or an HTTPS proxy is refused, never skipped', () => {
  assert.ok(routeFor({ mode: 'pac_script' }, 'https://x.org/').unknown);
  assert.ok(routeFor({ mode: 'fixed_servers', rules: { singleProxy: { scheme: 'https', host: 'p', port: 1 } } }, 'https://x.org/').unknown);
  assert.ok(withRoute({ type: 'dl-start', url: 'https://x.org/a' }, { mode: 'pac_script' }).error);
});
test('a local inspecting proxy (Burp) leaves the security tools as they were', () => {
  const burp = { mode: 'fixed_servers', rules: { singleProxy: { scheme: 'http', host: '127.0.0.1', port: 8080 } } };
  assert.equal(withRoute({ type: 'scan', target: 'x.org' }, burp).request.proxy, null);
  assert.equal(withRoute({ type: 'audit', url: 'https://x.org/' }, burp).request.proxy, null);
  assert.equal(withRoute({ type: 'dl-start', url: 'https://x.org/a' }, burp).request.proxy, 'http://127.0.0.1:8080');
});
test('each scheme its own proxy, as the browser chooses', () => {
  const v = { mode: 'fixed_servers', rules: { proxyForHttp: { host: 'a', port: 1 }, proxyForHttps: { host: 'b', port: 2 } } };
  assert.equal(routeFor(v, 'http://x.org/').proxy, 'http://a:1');
  assert.equal(routeFor(v, 'https://x.org/').proxy, 'http://b:2');
});
test('the bypass list is the browser\'s', () => {
  assert.ok(bypasses('http://localhost:8080/'));
  assert.ok(bypasses('http://127.0.0.1/'));
  assert.ok(!bypasses('http://127.0.0.1/', ['<-loopback>']));
  assert.ok(bypasses('http://printer/', ['<local>']));
  assert.ok(!bypasses('http://x.org/', ['<local>']));
  assert.ok(bypasses('https://a.corp.com/', ['*.corp.com']));
  assert.ok(bypasses('https://a.corp.com/', ['.corp.com']));
  assert.ok(!bypasses('https://acorp.com/', ['*.corp.com']));
  assert.ok(bypasses('https://x.org/', ['https://x.org']));
});
test('a race burst uses raw sockets, so a proxy or VPN it cannot follow refuses it off-machine but lets localhost through', () => {
  // A scoped internet target with the VPN on: raw-socket burst would show the real address, so refused.
  const off = withRoute({ type: 'pentest-burst', url: 'https://target.example/redeem' }, VPN, true);
  assert.equal(off.request, undefined);
  assert.match(off.error, /Tor/);
  // The person's own machine is bypassed by the browser anyway, so the burst is allowed direct.
  assert.equal(withRoute({ type: 'pentest-burst', url: 'http://127.0.0.1:8098/redeem' }, VPN, true).request.proxy, null);
  // Even a local inspecting proxy: the burst goes straight to the target, past it.
  const burp = { mode: 'fixed_servers', rules: { singleProxy: { scheme: 'http', host: '127.0.0.1', port: 8080 } } };
  assert.equal(withRoute({ type: 'pentest-burst', url: 'https://target.example/redeem' }, burp).request.proxy, null);
  assert.ok(needsRoute({ type: 'pentest-burst', url: 'http://x/y' }));
});
test('pausing, removing and listing need no route', () => {
  for (const r of [{ type: 'dl-action', action: 'pause' }, { type: 'dl-list' }, { type: 'ping' }]) assert.ok(!needsRoute(r));
  assert.ok(needsRoute({ type: 'dl-action', action: 'retry' }));
});
