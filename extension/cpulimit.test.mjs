import test from 'node:test';
import assert from 'node:assert/strict';
import { cpuLimitValue, cpuPlan, cpuChanges, hostOf } from './cpulimit.js';

const procs = [{ pid: 100, client_id: 1 }, { pid: 200, client_id: 2 }, { pid: 300, client_id: 3 }, { pid: 1, client_id: null }];

test('limits are whole percents of a core, or none', () => {
  assert.equal(cpuLimitValue('20'), 20);
  assert.equal(cpuLimitValue(0), 1);
  assert.equal(cpuLimitValue(500), 100);
  assert.equal(cpuLimitValue('off'), null);
  assert.equal(cpuLimitValue(null), null);
  assert.equal(hostOf('https://www.youtube.com/watch?v=1'), 'youtube.com');
  assert.equal(hostOf('chrome://settings'), '');
});

test('a hidden tab of a limited site is limited; a shown one never is', () => {
  const tabs = [
    { id: 1, url: 'https://news.example/a', active: false },
    { id: 2, url: 'https://shop.example/', active: true },
    { id: 3, url: 'https://other.example/', active: false },
  ];
  const plan = cpuPlan(tabs, { 1: 1, 2: 2, 3: 3 }, procs, { 'news.example': 10, 'shop.example': 5 });
  assert.deepEqual(plan, { 100: 10 });
});

test('a process shared with a shown or unlimited tab stays free', () => {
  const tabs = [
    { id: 1, url: 'https://news.example/a', active: false },
    { id: 2, url: 'https://news.example/b', active: true },
  ];
  assert.deepEqual(cpuPlan(tabs, { 1: 1, 2: 1 }, procs, { 'news.example': 10 }), {});
  const tabs2 = [
    { id: 1, url: 'https://news.example/a', active: false },
    { id: 2, url: 'https://news.example/b', active: false },
  ];
  assert.deepEqual(cpuPlan(tabs2, { 1: 1, 2: 1 }, procs, { 'news.example': 10 }), { 100: 10 });
});

test('changes: limit new, change, and lift what is no longer wanted', () => {
  assert.deepEqual(cpuChanges({ 100: 10, 200: 5 }, { 100: 20, 300: 20 }), [
    { pids: [100, 300], percent: 20 },
    { pids: [200], percent: null },
  ]);
  assert.deepEqual(cpuChanges({ 100: 10 }, { 100: 10 }), []);
});
