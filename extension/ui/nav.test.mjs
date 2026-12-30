// The side navigation comes from one list (ui/nav.js): no page may carry its own copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readdirSync(dir).filter((f) => f.endsWith('.html'));

function pages() {
  const ctx = { globalThis: {}, document: { currentScript: null }, location: { pathname: '/ui/x.html' } };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'nav.js'), 'utf8'), ctx);
  return ctx.GAMBLIUM_PAGES;
}

test('no page hard-codes the navigation', () => {
  for (const f of html) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.ok(!/<nav aria-label="Gamblium pages">/.test(s), `${f} has its own copy of the navigation`);
  }
});

test('every page in the navigation exists and draws the navigation', () => {
  const list = pages();
  assert.ok(list.length >= 8);
  for (const [href, label] of list) {
    assert.ok(label.trim(), href);
    const s = fs.readFileSync(path.join(dir, href), 'utf8');
    assert.ok(s.includes('<script src="nav.js"></script>'), `${href} does not draw the navigation`);
  }
});

test('each page is listed once', () => {
  const hrefs = pages().map(([h]) => h);
  assert.equal(new Set(hrefs).size, hrefs.length);
});
