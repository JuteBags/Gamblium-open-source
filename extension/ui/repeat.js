// Repeat: what Gamblium does on a page again and again. Two ways to start (watch a page, or do
// recorded steps), then what is watched (watching.js) and the saved macros (macros.js).
import { $ } from './page.js';
import { demoVideo } from './demo.js';
import { repeatLine, repeatStart } from './pages-logic.js';
import { onMacros, onRecording } from './macros.js';
import { onWatches } from './watching.js';

const have = { macros: null, watches: null, changed: 0 };
function paint() {
  $('line').textContent = have.macros === null || have.watches === null ? '' : repeatLine(have);
}

function start(kind, focus = false) {
  for (const b of document.querySelectorAll('.starter .seg [data-start]')) b.setAttribute('aria-pressed', String(b.dataset.start === kind));
  for (const d of document.querySelectorAll('.starter [data-for]')) d.hidden = d.dataset.for !== kind;
  if (focus) $(kind === 'steps' ? 'recUrl' : 'addUrl').focus();
}
for (const b of document.querySelectorAll('[data-start]')) b.addEventListener('click', () => start(b.dataset.start, true));

start(repeatStart(location.hash));
addEventListener('hashchange', () => start(repeatStart(location.hash)));
demoVideo('watchDemoBtn', 'watchDemo');
demoVideo('demoBtn', 'demo');
onRecording(() => start('steps')); // a recording under way shows its Stop button
onMacros((n) => { have.macros = n; paint(); });
onWatches((n, changed) => { have.watches = n; have.changed = changed; paint(); });
