import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, wrapAngle } from '../js/track.js';
import { Vehicle } from '../js/vehicle.js';
import { cameraMatrix, worldToScreen, viewRadiusMm, carGeometry } from '../js/camera.js';
import { simulateRubber } from '../js/marks.js';
import { defaults, sanitize, loadSettings, saveSettings, fitPxPerMm, SCHEMA, STORAGE_KEY } from '../js/settings.js';

test('設定: 既定値はすべて範囲内で、縮尺は画面の短辺に合わせる', () => {
  const d = defaults();
  for (const s of SCHEMA) assert.ok(d[s.key] >= s.min && d[s.key] <= s.max, s.key);
  assert.equal(d.carX, 0.5);
  assert.equal(d.carY, 0.6);
  assert.equal(d.showCar, false);
  assert.equal(d.pxPerMm, undefined);
  // 短辺 156mm: 縦横どちらの向きでも同じ、長辺には依存しない
  assert.ok(Math.abs(fitPxPerMm(810, 1080) - 5.19) < 0.01);
  assert.equal(fitPxPerMm(810, 1080), fitPxPerMm(1080, 810));
  assert.equal(fitPxPerMm(810, 1080), fitPxPerMm(810, 2000));
  assert.ok(Math.abs(fitPxPerMm(390, 844) - 2.5) < 0.01);
  assert.equal(fitPxPerMm(0, 0), 5.2);
});

test('設定: 不正値は範囲に収めるか既定に戻す', () => {
  const s = sanitize({ speed: 99999, maxDrift: -5, carX: 'x', showCar: 'yes', pxPerMm: 9, unknown: 1 });
  assert.equal(s.speed, 1600);
  assert.equal(s.maxDrift, 0);
  assert.equal(s.carX, 0.5);
  assert.equal(s.showCar, false);
  assert.equal(s.pxPerMm, undefined); // 縮尺は保存しない
  assert.equal(s.unknown, undefined);
  assert.deepEqual(sanitize(null), defaults());
});

test('設定: コース幅の既定は 119mm。旧既定 (90 / 108mm) のまま保存された値は移行する', () => {
  assert.equal(defaults().trackWidth, 119);
  assert.equal(sanitize({ trackWidth: 90 }).trackWidth, 119); // v1 で既定のまま
  assert.equal(sanitize({ version: 2, trackWidth: 108 }).trackWidth, 119); // v2 で既定のまま
  assert.equal(sanitize({ trackWidth: 100 }).trackWidth, 100); // 自分で変えた値は残す
  assert.equal(sanitize({ version: 3, trackWidth: 108 }).trackWidth, 108); // 新バージョンで 108 を選んだ場合は残す
  assert.equal(sanitize({ trackWidth: 999 }).trackWidth, 180);
});

test('設定: localStorage への保存と復元、壊れた JSON は既定値', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const d = defaults();
  d.speed = 800;
  d.showCar = true;
  assert.ok(saveSettings(storage, d));
  const r = loadSettings(storage);
  assert.equal(r.speed, 800);
  assert.equal(r.showCar, true);
  store.set(STORAGE_KEY, '{broken');
  assert.deepEqual(loadSettings(storage), defaults());
  const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  assert.deepEqual(loadSettings(bad), defaults());
  assert.equal(saveSettings(bad, d), false);
});

test('カメラ: 車両はアンカーに固定され、前方が画面の上になる', () => {
  for (const heading of [0, 1, -2.5, Math.PI, 7, -9]) {
    const cam = { px: 123, py: -45, heading, k: 5.2, ax: 372, ay: 680 };
    const c = worldToScreen(cam, cam.px, cam.py);
    assert.ok(Math.abs(c.x - 372) < 1e-9 && Math.abs(c.y - 680) < 1e-9);
    const f = worldToScreen(cam, cam.px + Math.cos(heading) * 100, cam.py + Math.sin(heading) * 100);
    assert.ok(Math.abs(f.x - 372) < 1e-9, `x=${f.x}`);
    assert.ok(Math.abs(f.y - (680 - 100 * 5.2)) < 1e-9, `y=${f.y}`);
  }
});

test('カメラ: 行列 (dpr 倍) と worldToScreen が一致、視野半径が四隅を覆う', () => {
  const cam = { px: 10, py: 20, heading: 0.7, k: 4, ax: 300, ay: 600 };
  const m = cameraMatrix(cam, 2);
  const p = worldToScreen(cam, 33, -8);
  assert.ok(Math.abs(m.a * 33 + m.c * -8 + m.e - 2 * p.x) < 1e-9);
  assert.ok(Math.abs(m.b * 33 + m.d * -8 + m.f - 2 * p.y) < 1e-9);
  const r = viewRadiusMm(cam, 600, 1000);
  assert.ok(r * cam.k >= Math.hypot(300, 600) - 1e-9);
});

test('カメラ: ドリフト中は路面が車体に対して斜めに流れる', () => {
  const track = new Track();
  const st = { ...defaults(), vibration: 0 };
  const v = new Vehicle(track);
  let found = false;
  for (let i = 0; i < 60 * 40 && !found; i++) {
    v.update(1 / 60, st);
    if (Math.abs(v.driftAngle) > (20 * Math.PI) / 180) {
      // 画面上の進行方向 (車体基準) は上から driftAngle だけ傾く。右コーナー(κ>0)→ 鼻が右 → 路面は左へ流れる
      const rel = wrapAngle(v.travelDirection - v.heading);
      assert.ok(Math.abs(rel + v.driftAngle) < 1e-9);
      found = true;
    }
  }
  assert.ok(found);
});

test('ラバーライン: 走行ライン (コースの近く) に沿って作られ、ドリフト 0° でも走行ラインが取れる', () => {
  const track = new Track();
  const rub = simulateRubber(track, defaults());
  assert.ok(rub.length > 500);
  for (let i = 0; i < rub.length; i += 40) {
    let best = Infinity;
    for (let j = 0; j < track.N; j += 4) best = Math.min(best, Math.hypot(rub[i] - track.x[j], rub[i + 1] - track.y[j]));
    assert.ok(best < 150, `distance=${best}`);
  }
  assert.ok(simulateRubber(track, { ...defaults(), maxDrift: 0 }).length > 500);
});

test('デバッグ表示の車輪: 車両の長さ・幅に比例し、車体の中に収まる', () => {
  const base = carGeometry(150, 70);
  assert.ok(Math.abs(base.wheelbase - 95) < 1e-9 && Math.abs(base.track - 55) < 1e-9);
  // 長さを 2 倍にするとホイールベースとタイヤの直径が 2 倍、幅は変わらない
  const longer = carGeometry(300, 70);
  assert.ok(Math.abs(longer.wheelbase - 190) < 1e-9 && Math.abs(longer.wheelH - 24) < 1e-9);
  assert.equal(longer.track, base.track);
  assert.equal(longer.wheelW, base.wheelW);
  // 幅を 2 倍にするとトレッドとタイヤの幅が 2 倍、長さ方向は変わらない
  const wider = carGeometry(150, 140);
  assert.ok(Math.abs(wider.track - 110) < 1e-9 && Math.abs(wider.wheelW - 12) < 1e-9);
  assert.equal(wider.wheelbase, base.wheelbase);
  // 設定の範囲全体で、タイヤが車体の外にはみ出さない
  for (const L of [100, 150, 220]) {
    for (const W of [50, 70, 100]) {
      const g = carGeometry(L, W);
      assert.ok(g.track / 2 + g.wheelW / 2 <= W / 2, `L=${L} W=${W} 幅方向`);
      assert.ok(g.wheelbase / 2 + g.wheelH / 2 <= L / 2, `L=${L} W=${W} 長さ方向`);
    }
  }
});

test('設定: コース全体の表示 (確認用) は、保存されていてもリロードで必ずオフに戻る', () => {
  assert.equal(defaults().overview, false);
  assert.equal(sanitize({ overview: true }).overview, false);
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const d = defaults();
  d.overview = true;
  d.speed = 700;
  assert.ok(saveSettings(storage, d));
  const r = loadSettings(storage);
  assert.equal(r.overview, false);
  assert.equal(r.speed, 700); // ほかの設定は復元される
});

test('設定: 診断表示 (処理時間の内訳) も保存されず、リロードで必ずオフに戻る', () => {
  assert.equal(defaults().perf, false);
  assert.equal(sanitize({ perf: true }).perf, false);
});

test('設定: 軽量表示は既定がなし (質感あり) で、手動で選べる。不正な値は既定に戻る', () => {
  assert.equal(defaults().lite, '0');
  assert.equal(sanitize({ lite: '1' }).lite, '1');
  assert.equal(sanitize({ lite: '2' }).lite, '2');
  assert.equal(sanitize({ lite: '9' }).lite, '0');
  assert.equal(sanitize({ lite: 1 }).lite, '0');
});
