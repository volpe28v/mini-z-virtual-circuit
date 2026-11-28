import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../js/rng.js';
import { makeRng } from '../js/padart.js';

// 1 本にまとめる前の、各所にあった実装 (そのまま)。出力が変わっていないことの確認用
function reference(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

test('mulberry32: 以前の実装と、同じ seed で同じ並びを返す (使っている seed すべて)', () => {
  for (const seed of [101, 303, 404, 777, 777123, 424242, 77031, 20241128, 20260101, 0, 1, -5, 2 ** 31 + 7]) {
    const a = mulberry32(seed);
    const b = reference(seed);
    for (let i = 0; i < 2000; i++) assert.equal(a(), b(), `seed ${seed} の ${i} 番目`);
  }
});

test('mulberry32: 0 以上 1 未満で、同じ seed は毎回同じ、違う seed は違う並び', () => {
  const xs = Array.from({ length: 200 }, ((r) => () => r())(mulberry32(42)));
  const ys = Array.from({ length: 200 }, ((r) => () => r())(mulberry32(42)));
  const zs = Array.from({ length: 200 }, ((r) => () => r())(mulberry32(43)));
  assert.deepEqual(xs, ys);
  assert.notDeepEqual(xs, zs);
  for (const x of xs) assert.ok(x >= 0 && x < 1);
});

test('padart の makeRng は、同じ実装 (mulberry32) の別名', () => {
  assert.equal(makeRng, mulberry32);
});
