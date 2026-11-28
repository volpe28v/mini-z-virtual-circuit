import test from 'node:test';
import assert from 'node:assert/strict';
import { Quality, isStable30, AUTO_MIN, TARGET_FPS, HOLD_MS } from '../js/quality.js';

const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
};
// 重い (20fps) 状態の判定を 1 回ぶん
const slow = (over = {}) => ({ fps: 20, stable30: false, autoRes: true, playing: true, now: 100000, holdUntil: 0, motionBlur: 0.2, ...over });

test('画質の自動調整: 重いと、まずブラーを切り、次に解像度を ×0.85 ずつ下限まで下げる。下限で止まる', () => {
  const q = new Quality(fakeStorage());
  assert.deepEqual(q.step(slow()), { kind: 'noBlur', holdMs: HOLD_MS });
  assert.equal(q.noBlur, true);
  const seen = [];
  for (let i = 0; i < 20; i++) {
    const a = q.step(slow());
    if (!a) break;
    assert.equal(a.kind, 'scale');
    seen.push(q.scale);
  }
  assert.deepEqual(seen, [0.85, 0.72, 0.61, 0.52, 0.44, 0.4]); // 以前の実装と同じ段階
  assert.equal(q.scale, AUTO_MIN);
  assert.equal(q.step(slow()), null, '下限では何もしない (軽量表示は自動では入れない)');
});

test('画質の自動調整: 重くない・待ち時間内・停止中・自動オフ・30Hz 制限のときは何もしない', () => {
  const q = new Quality(fakeStorage());
  assert.equal(q.step(slow({ fps: TARGET_FPS })), null);
  assert.equal(q.step(slow({ fps: 60 })), null);
  assert.equal(q.step(slow({ now: 1000, holdUntil: 2000 })), null);
  assert.equal(q.step(slow({ playing: false })), null);
  assert.equal(q.step(slow({ autoRes: false })), null);
  assert.equal(q.step(slow({ stable30: true })), null);
  assert.equal(q.noBlur, false);
  assert.equal(q.scale, 1);
});

test('画質の自動調整: ブラーが 0 なら、ブラーの段を飛ばして解像度から下げる', () => {
  const q = new Quality(fakeStorage());
  assert.equal(q.step(slow({ motionBlur: 0 })).kind, 'scale');
  assert.equal(q.noBlur, false);
});

test('画質の自動調整: 保存と復元、リセット、ブラーを自分で変えたら解く。以前の保存形式 (軽量表示の段階つき) も読める', () => {
  const st = fakeStorage();
  const q = new Quality(st);
  q.step(slow());
  q.step(slow());
  const q2 = new Quality(st);
  assert.equal(q2.noBlur, true);
  assert.equal(q2.scale, 0.85);
  q2.releaseBlur();
  assert.equal(new Quality(st).noBlur, false);
  q2.reset();
  const q3 = new Quality(st);
  assert.equal(q3.scale, 1);
  assert.equal(q3.noBlur, false);
  // 以前の版が保存した値 ("2,1": 軽量表示 2 段 + ブラー自動オフ)。軽量表示の段階は無視して、ブラーの自動オフだけ読む
  const legacy = new Quality(fakeStorage({ 'mzvc.lite.v1': '2,1', 'mzvc.autoScale.v1': '0.5' }));
  assert.equal(legacy.noBlur, true);
  assert.equal(legacy.scale, 0.5);
  // 範囲外・壊れた値は既定に戻る
  const bad = new Quality(fakeStorage({ 'mzvc.autoScale.v1': '0.1', 'mzvc.lite.v1': 'x' }));
  assert.equal(bad.scale, 1);
  assert.equal(bad.noBlur, false);
  // 保存できない・読めない storage でも動く
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  const qb = new Quality(broken);
  assert.equal(qb.step(slow()).kind, 'noBlur');
});

test('isStable30: 33ms 付近でそろっているときだけ true (重くて 45ms 前後にばらつく・60fps・データ不足は false)', () => {
  const steady = Array.from({ length: 120 }, (_, i) => 33.2 + (i % 3) * 0.4);
  assert.equal(isStable30(steady), true);
  const jitter = Array.from({ length: 120 }, (_, i) => 40 + (i % 7) * 9); // 40〜94ms
  assert.equal(isStable30(jitter), false);
  assert.equal(isStable30(Array.from({ length: 120 }, () => 16.7)), false);
  assert.equal(isStable30(steady.slice(0, 30)), false);
  const mixed = Array.from({ length: 120 }, (_, i) => (i % 2 ? 33.3 : 50));
  assert.equal(isStable30(mixed), false);
});
