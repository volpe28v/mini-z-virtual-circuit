// エントリ: 設定の読み込み、描画ループ、リサイズ、可視性復帰、Wake Lock、Service Worker。
import { loadSettings, saveSettings, defaults, sanitize, fitPxPerMm } from './settings.js';
import { Track } from './track.js';
import { Vehicle } from './vehicle.js';
import { makeAllTextures } from './textures.js';
import { Renderer } from './renderer.js';
import { SmokeSystem } from './smoke.js';
import { Weather } from './weather.js';
import { TimeOfDay } from './daylight.js';
import { SkidMarks } from './skids.js';
import { createUI } from './ui.js';

const params = new URLSearchParams(location.search);
const overviewParamPerf = params.has('perf');
// 診断 (?off=light,rain,...): 効果を 1 つずつ切る。名前: blur, light, rain, wet, smoke, spark, tunnel, bridge, beach, skid, rubber。? だけ付けて数える用に ?perf と併せて使う
const offSet = new Set((params.get('off') || '').split(',').map((v) => v.trim()).filter(Boolean));
const overviewParam = params.has('overview'); // コース全体の俯瞰 (確認用。設定の「コース全体を表示」でも切り替えられる)

let storage = null;
try {
  storage = window.localStorage;
} catch {
  storage = null; // Cookie 無効などでアクセスできない場合
}
const settings = loadSettings(storage);

const canvas = document.getElementById('scene');
let track = new Track(settings.course);
const vehicle = new Vehicle(track);
vehicle.lapVariation = true; // 周ごとに軌跡がわずかにずれる (タイヤ痕が 1 本に重ならない)
const textures = makeAllTextures();
const renderer = new Renderer(canvas, track, textures);
const smoke = new SmokeSystem();
renderer.smoke = smoke;
// 実行時の設定: 保存する設定 (settings) に、いまの天候 (wet・rain) だけを重ねたもの。保存の対象にはしない
const weather = new Weather();
const timeOfDay = new TimeOfDay();
const live = Object.create(settings);
live.dark = 0;
live.warm = 0;
live.wet = settings.wet;
live.rain = settings.wet;
let skids = new SkidMarks(track.length);
renderer.skids = skids;

// コースの切り替え: 新しいコースで走り直す (車・タイヤ痕・煙をリセットし、ワールドを作り直す)
function applyCourse() {
  track = new Track(settings.course);
  vehicle.track = track;
  vehicle.reset();
  skids = new SkidMarks(track.length);
  renderer.skids = skids;
  renderer.setTrack(track);
  renderer.buildWorld(settings);
  smoke.reset();
  if (window.__mzvc) Object.assign(window.__mzvc, { track, skids });
}

// ---- 保存・再構築 (デバウンス) ----
let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSettings(storage, settings), 200);
}
let rebuildTimer = 0;
function scheduleRebuild() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => renderer.buildWorld(settings), 150);
}
// ラバーライン (走行ラインの黒ずみ) の作り直しが必要な設定。タイヤ痕は走行中に記録するので対象外
const REBUILD_KEYS = new Set(['speed', 'maxDrift', 'driftStrength', 'feint', 'carry', 'wander', 'trackWidth']);

function applyBrightness() {
  canvas.style.filter = settings.brightness === 1 ? '' : `brightness(${settings.brightness})`;
}

// 解像度の自動調整: フレームレートが落ちたら描画解像度を段階的に下げる (保存して次回も使う)
const AUTO_KEY = 'mzvc.autoScale.v1';
const AUTO_MIN = 0.4;
let autoScale = 1;
try {
  const v = Number(storage && storage.getItem(AUTO_KEY));
  if (v >= AUTO_MIN && v <= 1) autoScale = v;
} catch {
  /* 読めなくても既定 (1) で続ける */
}
// 画質の自動調整 (解像度のほかに、まずモーションブラーを切り、解像度が下限になっても重ければ「軽量表示」にする。保存して次回も使う)
//   軽量表示 1: 地面・路面・砂利のパターン (回転する全画面塗り。重い) を単色にする / 2: さらに夜の光のグラデーションを単色にする
const LITE_KEY = 'mzvc.lite.v1';
let liteLevel = 0;
let autoNoBlur = false;
try {
  const [l, b] = String((storage && storage.getItem(LITE_KEY)) || '0,0').split(',');
  liteLevel = Math.min(2, Math.max(0, Number(l) | 0));
  autoNoBlur = b === '1';
} catch {
  /* 読めなくても既定で続ける */
}
renderer.lite = liteLevel;
renderer.noBlur = autoNoBlur;
function saveLite() {
  try {
    if (storage) storage.setItem(LITE_KEY, `${liteLevel},${autoNoBlur ? 1 : 0}`);
  } catch {
    /* 保存できなくても動作は続ける */
  }
}
function saveAutoScale() {
  try {
    if (storage) storage.setItem(AUTO_KEY, String(autoScale));
  } catch {
    /* 保存できなくても動作は続ける */
  }
}
let autoHoldUntil = 0; // この時刻までは判定しない (起動直後・変更直後・復帰直後)

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = settings.renderScale * (settings.autoRes ? autoScale : 1);
  renderer.resize(w, h, window.devicePixelRatio || 1, scale);
  autoHoldUntil = performance.now() + 2000;
}

const ui = createUI(settings, {
  onChange(key) {
    if (key === 'course') applyCourse();
    else if (REBUILD_KEYS.has(key)) scheduleRebuild();
    if (key === 'brightness') applyBrightness();
    if (key === 'renderScale' || key === 'autoRes') resize();
    if (key === 'motionBlur' && autoNoBlur) {
      autoNoBlur = false; // ブラーの値を自分で変えたら、自動で切った状態を解く
      renderer.noBlur = false;
      saveLite();
    }
    if (key === 'playing') {
      if (settings.playing) acquireWakeLock();
      last = performance.now();
    }
    scheduleSave();
  },
  onReset() {
    const d = defaults();
    Object.assign(settings, d);
    if (track.course.id !== settings.course) applyCourse();
    autoScale = 1;
    saveAutoScale();
    liteLevel = 0;
    autoNoBlur = false;
    renderer.lite = 0;
    renderer.noBlur = false;
    saveLite();
    applyBrightness();
    resize();
    scheduleRebuild();
    scheduleSave();
  },
  onSave() {
    saveSettings(storage, settings);
  },
});

resize();
renderer.buildWorld(settings);
applyBrightness();
document.getElementById('loading').classList.add('done');

let rTimer = 0;
function onResize() {
  clearTimeout(rTimer);
  rTimer = setTimeout(resize, 60);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);

// ---- 描画ループ ----
let last = performance.now();
let frames = 0;
let fpsAt = last;
let fps = 0;
const cam = { px: 0, py: 0, heading: 0, k: 1, ax: 0, ay: 0 };

// ---- 診断表示 (?perf、または設定の「診断」): 1 フレームの処理時間の内訳を、画面の左下に出す ----
const perfEl = document.createElement('pre');
perfEl.id = 'perf';
perfEl.hidden = true;
document.body.appendChild(perfEl);
const perfStages = {}; // 描画の段階ごとの合計 (ms)。renderer が足していく
let perfUpd = 0; // 更新 (車・煙・タイヤ痕) の合計 (ms)
let perfRen = 0; // 描画 (JS が canvas に命令を出す時間) の合計 (ms)
let perfFrames = 0;
let perfAt = performance.now();
const perfOn = () => overviewParamPerf || settings.perf;

const frameDts = []; // 直近のフレーム間隔 (ms)。画面の更新が 30Hz に制限されている端末 (低電力モードなど) を見分ける
function frame(now) {
  requestAnimationFrame(frame);
  frameDts.push(now - last);
  if (frameDts.length > 150) frameDts.shift();
  const perf = perfOn();
  renderer.perf = perf ? perfStages : null;
  renderer.perfSync = params.get('perf') === 'sync';
  renderer.off = offSet.size ? offSet : null;
  const tA = perf ? performance.now() : 0;
  let dt = (now - last) / 1000;
  last = now;
  if (!(dt > 0)) dt = 0;
  if (dt > 0.05) dt = 0.05; // タブ切り替え後などの大きな飛びを防ぐ
  const indoor = !!track.course.indoor;
  if (settings.autoTime) {
    if (settings.playing) timeOfDay.update(dt);
    live.dark = timeOfDay.dark;
    live.warm = timeOfDay.warm;
  } else {
    live.dark = settings.night;
    live.warm = 0;
  }
  if (settings.autoWeather) {
    if (settings.playing) weather.update(dt);
    live.wet = weather.wet;
    live.rain = weather.rain;
  } else {
    live.wet = settings.wet;
    live.rain = settings.wet;
  }
  // 屋内 (地下駐車場) は、天候も時間帯も関係ない。薄暗い固定の明かりで、路面は乾いている
  live.indoor = indoor;
  if (track.course.studio) {
    // 屋内の明るいマット (ドリフトトラック): 天候も時間帯も無く、昼の明るさで路面は乾いている
    live.dark = 0;
    live.warm = 0;
    live.wet = 0;
    live.rain = 0;
  } else if (indoor) {
    live.dark = 0.74;
    live.warm = 0;
    live.wet = 0;
    live.rain = 0;
  }
  if (settings.playing) {
    vehicle.update(dt, live, (v) => skids.update(v, live)); // タイヤ痕は固定ステップごとに記録
    smoke.update(dt, vehicle, live);
  }

  const tB = perf ? performance.now() : 0;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const overview = overviewParam || settings.overview;
  if (overview) {
    const b = track.bounds();
    cam.px = (b.minX + b.maxX) / 2;
    cam.py = (b.minY + b.maxY) / 2;
    cam.heading = -Math.PI / 2;
    cam.k = Math.min(w / (b.maxX - b.minX + 400), h / (b.maxY - b.minY + 400));
    cam.ax = w / 2;
    cam.ay = h / 2;
  } else {
    cam.px = vehicle.position.x;
    cam.py = vehicle.position.y;
    cam.heading = vehicle.heading;
    // ジャンプ: 浮くと路面が遠のき (最大 9%)、着地の瞬間に少し沈んで戻る
    const jumpAmp = Math.min(1.5, Math.max(0, settings.jump));
    const bounce = vehicle.landT < 0.3 ? Math.sin((Math.PI * vehicle.landT) / 0.3) : 0;
    cam.k = fitPxPerMm(w, h) * settings.courseScale * (1 - 0.09 * jumpAmp * vehicle.air + 0.03 * jumpAmp * bounce);
    cam.ax = w * settings.carX;
    cam.ay = h * settings.carY;
  }
  renderer.render(cam, live, vehicle, overview);
  if (perf) {
    const tC = performance.now();
    perfUpd += tB - tA;
    perfRen += tC - tB;
    perfFrames++;
    if (tC - perfAt >= 500) {
      const n = perfFrames;
      const fpsNow = (n * 1000) / (tC - perfAt);
      const rows = Object.entries(perfStages)
        .map(([k, v]) => [k, v / n])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([k, v]) => `${k.padEnd(8, '　')} ${v.toFixed(2)} ms`);
      const sc = (settings.renderScale * (settings.autoRes ? autoScale : 1)).toFixed(2);
      perfEl.textContent = [
        `${fpsNow.toFixed(1)} fps (間隔 ${(1000 / fpsNow).toFixed(1)} ms) · ${track.course.id}`,
        `JS: 更新 ${(perfUpd / n).toFixed(2)} + 描画 ${(perfRen / n).toFixed(2)} = ${((perfUpd + perfRen) / n).toFixed(2)} ms`,
        ...rows,
        `頂点 ${renderer.stats ? renderer.stats.vertices : '-'} · 煙 ${smoke.count} · 火花 ${smoke.sparkCount}`,
        `DPR ${window.devicePixelRatio || 1} · 解像度 ×${sc} · ブラー ${autoNoBlur ? '自動オフ' : settings.motionBlur} · 軽量 ${liteLevel}${offSet.size ? ` · 切: ${[...offSet].join(',')}` : ''}`,
      ].join('\n');
      perfEl.hidden = false;
      for (const k of Object.keys(perfStages)) delete perfStages[k];
      perfUpd = perfRen = 0;
      perfFrames = 0;
      perfAt = tC;
    }
  } else if (!perfEl.hidden) {
    perfEl.hidden = true;
  }

  frames++;
  if (now - fpsAt >= 1000) {
    fps = (frames * 1000) / (now - fpsAt);
    frames = 0;
    fpsAt = now;
    // 30fps 付近で安定している (間隔のばらつきが小さい) ときは、画面の更新が 30Hz に制限された端末かもしれないので、これ以上は下げない
    let stable30 = false;
    if (frameDts.length >= 60) {
      const a = [...frameDts].sort((x, y) => x - y);
      const p10 = a[Math.floor(a.length * 0.1)];
      const p90 = a[Math.floor(a.length * 0.9)];
      stable30 = p10 > 29 && p10 < 38 && p90 / p10 < 1.25;
    }
    if (settings.autoRes && settings.playing && now > autoHoldUntil && fps < 50 && !stable30) {
      if (settings.motionBlur > 0.01 && !autoNoBlur) {
        autoNoBlur = true; // 1 段目: モーションブラー (全画面の複写) を切る
        renderer.noBlur = true;
        saveLite();
        autoHoldUntil = now + 2500;
      } else if (autoScale > AUTO_MIN) {
        autoScale = Math.max(AUTO_MIN, Math.round(autoScale * 85) / 100);
        saveAutoScale();
        resize();
      } else if (liteLevel < 2 && fps < 40) {
        liteLevel++; // 解像度が下限でも 40fps に届かない: 軽量表示 (見た目が単純になる) を 1 段ずつ上げる
        renderer.lite = liteLevel;
        saveLite();
        autoHoldUntil = now + 2500;
      }
    }
    const lap = Math.floor(vehicle.progress / track.length) + 1;
    ui.setStatus(
      `${fps.toFixed(0)} fps · ${indoor ? '屋内' : `${settings.autoTime ? timeOfDay.label : '時間帯手動'} · ${settings.autoWeather ? weather.label : '天候手動'}`} (濡れ ${live.wet.toFixed(2)}) · 周回 ${lap} · 速度 ${vehicle.speed.toFixed(0)} mm/s · ドリフト ${((vehicle.driftAngle * 180) / Math.PI).toFixed(0)}° · ${fitPxPerMm(w, h).toFixed(2)} px/mm · 解像度 ×${(settings.renderScale * (settings.autoRes ? autoScale : 1)).toFixed(2)}${autoNoBlur ? ' · ブラー自動オフ' : ''}${liteLevel ? ` · 軽量 ${liteLevel}` : ''}`,
    );
  }
}
requestAnimationFrame(frame);

// ---- Wake Lock (対応環境のみ。非対応でも動作は続ける) ----
let wakeLock = null;
async function acquireWakeLock() {
  try {
    if (!('wakeLock' in navigator) || wakeLock || !settings.playing) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    wakeLock = null;
  }
}
acquireWakeLock();

// バックグラウンドから復帰したら時刻基準を取り直し、Wake Lock を再取得
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    last = performance.now();
    autoHoldUntil = last + 2000;
    fpsAt = last;
    frames = 0;
    acquireWakeLock();
  }
});
window.addEventListener('pageshow', () => {
  last = performance.now();
  acquireWakeLock();
});

// ピンチズームやダブルタップ拡大を抑止 (iOS Safari)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault());
}
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- Service Worker (相対パス。GitHub Pages のサブディレクトリでも動く) ----
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW register failed', e));
  });
}

// テスト用に公開 (Playwright から状態を確認する)
window.__mzvc = { timeOfDay, weather, live, settings, vehicle, track, renderer, smoke, skids, sanitize };
