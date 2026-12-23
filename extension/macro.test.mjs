import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSteps, replaySteps, macroName, stepLabel, macroError, exportSteps, missedLine } from './macro.js';

test('typing in a field keeps only its last value; the click into it goes', () => {
  const raw = [
    { op: 'navigate', url: 'https://shop.example/' },
    { op: 'click', selector: '#q', at: 1 },
    { op: 'fill', selector: '#q', value: 'b' },
    { op: 'fill', selector: '#q', value: 'boo' },
    { op: 'fill', selector: '#q', value: 'books' },
    { op: 'press', key: 'Enter', selector: '#q' },
    { op: 'click', text: 'Add to cart', at: 1000 },
    { op: 'click', text: 'Add to cart', at: 1100 },
  ];
  assert.deepEqual(cleanSteps(raw), [
    { op: 'navigate', url: 'https://shop.example/' },
    { op: 'fill', selector: '#q', value: 'books' },
    { op: 'press', key: 'Enter', selector: '#q' },
    { op: 'click', text: 'Add to cart' },
  ]);
});

test('one sign-in per page, and never a value with it', () => {
  const s = cleanSteps([{ op: 'login', page: 'a' }, { op: 'login', page: 'a' }, { op: 'login', page: 'b' }]);
  assert.deepEqual(s, [{ op: 'login' }, { op: 'login' }]);
});

test('replay waits for each element before acting', () => {
  assert.deepEqual(replaySteps([{ op: 'navigate', url: 'https://x/' }, { op: 'click', text: 'Go' }, { op: 'fill', selector: '#a', value: '1' }]), [
    { op: 'navigate', url: 'https://x/', wait: true },
    { op: 'wait', text: 'Go', ms: 15000 },
    { op: 'click', text: 'Go' },
    { op: 'wait', selector: '#a', ms: 15000 },
    { op: 'fill', selector: '#a', value: '1' },
  ]);
});

test('names and labels are said for a person', () => {
  assert.equal(macroName([{ op: 'navigate', url: 'https://www.example.com/x' }, { op: 'click', text: 'A' }]), 'example.com, 2 steps');
  assert.equal(stepLabel({ op: 'fill', label: 'Search', value: 'books' }), 'Fill "Search" with "books"');
  assert.equal(stepLabel({ op: 'login' }), 'Sign in with your saved login');
});

test('only known steps and web addresses are kept', () => {
  assert.equal(macroError([{ op: 'navigate', url: 'https://a/' }]), null);
  assert.match(macroError([{ op: 'navigate', url: 'file:///C:/x' }]), /not a web address/);
  assert.match(macroError([{ op: 'eval', code: 'x' }]), /not a step/);
  assert.match(macroError([]), /at least one/);
});

test('a schedule is checked and becomes one alarm', async () => {
  const { schedulePlan } = await import('./macro.js');
  const now = new Date(2026, 0, 5, 10, 0);
  assert.equal(schedulePlan({ at: '25:99' }, now), null);
  assert.equal(schedulePlan({ every: 0.5 }, now), null);
  assert.deepEqual(schedulePlan({ every: 5 }, now).alarm, { periodInMinutes: 5 });
  assert.deepEqual(schedulePlan({ every: 30 }, now).alarm, { periodInMinutes: 30 });
  const p = schedulePlan({ at: '9:05' }, now);
  assert.equal(p.schedule.at, '09:05');
  assert.equal(new Date(p.alarm.when).getDate(), 6); // already past today
});

test('Enter in a field: the change it reports is not a second fill', async () => {
  const { cleanSteps: clean } = await import('./macro.js');
  const fill = (value) => ({ op: 'fill', selector: '#q', value });
  const enter = { op: 'press', key: 'Enter', selector: '#q' };
  assert.deepEqual(clean([fill('rust'), enter, fill('rust')]).map((s) => s.op), ['fill', 'press']);
  assert.deepEqual(clean([fill('rust'), enter, fill('go')]).map((s) => s.op), ['fill', 'press', 'fill']);
});

test('Enter that began a new line is part of the text; one that sent a message is a step', () => {
  const box = (value) => ({ op: 'fill', selector: '#b', value });
  const enter = { op: 'press', key: 'Enter', selector: '#b' };
  assert.deepEqual(cleanSteps([box('a'), enter, box('a\n'), box('a\nb')]), [box('a\nb')]);
  assert.deepEqual(cleanSteps([box('hi'), enter, box('n'), box('next')]), [box('hi'), enter, box('next')]);
  assert.equal(cleanSteps([box('a'), { ...box('b'), frame: 'https://x/' }]).length, 2, 'the same path in another frame is another field');
});

test('a macro with a new tab: replay follows it, the command line opens it, going back it cannot', () => {
  const go = { op: 'navigate', url: 'https://x/' };
  const tab = { op: 'tab', n: 1, url: 'https://x/2' };
  assert.equal(macroError([go, tab]), null);
  assert.match(macroError([go, { op: 'tab', n: 1, url: 'file:///c:/' }]), /not a web address/);
  assert.deepEqual(exportSteps([go, tab]).steps.at(-1), { op: 'open', url: 'https://x/2', wait: true });
  assert.ok(exportSteps([go, tab, { op: 'tab', n: 0 }]).error);
  assert.equal(stepLabel(tab), 'Go to the new tab');
  assert.equal(missedLine(['file', 'file']), 'Not recorded: the file you picked.');
  assert.equal(missedLine([]), '');
});
