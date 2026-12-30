import test from 'node:test';
import assert from 'node:assert/strict';
import { helperCaller } from './nativecall.js';

const never = () => new Promise(() => {});
const tick = () => new Promise((r) => setTimeout(r, 5));

test('a helper that does not answer is said to be late, not waited for', async () => {
  const call = helperCaller(never, { quickMs: 10 });
  const r = await call({ type: 'stats' });
  assert.equal(r.ok, false);
  assert.equal(r.late, true);
});

test('asking again while the first waits starts nothing new', async () => {
  let started = 0;
  const call = helperCaller(() => { started++; return never(); }, { quickMs: 5 });
  await Promise.all([call({ type: 'stats' }), call({ type: 'stats' })]);
  await call({ type: 'stats' });
  assert.equal(started, 1);
});

test('a stuck question is tried afresh after a while, and an answered one at once', async () => {
  let started = 0, time = 0;
  const stuck = helperCaller(() => { started++; return never(); }, { quickMs: 5, stuckMs: 100, now: () => time });
  await stuck({ type: 'ping' });
  time = 101;
  await stuck({ type: 'ping' });
  assert.equal(started, 2);
  let n = 0;
  const quick = helperCaller(async () => ({ ok: true, n: ++n }));
  assert.equal((await quick({ type: 'ping' })).n, 1);
  await tick();
  assert.equal((await quick({ type: 'ping' })).n, 2);
});

test('different questions and changes are never shared', async () => {
  let started = 0;
  const call = helperCaller(async () => { started++; await tick(); return { ok: true }; });
  await Promise.all([call({ type: 'cpu-cap', pids: [1], percent: 5 }), call({ type: 'cpu-cap', pids: [1], percent: 5 })]);
  await Promise.all([call({ type: 'dl-list' }), call({ type: 'dl-list', all: true })]);
  assert.equal(started, 4);
});

test('work that takes its time has no limit, and a failure reaches the caller', async () => {
  const call = helperCaller(async (r) => { if (r.type === 'ping') throw new Error('gone'); await new Promise((d) => setTimeout(d, 30)); return { ok: true }; }, { quickMs: 5 });
  assert.equal((await call({ type: 'scan' })).ok, true);
  assert.equal((await call({ type: 'named-sessions', args: ['create', 'x'] })).ok, true);
  await assert.rejects(call({ type: 'ping' }), /gone/);
});
