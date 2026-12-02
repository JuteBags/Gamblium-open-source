// The extension's side of content/media-watch.js: a frame with a call, a camera, a microphone or
// a screen share in use tells the background, which then never freezes or puts the tab to sleep.
(() => {
  if (window.__gambliumMediaMark) return;
  window.__gambliumMediaMark = true;
  const say = (live) => { try { chrome.runtime.sendMessage({ type: 'media-live', live }).catch(() => {}); } catch { /* extension reloaded */ } };
  document.addEventListener('gamblium-media-on', () => say(true));
  document.addEventListener('gamblium-media-off', () => say(false));
  // The page's side may have started first.
  document.dispatchEvent(new Event('gamblium-media-ask'));
})();
