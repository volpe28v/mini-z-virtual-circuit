import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, wrapAngle } from '../js/track.js';
import { Vehicle } from '../js/vehicle.js';
import { defaults, sanitize } from '../js/settings.js';

const DEG = 180 / Math.PI;
const touge = new Track('touge');

// 曲がっている区間ごとの、曲がる角度 (°)
function turns(t) {
  let start = 0;
  while (Math.abs(t.kappa[start]) > 1 / 1500) start++;
  const out = [];
  let cur = null;
  for (let c = 0; c < t.N; c++) {
    const k = t.kappa[(start + c) % t.N];
    if (Math.abs(k) > 1 / 320) cur = (cur ?? 0) + k * t.ds;
    else if (cur !== null) {
      out.push(cur * DEG);
      cur = null;
    }
  }
  return out;
}

test('峠: 閉ループで 1 周 360°、全長 9〜13m、継ぎ目で飛ばない', () => {
  assert.ok(Math.abs(Math.abs(touge.totalTurn) * DEG - 360) < 1, `${touge.totalTurn * DEG}`);
  assert.ok(touge.length > 9000 && touge.length < 13000, `${touge.length}`);
  const a = touge.at(touge.length - 1);
  const b = touge.at(touge.length + 1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 3);
  assert.ok(Math.abs(wrapAngle(a.theta - b.theta)) < 0.05);
});

test('峠: 5 連続のヘアピンが 右・左・右・左・右 と続く', () => {
  const hair = turns(touge).filter((v) => Math.abs(v) > 120);
  assert.equal(hair.length, 5, `${turns(touge).map((v) => v.toFixed(0))}`);
  assert.equal(hair.map((v) => (v > 0 ? 'R' : 'L')).join(''), 'RLRLR');
});

test('峠: 道どうしは 360mm 以上離れ、最小半径は 180mm 以上', () => {
  let minD = Infinity;
  for (let i = 0; i < touge.N; i += 3) {
    for (let j = i + 1; j < touge.N; j += 3) {
      const arc = Math.min(j - i, touge.N - (j - i)) * touge.ds;
      if (arc < 900) continue;
      minD = Math.min(minD, Math.hypot(touge.x[i] - touge.x[j], touge.y[i] - touge.y[j]));
    }
  }
  assert.ok(minD > 360, `minD=${minD}`);
  let minR = Infinity;
  for (let i = 0; i < touge.N; i++) minR = Math.min(minR, 1 / Math.max(1e-9, Math.abs(touge.kappa[i])));
  assert.ok(minR > 180, `minR=${minR}`);
});

test('峠: 側溝は 5 つのヘアピンの内側にあり、周回の継ぎ目をまたがない', () => {
  assert.equal(touge.gutters.length, 5);
  for (const g of touge.gutters) {
    assert.ok(g.i0 < g.i1);
    assert.equal(Math.sign(touge.kappa[Math.round((g.i0 + g.i1) / 2)]), g.side);
  }
});

test('峠: 3 周走れて、コーナーでは内側へ車体を向ける。設定で選べる', () => {
  const st = defaults();
  const v = new Vehicle(touge);
  v.reset(0);
  let agree = 0;
  let total = 0;
  while (v.progress < 3 * touge.length) {
    v.update(1 / 60, st);
    assert.ok(Number.isFinite(v.position.x) && Number.isFinite(v.heading));
    const k = touge.kappaAt(v.progress);
    if (Math.abs(k) > 1 / 250 && Math.abs(v.driftAngle) * DEG > 8) {
      total++;
      if (Math.sign(v.driftAngle) === Math.sign(k)) agree++;
    }
  }
  assert.ok(total > 100 && agree / total > 0.85, `${agree}/${total}`);
  assert.equal(sanitize({ course: 'touge' }).course, 'touge');
});
