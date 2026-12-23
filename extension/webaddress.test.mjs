import test from 'node:test';
import assert from 'node:assert/strict';
import { webAddress } from './webaddress.js';

test('what is typed becomes a full web address', () => {
  assert.equal(webAddress(' github.com/x '), 'https://github.com/x');
  assert.equal(webAddress('http://a.example/b?c=1#d'), 'http://a.example/b?c=1#d');
  assert.equal(webAddress('localhost:3000/x'), 'http://localhost:3000/x');
  assert.equal(webAddress('example.com:8443'), 'https://example.com:8443/');
});

test('what is no web address is refused', () => {
  for (const t of ['', 'two words', 'word', 'javascript:alert(1)', 'file:///C:/x', 'chrome://settings', 'data:text/html,x', 'https://']) assert.equal(webAddress(t), '', t);
});
