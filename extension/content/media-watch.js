// In the page's own world, from its first byte: notes when the page has a live camera, microphone
// or screen capture, or an open call connection (RTCPeerConnection), and says so to
// content/media-mark.js (the extension's side). Such a tab is never frozen or put to sleep (owner,
// Nov 24 2026: Google Meet, sharing the screen with the tab behind other windows, dropped the call
// after 10-15 minutes). It only wraps the functions that start and stop media; no timers.
(() => {
  if (window.__gambliumMediaWatch) return;
  window.__gambliumMediaWatch = true;
  const live = new Set();
  let said = false;
  const tell = (force) => {
    const now = live.size > 0;
    if (now === said && !force) return;
    said = now;
    document.dispatchEvent(new Event(now ? 'gamblium-media-on' : 'gamblium-media-off'));
  };
  document.addEventListener('gamblium-media-ask', () => tell(true));

  const watchStream = (stream) => {
    try {
      for (const t of stream.getTracks()) {
        if (t.readyState === 'ended') continue;
        live.add(t);
        t.addEventListener('ended', () => { live.delete(t); tell(); });
      }
    } catch { /* not a stream */ }
    tell();
    return stream;
  };
  const wrap = (proto, name) => {
    const was = proto && proto[name];
    if (typeof was !== 'function') return;
    proto[name] = function (...a) { return was.apply(this, a).then(watchStream); };
  };
  if (window.MediaDevices) {
    wrap(MediaDevices.prototype, 'getUserMedia');
    wrap(MediaDevices.prototype, 'getDisplayMedia');
  }
  // A track the page stops itself fires no 'ended'.
  if (window.MediaStreamTrack) {
    const stop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function () {
      const r = stop.apply(this);
      if (live.delete(this)) tell();
      return r;
    };
  }
  // In a call while only listening (no camera, mic muted): its connection.
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
    const P = window[name];
    if (typeof P !== 'function' || P.__gambliumWatched) continue;
    const Watched = new Proxy(P, {
      construct(target, args, newTarget) {
        const pc = Reflect.construct(target, args, newTarget);
        const check = () => {
          const st = pc.connectionState || pc.iceConnectionState;
          if (st === 'connected' || st === 'connecting' || st === 'checking') live.add(pc);
          else if (st === 'closed' || st === 'failed') live.delete(pc);
          tell();
        };
        pc.addEventListener('connectionstatechange', check);
        pc.addEventListener('iceconnectionstatechange', check);
        const close = pc.close;
        pc.close = function () { const r = close.apply(this); live.delete(pc); tell(); return r; };
        return pc;
      },
    });
    Object.defineProperty(Watched, '__gambliumWatched', { value: true });
    window[name] = Watched;
  }
})();
