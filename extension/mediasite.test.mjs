import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaSite, hasSignIn } from './mediasite.js';

const c = (...names) => names.map((name) => ({ name, value: 'x' }));

test('sites fold like the helper folds them', () => {
  assert.equal(mediaSite('https://www.youtube.com/watch?v=1'), 'youtube.com');
  assert.equal(mediaSite('https://m.youtube.com/'), 'youtube.com');
  assert.equal(mediaSite('https://www.bbc.co.uk/x'), 'bbc.co.uk');
  assert.equal(mediaSite('http://127.0.0.1:8080/v'), '127.0.0.1');
  assert.equal(mediaSite('not a url'), '');
});

test('visitor cookies are not a sign-in (YouTube sets them for everyone)', () => {
  assert.equal(hasSignIn('youtube.com', c('YSC', 'VISITOR_INFO1_LIVE', 'VISITOR_PRIVACY_METADATA', 'PREF')), false);
  assert.equal(hasSignIn('youtube.com', c('YSC', '__Secure-3PSID', 'LOGIN_INFO')), true);
  assert.equal(hasSignIn('instagram.com', c('csrftoken', 'ig_did', 'mid')), false);
  assert.equal(hasSignIn('instagram.com', c('csrftoken', 'sessionid')), true);
});

test('other sites: a session, auth or token cookie counts; analytics never', () => {
  assert.equal(hasSignIn('example.com', c('_ga', '_gid', 'lang')), false);
  assert.equal(hasSignIn('example.com', c('_ga', 'session')), true);
  assert.equal(hasSignIn('example.com', c('auth_token')), true);
  assert.equal(hasSignIn('127.0.0.1', c('session')), true);
  assert.equal(hasSignIn('example.com', [{ name: 'session', value: '' }]), false);
});
