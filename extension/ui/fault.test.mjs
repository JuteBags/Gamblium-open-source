import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fault, faultLine, withoutNames } from './fault.js';

// Real texts seen in the pages, the helper and the browser.
const REAL = [
  ['Specified native messaging host not found.', true],
  ['Error when communicating with the native messaging host.', true],
  ['The helper did not answer. Is Gamblium installed?', true],
  ['The extension did not answer.', false],
  ['Could not establish connection. Receiving end does not exist.', false],
  ['net::ERR_NAME_NOT_RESOLVED', false],
  ['TypeError: Failed to fetch', false],
  ["Could not start: its browser did not answer within 20 s.", false],
  ['Cannot access contents of url "chrome://settings/". Extension manifest must request permission to access this host.', false],
  ["TypeError: Cannot read properties of undefined (reading 'id')", false],
];

test('every real failure says what happened and what to do, in words', () => {
  for (const [raw, fix] of REAL) {
    const f = fault(raw, 'The macro could not be saved.');
    assert.match(f.what, /^[A-Z"']/, raw);
    assert.match(f.what, /\.$/, raw);
    assert.ok(!/TypeError|net::|undefined|ERR_/.test(f.what + f.todo), `${raw} -> ${f.what} ${f.todo}`);
    assert.ok(f.todo || f.what !== raw, `${raw} has no next step`);
    assert.equal(f.fix, fix, raw);
  }
});

test('a technical text keeps the page sentence and folds the raw text', () => {
  const f = fault({ ok: false, error: "TypeError: Cannot read properties of undefined (reading 'id')" }, 'The macro could not be saved.');
  assert.equal(f.what, 'The macro could not be saved.');
  assert.match(f.details, /TypeError/);
});

test('a sentence already written for a person is shown as it is', () => {
  const f = fault('Magnet links need Gamblium\'s downloader, which is not answering.', 'x');
  assert.equal(f.what, "Magnet links need Gamblium's downloader, which is not answering.");
  assert.equal(f.details, '');
});

test('no user name survives, in the message or its details', () => {
  const raw = 'ENOENT: no such file, open C:\\Users\\asha.k\\AppData\\Local\\Gamblium\\x.json and /home/bob/y';
  const f = fault(raw, 'Not saved.');
  assert.ok(!/asha|bob/.test(f.what + f.todo + f.details));
  assert.match(withoutNames('C:\\Users\\asha\\Downloads'), /Users\\<you>\\Downloads/);
});

test('empty and odd inputs still give a sentence', () => {
  for (const e of [undefined, null, '', {}, new Error('')]) {
    const line = faultLine(e, 'That did not work.');
    assert.match(line, /^That did not work\./);
  }
});

test('a thrown error keeps the page sentence, even when it reads like one', () => {
  const f = fault(new Error('the helper answered 500'), "Couldn't send it to your phone.");
  assert.equal(f.what, "Couldn't send it to your phone.");
  assert.equal(f.details, 'the helper answered 500');
});
