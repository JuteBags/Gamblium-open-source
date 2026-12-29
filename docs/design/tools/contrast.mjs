// State colours against their grounds, in every scheme, dark and light (batch 6).
// GAMBLIUM_HOME=<checkout> node docs/design/tools/contrast.mjs   -> fails below 4.4:1

import { withBrave, sleep } from './cdp.mjs';
const X = (p) => `chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/${p}`;
const PAIRS = [['--bad-ink','--bad-bg'],['--warn-ink','--warn-bg'],['--ok-ink','--ok-bg'],['--ink-red','--card'],['--ink-amber','--card'],['--ink-green','--card'],['--frozen-ink','--frozen-bg'],['--ink-green','--tint-green'],['--ink-blue','--card']];
import fs from 'node:fs';
const code = fs.readFileSync(new URL('./contrast-page.js', import.meta.url), 'utf8').replace('__PAIRS__', JSON.stringify(PAIRS));
await withBrave({ tag: 'contrast', args: ['--headless=new'] }, async ({ b }) => {
  await sleep(3000);
  for (const mode of ['dark', 'light']) for (const scheme of ['moon', 'obsidian', 'felt', 'burgundy']) {
    const t = await b.open('about:blank');
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] }, t.sessionId);
    await b.send('Page.enable', {}, t.sessionId);
    await b.send('Page.navigate', { url: X('ui/history.html') }, t.sessionId);
    await sleep(2000);
    await b.evalIn(t.sessionId, `(() => { const d = [...document.querySelectorAll('iframe')].map(f => f.contentDocument).find(x => x && x.querySelector('.bar')) || document; d.documentElement.dataset.scheme = '${scheme}'; return 1 })()`);
    await sleep(300);
    const r = JSON.parse(await b.evalIn(t.sessionId, code));
    const low = r.filter((x) => parseFloat(x.split(' ').pop()) < 4.5);
    if (low.some((x) => parseFloat(x.split(' ').pop()) < 4.4)) process.exitCode = 1;
    console.log(mode, scheme, 'min', Math.min(...r.map((x) => parseFloat(x.split(' ').pop()))), low.length ? 'LOW: ' + low.join(', ') : '');
    await b.send('Target.closeTarget', { targetId: t.targetId });
  }
});
