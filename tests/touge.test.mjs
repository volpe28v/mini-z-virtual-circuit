import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, TOUGE, wrapAngle } from '../js/track.js';
import { Vehicle } from '../js/vehicle.js';
import { defaults, sanitize } from '../js/settings.js';
import { SmokeSystem } from '../js/smoke.js';
import { MangaFx } from '../js/manga-fx.js';
import { inkNoise } from '../js/render/manga.js';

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

test('峠: 閉ループで 1 周 360°、全長 13〜17m、継ぎ目で位置と向きが飛ばない', () => {
  assert.ok(Math.abs(Math.abs(touge.totalTurn) * DEG - 360) < 1, `${touge.totalTurn * DEG}`);
  assert.ok(touge.length > 13000 && touge.length < 17000, `${touge.length}`);
  const a = touge.at(touge.length - 1);
  const b = touge.at(touge.length + 1);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 3);
  assert.ok(Math.abs(wrapAngle(a.theta - b.theta)) < 0.05);
  assert.ok(TOUGE.fitted.every((v) => v > 200), `閉じるための直線 ${TOUGE.fitted}`);
});

test('峠: 区間が順に並び、周回の継ぎ目をまたがない', () => {
  const names = ['start', 'sweeper', 'bridge', 'ess', 'tunnel', 'jump', 'approach', 'hairpin1', 'leg1', 'hairpin2', 'leg2', 'hairpin3', 'leg3', 'narrow', 'climb'];
  assert.deepEqual(touge.zones.map((z) => z.name), names);
  touge.zones.forEach((z, i) => {
    assert.ok(z.s0 < z.s1, z.name);
    if (i) assert.ok(z.s0 >= touge.zones[i - 1].s1 - 8, z.name);
    assert.equal(touge.zoneAt((z.s0 + z.s1) / 2).name, z.name);
  });
  assert.equal(touge.tunnels.length, 1);
  assert.equal(touge.bridges.length, 1);
  assert.equal(touge.jumps.length, 1);
});

test('峠: 3 連ヘアピンは右左が交互で、半径が互いに違う', () => {
  const radius = ['hairpin1', 'hairpin2', 'hairpin3'].map((n) => {
    const z = touge.zones.find((q) => q.name === n);
    const k = touge.kappaAt((z.s0 + z.s1) / 2);
    return { r: 1 / Math.abs(k), side: Math.sign(k) };
  });
  assert.deepEqual(radius.map((h) => h.side), [-1, 1, -1]);
  const rs = radius.map((h) => h.r).sort((a, b) => a - b);
  assert.ok(rs[1] - rs[0] > 10 && rs[2] - rs[1] > 30, `${rs.map((v) => v.toFixed(0))}`);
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

test('峠: 狭い区間は道幅が 80% で、なめらかに変わる。ほかのコースはすべて 100%', () => {
  const z = touge.zones.find((q) => q.name === 'narrow');
  assert.equal(touge.widthAt((z.s0 + z.s1) / 2), 0.8);
  assert.equal(touge.widthAt(0), 1);
  for (let i = 0; i < touge.N; i++) assert.ok(Math.abs(touge.widthScale[(i + 1) % touge.N] - touge.widthScale[i]) < 0.01);
  for (const id of ['ridge', 'garage', 'ddlabo']) assert.ok(new Track(id).widthScale.every((v) => v === 1), id);
});

test('峠: 狭い区間では、車の横位置が狭い道幅の内側に収まる', () => {
  const z = touge.zones.find((q) => q.name === 'narrow');
  const st = { ...defaults(), wander: 2 };
  const v = new Vehicle(touge);
  v.reset(0);
  let max = 0;
  while (v.progress < 6 * touge.length) {
    v.update(1 / 60, st);
    const s = v.progress % touge.length;
    if (s > z.s0 + 100 && s < z.s1) max = Math.max(max, Math.abs(v.offset));
  }
  assert.ok(max <= 0.36 * 0.8 * st.trackWidth + 1, `${max.toFixed(1)}`);
});

test('峠: 側溝は 3 つのヘアピンの内側にある', () => {
  assert.equal(touge.gutters.length, 3);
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
const inLaterLaps = (hit) => [...hit.keys()].filter((k) => k >= touge.gutters.length);

test('溝落とし: 3 区間すべてで、区間の入口ですぐ内側の前輪が溝に入り、ほとんどの間とどまる', () => {
  const { hit, share } = gutterRun();
  assert.equal(inLaterLaps(hit).length, 6, `${[...hit.keys()]}`);
  for (const k of inLaterLaps(hit)) assert.ok(hit.get(k) < 0.08, `区間 ${k % 3}: ${hit.get(k).toFixed(2)}`);
  assert.ok(share > 0.87, `溝にいる割合 ${share.toFixed(2)}`);
});

test('溝落とし: ドリフト角が違っても溝に入る', () => {
  for (const maxDrift of [0, 20, 50]) {
    const { hit } = gutterRun({ maxDrift });
    assert.equal(inLaterLaps(hit).length, 6, `maxDrift=${maxDrift}: ${[...hit.keys()]}`);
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

// 演出の入力を手で作る
const car = (patch = {}) => ({ position: { x: 0, y: 0 }, velocity: { x: 300, y: 0 }, heading: 0, driftAngle: 0, speed: 300, inGutter: false, gutterSide: 1, gutterKey: -1, ...patch });
const run = (fx, sec, veh, st = defaults()) => {
  for (let t = 0; t < sec - 1e-9; t += 1 / 60) fx.update(1 / 60, veh, st);
};
const kinds = (fx) => fx.words.map((w) => w.kind);

test('演出: 深いドリフトが 0.3 秒続くと叫び声、1.5 秒は次を出さない', () => {
  const fx = new MangaFx();
  const deep = car({ driftAngle: 30 / DEG });
  run(fx, 0.25, deep);
  assert.equal(fx.words.length, 0);
  run(fx, 0.15, deep);
  assert.deepEqual(kinds(fx), ['scream']);
  run(fx, 1.0, deep);
  assert.equal(fx.words.length, 1);
});

test('演出: 溝は区間ごとに 1 回だけ。出たり入ったりしても増えない', () => {
  const fx = new MangaFx();
  for (let i = 0; i < 10; i++) run(fx, 1 / 60, car({ inGutter: i % 2 === 0, gutterKey: 3 }));
  assert.deepEqual(kinds(fx), ['clunk']);
  assert.ok(fx.focus > 0 && fx.panel);
});

test('演出: ヘアピンが続いてもコマは 8 秒に 1 回。擬音は最大 3 個', () => {
  const fx = new MangaFx();
  let panels = 0;
  let prev = null;
  for (let k = 0; k < 5; k++) {
    const veh = car({ inGutter: true, gutterKey: k });
    for (let i = 0; i < 90; i++) {
      fx.update(1 / 60, veh, defaults());
      if (fx.panel && fx.panel !== prev) {
        panels++;
        prev = fx.panel;
      }
    }
  }
  assert.equal(panels, 1);
  for (let k = 10; k < 20; k++) fx.update(1 / 60, car({ inGutter: true, gutterKey: k }), defaults());
  assert.equal(fx.words.length, 3);
});

test('演出: まっすぐ速いときはスピード線。集中線の間と曲がっている間は消える', () => {
  const fx = new MangaFx();
  const fast = car({ speed: 600 });
  run(fx, 0.3, fast);
  assert.equal(fx.speed, 1);
  run(fx, 0.3, car({ speed: 600, driftAngle: 15 / DEG }));
  assert.equal(fx.speed, 0);
  run(fx, 0.3, fast);
  run(fx, 0.3, car({ speed: 600, inGutter: true, gutterKey: 1 }));
  assert.equal(fx.speed, 0);
});

test('演出: OFF にすると出ていた物も消える', () => {
  const fx = new MangaFx();
  run(fx, 0.2, car({ inGutter: true, gutterKey: 1 }));
  run(fx, 0.1, car(), { ...defaults(), mangaFx: false });
  assert.equal(fx.words.length, 0);
  assert.equal(fx.panel, null);
  assert.equal(fx.focus, 0);
});

test('演出: 実走行で、3 つのヘアピンの擬音が出て、擬音は車体の幅の外に出る', () => {
  const st = defaults();
  const v = new Vehicle(touge);
  v.reset(0);
  const fx = new MangaFx();
  const seen = new Set();
  while (v.progress < touge.length) {
    v.update(1 / 60, st);
    fx.update(1 / 60, v, st);
    for (const w of fx.words) {
      if (w.age > 0) continue;
      seen.add(w);
      assert.ok(Math.hypot(w.x - v.position.x, w.y - v.position.y) > st.carWidth / 2);
    }
  }
  assert.ok([...seen].filter((w) => w.kind === 'clunk').length === 3);
  assert.ok([...seen].some((w) => w.kind === 'scream'));
});

test('手描きの線の震え: なめらかで、周期で元に戻る (周回の継ぎ目で線が切れない)', () => {
  for (let x = 0; x < 20; x += 0.05) {
    const v = inkNoise(x, 20, 3);
    assert.ok(Math.abs(v) <= 1);
    assert.ok(Math.abs(inkNoise(x + 0.01, 20, 3) - v) < 0.05);
    assert.ok(Math.abs(inkNoise(x + 20, 20, 3) - v) < 1e-9);
  }
  assert.ok(Math.abs(inkNoise(19.999, 20, 3) - inkNoise(0, 20, 3)) < 0.01);
});

// 区間の演出: 区間と状態を手で作る
const zoned = (name, patch = {}) => car({ progress: 100, air: 0, landings: 0, track: { length: 1000, zoneAt: () => ({ name }) }, ...patch });
const step = (fx, veh) => fx.update(1 / 60, veh, defaults());

test('演出: 橋に入った擬音は周ごとに 1 回。境目を行き来しても増えない', () => {
  const fx = new MangaFx();
  for (let i = 0; i < 10; i++) step(fx, zoned(i % 2 ? 'bridge' : 'sweeper'));
  assert.deepEqual(kinds(fx), ['wind']);
  step(fx, zoned('bridge', { progress: 1100 }));
  assert.deepEqual(kinds(fx), ['wind', 'wind']);
});

test('演出: S 字の振り返しは 10° を超えて反転したときだけ、1 回の通過で 2 回まで', () => {
  const fx = new MangaFx();
  for (let i = 0; i < 20; i++) step(fx, zoned('ess', { driftAngle: ((i % 2 ? 4 : -4) / DEG) }));
  assert.equal(fx.words.length, 0);
  for (let i = 0; i < 20; i++) step(fx, zoned('ess', { driftAngle: ((i % 2 ? 15 : -15) / DEG) }));
  assert.deepEqual(kinds(fx), ['flick', 'flick']);
  assert.equal(fx.panel.type, 'steer');
});

test('演出: 踏み切りで 1 回、着地で 1 回。着地は集中線とサスペンションのコマ', () => {
  const fx = new MangaFx();
  step(fx, zoned('jump'));
  for (let i = 0; i < 10; i++) step(fx, zoned('jump', { air: 0.5 }));
  assert.deepEqual(kinds(fx), ['fly']);
  step(fx, zoned('jump', { landings: 1 }));
  step(fx, zoned('jump', { landings: 1 }));
  assert.deepEqual(kinds(fx), ['fly', 'land']);
  assert.ok(fx.focus > 0);
  assert.equal(fx.panel.type, 'suspension');
});

test('演出: 実走行の 1 周で、区間の擬音がすべて出る。ジャンプ 0 なら踏み切りと着地は出ない', () => {
  const lapKinds = (patch) => {
    const st = { ...defaults(), ...patch };
    const v = new Vehicle(touge);
    v.reset(0);
    const fx = new MangaFx();
    const seen = new Set();
    while (v.progress < touge.length) {
      v.update(1 / 60, st);
      fx.update(1 / 60, v, st);
      for (const w of fx.words) seen.add(w.kind);
    }
    return seen;
  };
  const all = lapKinds({});
  for (const k of ['scream', 'clunk', 'wind', 'echo', 'narrow', 'flick', 'fly', 'land']) assert.ok(all.has(k), `${k}: ${[...all]}`);
  const flat = lapKinds({ jump: 0 });
  assert.ok(!flat.has('fly') && !flat.has('land') && flat.has('wind'));
});
