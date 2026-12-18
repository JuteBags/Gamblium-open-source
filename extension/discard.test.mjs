import test from 'node:test';
import assert from 'node:assert/strict';
import { ownPageTab } from './discard.js';

test("Gamblium's own pages are never discarded: they share the extension's process with its worker", () => {
  assert.equal(ownPageTab({ url: 'chrome://newtab/' }), true);
  assert.equal(ownPageTab({ url: 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/pdf/viewer.html?file=x' }), true);
  assert.equal(ownPageTab({ pendingUrl: 'chrome-extension://pbgbdlkcienglhbfadbjolphinilbpia/ui/settings.html', url: '' }), true);
  assert.equal(ownPageTab({ url: 'chrome://newtab/', incognito: true }), false); // Brave's own page there
  assert.equal(ownPageTab({ url: 'https://example.com/' }), false);
  assert.equal(ownPageTab(null), false);
});
