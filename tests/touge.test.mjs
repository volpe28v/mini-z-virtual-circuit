import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, wrapAngle } from '../js/track.js';
import { Vehicle } from '../js/vehicle.js';
import { defaults, sanitize } from '../js/settings.js';
import { SmokeSystem } from '../js/smoke.js';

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

// 2 周目以降を走らせて、区間ごとの溝の状況を集める
function gutterRun(patch = {}, laps = 3) {
  const st = { ...defaults(), ...patch };
  const v = new Vehicle(touge);
  v.reset(0);
  const hit = new Map(); // gutterKey → 入った最初の位置 (区間内の割合)
  let any = 0;
  let zone = 0; // 2 周目以降の、区間内のステップ数
  let inZone = 0;
  let maxOff = 0;
  while (v.progress < laps * touge.length) {
    v.update(1 / 120, st);
    maxOff = Math.max(maxOff, Math.abs(v.offset));
    const at = v.progress % touge.length;
    if (v.progress >= touge.length && touge.gutters.some((g) => at >= g.s0 && at < g.s1)) {
      zone++;
      if (v.inGutter) inZone++;
    }
    if (!v.inGutter) continue;
    any++;
    if (!hit.has(v.gutterKey)) {
      const g = touge.gutters[v.gutterKey % touge.gutters.length];
      hit.set(v.gutterKey, ((v.progress % touge.length) - g.s0) / (g.s1 - g.s0));
    }
  }
  return { hit, any, maxOff, share: inZone / zone };
}
const inLaterLaps = (hit) => [...hit.keys()].filter((k) => k >= 5);

test('溝落とし: 5 区間すべてで、区間の入口ですぐ内側の前輪が溝に入り、ほとんどの間とどまる', () => {
  const { hit, share } = gutterRun();
  assert.equal(inLaterLaps(hit).length, 10, `${[...hit.keys()]}`);
  for (const k of inLaterLaps(hit)) assert.ok(hit.get(k) < 0.08, `区間 ${k % 5}: ${hit.get(k).toFixed(2)}`);
  assert.ok(share > 0.87, `溝にいる割合 ${share.toFixed(2)}`);
});

test('溝落とし: ドリフト角が違っても溝に入る', () => {
  for (const maxDrift of [0, 20, 50]) {
    const { hit } = gutterRun({ maxDrift });
    assert.equal(inLaterLaps(hit).length, 10, `maxDrift=${maxDrift}: ${[...hit.keys()]}`);
  }
});

test('溝落とし: OFF なら入らない。コース幅や車の大きさが端でも、横位置は道幅の上限を超えない', () => {
  assert.equal(gutterRun({ gutter: false }).any, 0);
  for (const patch of [{ trackWidth: 60 }, { trackWidth: 180 }, { carLength: 220, carWidth: 100 }, { carLength: 100, carWidth: 50 }, { maxDrift: 60 }]) {
    const { maxOff } = gutterRun(patch, 2);
    const W = patch.trackWidth ?? defaults().trackWidth;
    assert.ok(maxOff <= 0.38 * W, `${JSON.stringify(patch)}: ${maxOff.toFixed(1)}`);
  }
});

test('溝落とし: 側溝の無いコースでは何も起きない', () => {
  const ridge = new Track('ridge');
  const v = new Vehicle(ridge);
  while (v.progress < 2 * ridge.length) {
    v.update(1 / 60, defaults());
    assert.equal(v.inGutter, false);
    assert.equal(v.gutterW, 0);
  }
});

test('溝落とし: 入っている間は火花が出て、煙の設定が 0 でも出る', () => {
  const st = { ...defaults(), smoke: 0 };
  const v = new Vehicle(touge);
  v.reset(0);
  const s = new SmokeSystem();
  while (!v.inGutter && v.progress < touge.length) v.update(1 / 120, st);
  assert.equal(s.sparkCount, 0);
  for (let i = 0; i < 12; i++) s.update(1 / 120, v, st);
  assert.ok(s.sparkCount > 5, `${s.sparkCount}`);
});
