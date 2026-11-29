import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../js/track.js';
import { Vehicle } from '../js/vehicle.js';
import { defaults } from '../js/settings.js';

const DEG = 180 / Math.PI;
const track = new Track();

// 1.5 周走って、ドリフト中 (角度が最大の半分以上) のフレームの wobble (°) を集める
function collect(vibration, extra = {}) {
  const st = { ...defaults(), vibration, ...extra };
  const v = new Vehicle(track);
  const dt = 1 / 60;
  const drifting = [];
  const other = [];
  while (v.progress < 1.5 * track.length) {
    v.update(dt, st);
    const slide = Math.abs(v.driftAngle) * DEG >= st.maxDrift * 0.5;
    (slide ? drifting : other).push(v.wobble * DEG);
  }
  return { drifting, other, v };
}

test('振動: 0 なら車体の向きは進行方向 + ドリフト角のまま', () => {
  const { v, drifting } = collect(0);
  assert.ok(drifting.every((w) => w === 0));
  assert.equal(v.heading, v.travelDirection + v.driftAngle + v.wobble);
});

test('振動: ドリフト中だけ細かく振れ、振れ幅は 設定 × 約 0.8° 以内', () => {
  const { drifting, other } = collect(1);
  const peak = Math.max(...drifting.map(Math.abs));
  assert.ok(peak > 0.3 && peak <= 0.85, `ドリフト中の最大の振れ ${peak}`);
  const mean = (xs) => xs.reduce((t, x) => t + Math.abs(x), 0) / xs.length;
  assert.ok(mean(other) < mean(drifting) * 0.7, `ドリフトしていない所の平均 ${mean(other)} は、ドリフト中 ${mean(drifting)} より小さい`);
  // 向きが何度も入れ替わる (細かい振動): 1 秒あたり 3 回以上 (ゆっくりすぎない)、10 回以下 (処理落ちに見えるほど細かくない) 正負が変わる
  let flips = 0;
  for (let i = 1; i < drifting.length; i++) if (drifting[i] * drifting[i - 1] < 0) flips++;
  assert.ok(flips / (drifting.length / 60) > 3 && flips / (drifting.length / 60) < 10, `1 秒あたりの入れ替わり ${flips / (drifting.length / 60)}`);
});

test('振動: 設定に比例し、停止中・空中 (ジャンプ) では出ない', () => {
  const a = Math.max(...collect(1).drifting.map(Math.abs));
  const b = Math.max(...collect(2).drifting.map(Math.abs));
  assert.ok(b > a * 1.6 && b < a * 2.2, `1 → ${a}, 2 → ${b}`);
  const v = new Vehicle(track);
  v.update(1, { ...defaults(), vibration: 2, speed: 0 });
  assert.ok(Math.abs(v.wobble) < 1e-6);
});

test('振動: ラバーラインの基準走行には入らない (どの設定でも同じ)', async () => {
  const { simulateRubber } = await import('../js/marks.js');
  const a = simulateRubber(track, { ...defaults(), vibration: 0 });
  const b = simulateRubber(track, { ...defaults(), vibration: 2 });
  assert.deepEqual(a, b);
});
