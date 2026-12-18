import test from 'node:test';
import assert from 'node:assert/strict';
import { volumeLevel, volumeLabel } from './volume.js';

test('volume levels are clamped, stepped and snap to 100%', () => {
  assert.equal(volumeLevel(5), 3);
  assert.equal(volumeLevel(-1), 0);
  assert.equal(volumeLevel('abc'), 1);
  assert.equal(volumeLevel(1.03), 1);
  assert.equal(volumeLevel(0.97), 1);
  assert.equal(volumeLevel(1.42), 1.4);
  assert.equal(volumeLevel(0.333), 0.35);
});

test('labels say when a level is a boost', () => {
  assert.deepEqual(volumeLabel(1.4), { text: '140%', boosted: true });
  assert.deepEqual(volumeLabel(0.5), { text: '50%', boosted: false });
});
