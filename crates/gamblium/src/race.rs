//! Burst / race send for the Pentest window (owner, Dec 29 2026): fire N identical requests at one
//! in-scope target, released together, to find a check-then-act race (a single-use code redeemed
//! twice, a double-spend). This is the one thing the normal Edit & resend cannot do: N separate
//! fetches have millisecond jitter and miss tight windows, so here the N requests are staged up to
//! their last byte, then the last bytes are released together (HTTP/1.1 last-byte sync). HTTP/2
//! single-packet is a later refinement; the teaching labs are HTTP/1.1.
//!
//! Scope is the single authority: `authorised()` refuses any host not on the machine/network or in
//! the scope file, exactly like Edit & resend. For targets the user owns or is authorised to test.
//! Only safe methods and a hard cap on N; the request is sent verbatim with the tester's headers.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::{Arc, Barrier, OnceLock};
use std::time::{Duration, Instant};

use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::scan;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_TIMEOUT: Duration = Duration::from_secs(15);
const BODY_CAP: usize = 2_000_000; // read at most this much of each response
const SNIPPET: usize = 4096; // return at most this much body text per request (for the UI)
pub const MAX_N: usize = 50;

/// One shared TLS config (ring provider, the webpki root set), built once.
fn tls_config() -> Arc<ClientConfig> {
    static CFG: OnceLock<Arc<ClientConfig>> = OnceLock::new();
    CFG.get_or_init(|| {
        let roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.iter().cloned().collect() };
        let cfg = ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()
            .expect("tls versions")
            .with_root_certificates(roots)
            .with_no_client_auth();
        Arc::new(cfg)
    })
    .clone()
}

/// Either a plain socket or a TLS stream over one; both read and write the same way.
enum Wire {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
}
impl Write for Wire {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        match self {
            Wire::Plain(s) => s.write(b),
            Wire::Tls(s) => s.write(b),
        }
    }
    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            Wire::Plain(s) => s.flush(),
            Wire::Tls(s) => s.flush(),
        }
    }
}
impl Read for Wire {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Wire::Plain(s) => s.read(b),
            Wire::Tls(s) => s.read(b),
        }
    }
}

/// The raw HTTP/1.1 request bytes for a burst: the tester's own headers, Connection: close so each
/// socket gives one response and ends, and identity encoding so the body is read as-is.
fn build_request(url: &url::Url, method: &str, host: &str, headers: &[(String, String)], body: &str) -> Vec<u8> {
    let mut path = url.path().to_string();
    if let Some(q) = url.query() {
        path.push('?');
        path.push_str(q);
    }
    if path.is_empty() {
        path.push('/');
    }
    let mut head = format!("{method} {path} HTTP/1.1\r\nHost: {host}\r\n");
    for (name, value) in headers {
        let lname = name.to_ascii_lowercase();
        // Let the tester set any header (Cookie, Authorization) but not the ones the wire owns.
        if name.is_empty() || name.starts_with(':') || matches!(lname.as_str(), "content-length" | "connection" | "host" | "accept-encoding" | "transfer-encoding") {
            continue;
        }
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str(&format!("Content-Length: {}\r\n", body.len()));
    head.push_str("Connection: close\r\nAccept-Encoding: identity\r\n\r\n");
    let mut bytes = head.into_bytes();
    bytes.extend_from_slice(body.as_bytes());
    bytes
}

/// Connect, do any TLS handshake, and write everything but the last byte. The handshake and all the
/// request data are out of the way before the barrier, so only the final byte is left to release.
fn stage(addr: SocketAddr, host: &str, https: bool, req: &[u8]) -> Result<(Wire, u8), String> {
    let tcp = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT).map_err(|e| format!("connect: {e}"))?;
    tcp.set_nodelay(true).ok(); // send the last byte at once, do not let Nagle hold it
    tcp.set_read_timeout(Some(READ_TIMEOUT)).ok();
    tcp.set_write_timeout(Some(READ_TIMEOUT)).ok();
    let mut wire = if https {
        let name = ServerName::try_from(host.to_string()).map_err(|_| format!("{host} is not a valid TLS name"))?;
        let conn = ClientConnection::new(tls_config(), name).map_err(|e| format!("tls: {e}"))?;
        Wire::Tls(Box::new(StreamOwned::new(conn, tcp)))
    } else {
        Wire::Plain(tcp)
    };
    let (head, last) = req.split_at(req.len() - 1);
    wire.write_all(head).map_err(|e| format!("write: {e}"))?;
    wire.flush().map_err(|e| format!("flush: {e}"))?;
    Ok((wire, last[0]))
}

/// Release the last byte, read the response, and report status, timing and a body fingerprint.
fn finish(wire: &mut Wire, last: u8) -> Value {
    let started = Instant::now();
    if let Err(e) = wire.write_all(&[last]).and_then(|_| wire.flush()) {
        return json!({ "ok": false, "error": format!("send: {e}") });
    }
    let mut buf = Vec::new();
    let mut taker = Read::by_ref(wire).take(BODY_CAP as u64);
    if let Err(e) = taker.read_to_end(&mut buf) {
        // A read timeout still gives us what arrived; only a real error with nothing is a failure.
        if buf.is_empty() {
            return json!({ "ok": false, "error": format!("read: {e}") });
        }
    }
    let ms = started.elapsed().as_millis();
    let (status, status_text, body) = parse_response(&buf);
    let mut hasher = Sha256::new();
    hasher.update(body);
    let digest = hasher.finalize();
    let body_hash: String = digest.iter().take(8).map(|b| format!("{b:02x}")).collect();
    let snippet = String::from_utf8_lossy(&body[..body.len().min(SNIPPET)]).into_owned();
    json!({
        "ok": true,
        "status": status,
        "statusText": status_text,
        "bodyLen": body.len(),
        "bodyHash": body_hash,
        "body": snippet,
        "ms": ms,
    })
}

/// Pull the status line and the body (after the blank line) out of a raw HTTP/1.1 response.
fn parse_response(buf: &[u8]) -> (u16, String, &[u8]) {
    let head_end = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4).unwrap_or(buf.len());
    let head = &buf[..head_end];
    let first_line = head.split(|&b| b == b'\n').next().unwrap_or(head);
    let line = String::from_utf8_lossy(first_line);
    let mut parts = line.trim().splitn(3, ' ');
    let _http = parts.next();
    let status = parts.next().and_then(|s| s.parse::<u16>().ok()).unwrap_or(0);
    let status_text = parts.next().unwrap_or("").trim().to_string();
    (status, status_text, &buf[head_end..])
}

/// Fire `count` identical requests at `url`, released together, and report each one plus a summary.
/// Scope-gated: refuses a host that is not local or in the scope file.
pub fn pentest_burst(url: &str, method: &str, headers: &[(String, String)], body: &str, count: usize, scope: &[scan::ScopeEntry]) -> Result<Value, String> {
    let parsed = url::Url::parse(url).map_err(|e| format!("bad URL: {e}"))?;
    let scheme = parsed.scheme();
    if !matches!(scheme, "http" | "https") {
        return Err("only http and https".into());
    }
    let host = parsed.host_str().ok_or("the URL has no host")?.trim_matches(|c| c == '[' || c == ']').to_string();
    let ip = crate::authorised(&host, scope)?; // the scope gate, same as Edit & resend
    let m = method.to_ascii_uppercase();
    if !["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].contains(&m.as_str()) {
        return Err(format!("method {m} is not allowed"));
    }
    let n = count.clamp(1, MAX_N);
    let port = parsed.port().unwrap_or(if scheme == "https" { 443 } else { 80 });
    let addr = SocketAddr::new(ip, port);
    let req = Arc::new(build_request(&parsed, &m, &host, headers, body));
    let https = scheme == "https";
    let barrier = Arc::new(Barrier::new(n));

    let mut handles = Vec::with_capacity(n);
    for _ in 0..n {
        let req = req.clone();
        let barrier = barrier.clone();
        let host = host.clone();
        handles.push(std::thread::spawn(move || {
            // Every thread stages its request, then all wait, then all release the last byte together.
            // A thread that could not even connect still waits, so it never strands the others.
            let staged = stage(addr, &host, https, &req);
            barrier.wait();
            match staged {
                Ok((mut wire, last)) => finish(&mut wire, last),
                Err(e) => json!({ "ok": false, "error": e }),
            }
        }));
    }
    let results: Vec<Value> = handles.into_iter().map(|h| h.join().unwrap_or_else(|_| json!({ "ok": false, "error": "thread panicked" }))).collect();

    // Summary: how many succeeded, the spread of statuses, and the 2xx count — two or more 2xx for a
    // single-use action is the race tell.
    let mut by_status: std::collections::BTreeMap<u16, usize> = std::collections::BTreeMap::new();
    let (mut ok_2xx, mut sent, mut min_ms, mut max_ms) = (0usize, 0usize, u128::MAX, 0u128);
    for r in &results {
        if r["ok"].as_bool() == Some(true) {
            sent += 1;
            let s = r["status"].as_u64().unwrap_or(0) as u16;
            *by_status.entry(s).or_default() += 1;
            if (200..300).contains(&s) {
                ok_2xx += 1;
            }
            if let Some(ms) = r["ms"].as_u64() {
                min_ms = min_ms.min(ms as u128);
                max_ms = max_ms.max(ms as u128);
            }
        }
    }
    let status_spread: Vec<Value> = by_status.iter().map(|(s, c)| json!({ "status": s, "count": c })).collect();
    Ok(json!({
        "ok": true,
        "host": host,
        "fired": n,
        "sent": sent,
        "status2xx": ok_2xx,
        "statusSpread": status_spread,
        "spreadMs": if sent > 0 { (max_ms.saturating_sub(min_ms)) as u64 } else { 0 },
        "results": results,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicBool, Ordering};

    // A single-use code with a check-then-act window, like the teaching lab: each connection checks
    // "used?", waits, then marks used. Fired one at a time the second caller is refused; fired
    // together (last-byte sync) they all pass the check before any marks it — the race.
    fn single_use_server(window: Duration) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let used = Arc::new(AtomicBool::new(false));
        let handle = std::thread::spawn(move || {
            for stream in listener.incoming().take(12) {
                let Ok(mut stream) = stream else { continue };
                let used = used.clone();
                std::thread::spawn(move || {
                    // Read the request head (GET, no body).
                    let mut reader = BufReader::new(stream.try_clone().unwrap());
                    let mut line = String::new();
                    loop {
                        line.clear();
                        if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                            break;
                        }
                    }
                    let was = used.load(Ordering::SeqCst);
                    std::thread::sleep(window); // the check-then-act gap
                    let body = if was {
                        "denied"
                    } else {
                        used.store(true, Ordering::SeqCst);
                        "granted"
                    };
                    let status = if was { "409 Conflict" } else { "200 OK" };
                    let resp = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                    let _ = stream.write_all(resp.as_bytes());
                });
            }
        });
        (format!("http://{addr}/redeem"), handle)
    }

    #[test]
    fn last_byte_sync_wins_the_race() {
        let (url, _h) = single_use_server(Duration::from_millis(60));
        // 127.0.0.1 is local, so the scope gate passes with an empty scope.
        let out = pentest_burst(&url, "GET", &[], "", 12, &[]).expect("burst");
        let sent = out["sent"].as_u64().unwrap();
        let granted = out["status2xx"].as_u64().unwrap();
        assert!(sent >= 10, "most requests should complete: {sent}");
        // The whole point: a single-use code accepted more than once.
        assert!(granted >= 2, "the race should grant more than once, got {granted} (spread {}ms)", out["spreadMs"]);
    }

    #[test]
    fn refuses_a_host_outside_scope() {
        // A public host with no scope file: refused before any connection.
        let r = pentest_burst("http://example.com/x", "GET", &[], "", 5, &[]);
        assert!(r.is_err(), "out-of-scope host must be refused");
    }

    #[test]
    fn builds_a_well_formed_request() {
        let u = url::Url::parse("http://h/redeem?x=1").unwrap();
        let bytes = build_request(&u, "POST", "h", &[("Cookie".into(), "s=1".into())], "code=GIFT20");
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.starts_with("POST /redeem?x=1 HTTP/1.1\r\n"));
        assert!(text.contains("Host: h\r\n"));
        assert!(text.contains("Cookie: s=1\r\n"));
        assert!(text.contains("Content-Length: 11\r\n"));
        assert!(text.contains("Connection: close\r\n"));
        assert!(text.ends_with("\r\n\r\ncode=GIFT20"));
    }
}
