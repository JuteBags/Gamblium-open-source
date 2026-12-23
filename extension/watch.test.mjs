import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, textHash, dueWatches, changeSnippet, makeWatch, afterCheck, WATCH_DEFAULT_MIN, watchPeriod } from './watch.js';

test('whitespace alone is no change; any other edit is', () => {
  assert.equal(textHash('Price:  ₹1,299 \n'), textHash('Price: ₹1,299'));
  assert.notEqual(textHash('Price: ₹1,299'), textHash('Price: ₹1,199'));
  assert.equal(normalizeText('  a \n b  '), 'a b');
});

test('due watches: by their own interval, oldest first, paused never', () => {
  const now = 10 * 3600000;
  const ws = [
    { id: 'a', every: 60, checkedAt: now - 30 * 60000 },
    { id: 'b', every: 15, checkedAt: now - 20 * 60000 },
    { id: 'c', every: 60, checkedAt: 0 },
    { id: 'd', every: 15, checkedAt: 0, paused: true },
  ];
  assert.deepEqual(dueWatches(ws, now).map((w) => w.id), ['c', 'b']);
});

test('a change is shown where the texts first differ', () => {
  const c = changeSnippet('Status: building. Next release Friday.', 'Status: released. Next release Friday.');
  assert.match(c.before, /building/);
  assert.match(c.after, /released/);
  assert.equal(changeSnippet('same', ' same '), null);
});

test('a watch: web pages only, any rate from a minute up, the first check sets the baseline', () => {
  assert.ok(makeWatch({ url: 'file:///C:/x' }, 1, 'x').error);
  const { watch } = makeWatch({ url: 'https://www.example.com/p', every: 7 }, 1, 'w1');
  assert.equal(watch.every, 7);
  assert.equal(makeWatch({ url: 'https://a.b/', every: 'x' }, 1, 'w').watch.every, WATCH_DEFAULT_MIN);
  assert.equal(watchPeriod([]), 0);
  assert.equal(watchPeriod([{ every: 60 }, { every: 2 }, { every: 1, paused: true }]), 2);
  assert.equal(watchPeriod([{ every: 60 }]), 5);
  assert.equal(watch.label, 'example.com');
  const first = afterCheck(watch, { text: 'v1' }, 100);
  assert.equal(first.changed, false);
  assert.equal(first.watch.text, 'v1');
  const same = afterCheck(first.watch, { text: ' v1 ' }, 200);
  assert.equal(same.changed, false);
  const next = afterCheck(same.watch, { text: 'v2' }, 300);
  assert.equal(next.changed, true);
  assert.equal(next.watch.unseen, true);
  assert.equal(next.watch.changedAt, 300);
  const failed = afterCheck(next.watch, { error: 'the site answered 503' }, 400);
  assert.equal(failed.changed, false);
  assert.equal(failed.watch.hash, next.watch.hash); // a failed check keeps what was known
});

test('a watch from 1.4 is not told of a change that is only how the text is read now', () => {
  const { v, ...w } = afterCheck(makeWatch({ url: 'https://a.b/' }, 1, 'w').watch, { text: 'Price₹5Buy' }, 2).watch;
  const same = afterCheck(w, { text: 'Price ₹5 Buy', old: 'Price₹5Buy' }, 3);
  assert.equal(same.changed, false);
  assert.equal(same.watch.v, 2);
  assert.equal(afterCheck(same.watch, { text: 'Price ₹5 Buy', old: 'Price₹5Buy' }, 4).changed, false);
  const real = afterCheck(w, { text: 'Price ₹4 Buy', old: 'Price₹4Buy' }, 3);
  assert.equal(real.changed, true);
  assert.match(real.watch.change.after, /₹4/);
});

test('what changed is said in whole words', () => {
  const t = (p) => `A long line about a book that is for sale here, hardback, ${p} Add to basket and read more about it below`;
  const c = changeSnippet(t('₹2,499'), t('₹1,899'));
  assert.match(c.before, /^…(for|sale|here,|that|is) .*₹2,499 Add to basket.*…$/);
  assert.doesNotMatch(c.after, /\s…$/);
});
