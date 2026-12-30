// "See how it works": a short film without sound under the form, loaded only when asked for and
// played once, so a page left open runs nothing. Less motion asked for: it waits for Play.
import { $ } from './page.js';

export function demoVideo(buttonId, videoId) {
  const [b, v] = [$(buttonId), $(videoId)];
  b.addEventListener('click', () => {
    const show = v.hidden;
    v.hidden = !show;
    b.textContent = show ? 'Hide the demo' : 'See how it works';
    b.setAttribute('aria-expanded', String(show));
    if (!show) return v.pause();
    v.currentTime = 0;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) v.play().catch(() => {});
  });
}
