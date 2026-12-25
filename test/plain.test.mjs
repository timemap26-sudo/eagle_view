import test from 'node:test';
import assert from 'node:assert/strict';
import { findPlain } from '../js/plain.js';

const N = 60; // 每格約 140 公尺
const make = (fn) => Float32Array.from({ length: N * N }, (_, i) => fn(i % N, Math.floor(i / N)));
const inner = (a) => Array.from(a).filter((_, i) => i % N > 15 && i % N < N - 16 && i > 15 * N && i < (N - 16) * N);
const at = (a, x, y) => a[y * N + x];

test('城市：大樓造成的凹凸會整平，緩坡保留', () => {
  const bump = (x, y) => ((x * 7 + y * 13) % 5) * 4; // 0..16 公尺
  const { level, amount } = findPlain(make((x, y) => 10 + bump(x, y) + x * 0.5), N);
  assert.ok(inner(amount).every((k) => k === 1));
  assert.ok(Math.abs(at(level, 40, 30) - at(level, 20, 30) - 10) < 2);
  assert.ok(Math.abs(at(level, 31, 30) - at(level, 30, 30)) < 1.5);
});

test('山區完全不動；平地到山邊逐漸過渡', () => {
  const { amount } = findPlain(make((x) => Math.max(0, x - 30) * 60), N);
  assert.equal(at(amount, 45, 30), 0);
  assert.equal(at(amount, 15, 30), 1);
  for (let x = 16; x < 45; x++) assert.ok(at(amount, x, 30) <= at(amount, x - 1, 30) + 1e-6);
});

test('整片大樓把高程墊高時，也會削回街道的高度', () => {
  const { level } = findPlain(make((x, y) => (Math.hypot(x - 30, y - 30) < 5 ? 34 : 4)), N);
  assert.ok(at(level, 30, 30) < 6, `${at(level, 30, 30)}`);
});
