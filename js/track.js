// コース形状。ワールド座標は mm、y は下向き、角度は atan2(y, x) 基準 (東 = 0、時計回りが正)。
// 左コーナーは角度が減る = 曲率 κ < 0。法線 N = (-sin θ, cos θ) は κ > 0 のとき曲がる中心側を向く。

export const SAMPLE_STEP = 4; // 再サンプル間隔 (mm)
const DENSE_STEP = 2; // 折れ線生成の間隔 (mm)
const SMOOTH_SIGMA = 40; // 位置の平滑化 (mm)
const KAPPA_SIGMA = 25; // 曲率の平滑化 (mm)
const KAPPA0 = 1 / 900; // この曲率より緩ければ全速
const U_MIN = 0.3;
const BRAKE = 0.0008; // u² の減少率 / mm
const ACCEL = 0.00065;

const DEG = Math.PI / 180;

export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// ---- コース定義 ----
// points: 図の px (y 下向き) の制御点。scale: mm / px。theme / indoor は描画側が見る。
// ridge: 提供されたコース図 (①〜⑨ の番号付き) をなぞったもの。
// garage: 地下駐車場。5 番の目に並ぶ柱のあいだを、90° のコーナーの連続で抜ける十字形のループ (東京ドリフト風)。
// 座標は図の px (y 下向き)。START はメインストレート (下辺) 上で、①→⑨ の順に時計回りに走る。
const SKETCH_SCALE = 6.5;
// ジャンプ台 (図の px): ⑦ と ⑧ の間の斜めの下り。踏み切りの位置
const RIDGE_JUMPS = [[324, 238]];
// トンネル (図の px の [入口, 出口]): ① の入り口 (図の ① の枠の右端) から ② の手前まで。左辺を北へ向かう区間
// 吊り橋 (図の px の [入口, 出口]): ② の出口から ③ の入り口まで。ほぼ直線の斜めの区間
const RIDGE_BRIDGES = [[[155, 325], [192, 284]]];
// 海の砂浜 (図の px): [入口, 出口, 側]。側は進行方向の左が -1 (法線は右向きが正)
const RIDGE_BEACHES = [[[246, 32], [400, 106], -1]]; // ④ の出口 → ⑥ の入り口。左 (コースの外側) が砂浜と海
const RIDGE_TUNNELS = [
  [[105, 516], [24, 362]], // ① 入り口 → ② の手前
  [[263, 344], [310, 431]], // ⑧ のカーブが始まる直前 → コーナーの出口
]; // 図の px (全長 約 13m、最小半径 約 170mm)
const RIDGE_POINTS = [
  [170, 517], [130, 517], [100, 515], // START → ① へ (下辺を左向き)
  [70, 508], [45, 488], [30, 458], [24, 420], [24, 380], [24, 350], // ① 左下の右コーナー、左辺を北へ
  [26, 340], [32, 324], [46, 313], [68, 313], [92, 325], [116, 338], [140, 336], [160, 320], // ② 左辺の山形
  [178, 300], [194, 280], [206, 252], [212, 222], [212, 192], // ③ 斜め→まっすぐ北へ
  [204, 160], [188, 130], [180, 100], [186, 72], [203, 48], [225, 32], [246, 32], // ④ 上へ膨らむ大きな右コーナー
  [272, 48], [298, 62], [322, 76], [350, 95], [376, 97], // ⑤ 斜めの直線と小さな段
  [400, 106], [440, 128], [481, 151], [495, 167], [495, 189], [481, 206], [459, 209], // ⑥ 右端のヘアピン (R≈190mm)
  [430, 207], [395, 200], [365, 197], [342, 212], [325, 238], // ⑦ 折り返し後の緩い曲がり
  [300, 275], [278, 312], [262, 345], [255, 375], [262, 405], [282, 424], [310, 431], // ⑧ 斜めの下りと左のヘアピン気味のコーナー
  [350, 430], [390, 429], [425, 433], [448, 450], [452, 478], [440, 503], [418, 516], [390, 518], [350, 517], [260, 517], // ⑨ 右下の 180° コーナー、メインストレートへ
];

// 地下駐車場: 3×3 の区画の境目の線をたどる十字形のループで、
// 90° のコーナーが 12 個連続する (右・左・右・右・左・右・右・左・右・右・左・右)。
// 四隅の柱は 4 つの凹みの角の内側にあり、コースが柱をなめるように曲がる。中央の柱は十字の内側の真ん中。
const GARAGE_CELL = 140; // 1 区画 (px)。140px = 910mm
const GARAGE_RADIUS = 30; // コーナーの半径 (px)。30px = 195mm
const GARAGE_LOOP = [
  [1, 0], [2, 0], [2, 1], [3, 1], [3, 2], [2, 2], [2, 3], [1, 3], [1, 2], [0, 2], [0, 1], [1, 1],
].map(([x, y]) => [x * GARAGE_CELL, y * GARAGE_CELL]);
// 柱: 5 番の目 (四隅 + 中央)。四隅の柱は、4 つの凹みの角 (左折) の曲率の中心に置く (コースが柱をなめるように曲がる)。
// 中央の柱は、十字の内側 (インフィールド) の真ん中。
const GARAGE_PILLARS = [
  ...[[1, 1, -1, -1], [2, 1, 1, -1], [2, 2, 1, 1], [1, 2, -1, 1]].map(([x, y, sx, sy]) => [
    x * GARAGE_CELL + sx * GARAGE_RADIUS,
    y * GARAGE_CELL + sy * GARAGE_RADIUS,
  ]),
  [1.5 * GARAGE_CELL, 1.5 * GARAGE_CELL],
];

// 多角形の角を円弧で丸めた制御点 (閉ループ)。直線部にも点を置いて、Catmull-Rom が直線から外れないようにする
function roundedLoop(verts, r, straightStep) {
  const n = verts.length;
  const out = [];
  const unit = (a, b) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  };
  for (let i = 0; i < n; i++) {
    const prev = verts[(i - 1 + n) % n];
    const v = verts[i];
    const next = verts[(i + 1) % n];
    const din = unit(prev, v);
    const dout = unit(v, next);
    const pin = [v[0] - din[0] * r, v[1] - din[1] * r];
    // 円弧の中心は、入口から進行方向の横 (曲がる側) へ r
    const cross = din[0] * dout[1] - din[1] * dout[0]; // > 0 は右折 (y 下向き)
    const side = cross > 0 ? [-din[1], din[0]] : [din[1], -din[0]];
    const center = [pin[0] + side[0] * r, pin[1] + side[1] * r];
    const a0 = Math.atan2(pin[1] - center[1], pin[0] - center[0]);
    const turn = cross > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (let k = 0; k <= 4; k++) {
      const a = a0 + (turn * k) / 4;
      out.push([center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r]);
    }
    // このコーナーの出口から次のコーナーの入口までの直線
    const pout = [v[0] + dout[0] * r, v[1] + dout[1] * r];
    const nn = verts[(i + 2) % n];
    const dn = unit(next, nn);
    const nextIn = [next[0] - dout[0] * r, next[1] - dout[1] * r];
    void dn;
    const len = Math.hypot(nextIn[0] - pout[0], nextIn[1] - pout[1]);
    const m = Math.max(0, Math.round(len / straightStep) - 1);
    for (let k = 1; k <= m; k++) {
      const f = k / (m + 1);
      out.push([pout[0] + (nextIn[0] - pout[0]) * f, pout[1] + (nextIn[1] - pout[1]) * f]);
    }
  }
  return out;
}
const GARAGE_POINTS = (() => {
  const pts = roundedLoop(GARAGE_LOOP, GARAGE_RADIUS, 40);
  return [...pts.slice(5), ...pts.slice(0, 5)]; // 最初の点 = 上の辺 (十字の上の腕の先端) の中ほど
})();

// DDLabo 風ドリフトトラック (実物のマットは 2.4m × 1.5m。図は 1331 × 832 px の写真の座標で、1px = 約 1.44mm = 実物の 80%)。
// 一方通行・右回りが基調 (時計回り)。下辺のストレートを左へ → 左の輪を右回りに回る
// → S 字で中央の丸いロゴの左へ → ロゴの周りを左回りに 270° → 上の青いエリアを右回りに 180° → 右の大きな輪を右回りに 180°
// → 下辺のストレートへ戻る。輪と輪の中央の交差部は通らない。
const DDLABO_SCALE = (2400 / 1331) * 0.8; // 実物のマット (2.4m × 1.5m) の 80%。車に対してコースが大きすぎたので、20% 小さくした (マットは 1.92m × 1.2m)
// 白い破線 (写真の位置)。側: 進行方向の左が -1、右が +1。d: 走行ラインの中心からの距離 (mm。外側の線は、斜めに滑る車体 (150 × 70mm) が被らないよう 120mm)。始点 → 終点へ、走る向きにたどる区間 (終点が先なら周回の継ぎ目をまたぐ)。
// 基本は外側 (進行方向の左) の 1 本。中央ライン (内側の円弧) が、写真のとおり部分的に入る。
const DDLABO_LINES = [
  { side: -1, d: 120, from: [806, 300], to: [595, 255] }, // 外側: 青いエリアの左 → 上 → 右の大きな輪 → 下辺 → 左の輪 (周回の継ぎ目をまたぐ)
  { side: 1, d: 90, from: [55, 600], to: [55, 290] }, // 中央: 左の輪の左辺の内側
  { side: 1, d: 90, from: [1250, 590], to: [1090, 712] }, // 中央: 右の輪の右下の内側
  { side: -1, d: 90, from: [1085, 530], to: [1035, 385] }, // 中央: ロゴの周りの右側
];
const SMOOTH_ITER = 200; // S 字の平均の回数 (多いほど滑らか。形がやや縮む)
const DDLABO_POINTS = (() => {
  const pts = [];
  const L = { cx: 375, cy: 445, rx: 252, rxL: 330, ry: 305 }; // 左の輪 (楕円。底 y=750、頂上 y=140、右半分 (rx) は左半分より 78px (車幅 2 つ分) 狭い)
  const G = { cx: 955, cy: 490, rx: 140, rxL: 207, ry: 140 }; // 左側 (rxL) だけ張り出す (168 + 車幅 1 つ分の 39px) // 中央の丸いロゴの周り (左回り)
  const B = { cx: 955, cy: 220, rx: 155, ry: 130 }; // 上の青いエリアの周り (右回り)。ロゴの輪の頂上と接する
  const R = { cx: 955, cy: 420, rx: 330, ry: 330 }; // 右の大きな輪 (底 y=750)。青いエリアの輪の頂上と接する
  const arcPts = (c, a0, a1, step = 12) => {
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step));
    for (let k = 0; k <= n; k++) {
      const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
      const rx = Math.cos(a) < 0 && c.rxL ? c.rxL : c.rx;
      pts.push([c.cx + rx * Math.cos(a), c.cy + c.ry * Math.sin(a)]);
    }
  };
  const hermite = (p0, t0, p1, t1, m, n) => {
    for (let k = 1; k < n; k++) {
      const u = k / n;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const h11 = u ** 3 - u ** 2;
      pts.push([h00 * p0[0] + h10 * m * t0[0] + h01 * p1[0] + h11 * m * t1[0], h00 * p0[1] + h10 * m * t0[1] + h01 * p1[1] + h11 * m * t1[1]]);
    }
  };
  // 区間 (iA..iB) の点を、両端に向けて効きを弱めながら平均して、曲率を連続にする (両端は動かさない)。
  // 弧とつなぎ目の継ぎ目で曲率が飛ぶ所が、なだらかな 1 本の S 字になる
  const smoothS = (iA, iB) => {
    const ramp = 24; // 両端から、この点数かけて効きを 0 から 1 にする
    const w = (i) => {
      const e = Math.min(i - iA, iB - 1 - i) / ramp;
      const u = Math.max(0, Math.min(1, e));
      return u * u * (3 - 2 * u);
    };
    for (let it = 0; it < SMOOTH_ITER; it++) {
      const q = pts.map((p) => p.slice());
      for (let i = iA + 1; i < iB - 1; i++) {
        const k = 0.5 * w(i);
        q[i][0] = pts[i][0] + k * ((pts[i - 1][0] + pts[i + 1][0]) / 2 - pts[i][0]);
        q[i][1] = pts[i][1] + k * ((pts[i - 1][1] + pts[i + 1][1]) / 2 - pts[i][1]);
      }
      for (let i = iA + 1; i < iB - 1; i++) pts[i] = q[i];
    }
  };
  // 下辺のストレート (左向き): 右の輪の底 → 左の輪の底
  for (let x = 900; x > 450; x -= 100) pts.push([x, 750]);
  const aEnd = 306;
  arcPts(L, 90, 180); // 左の輪: 底 → 左辺
  const iA = pts.length; // ここから、ロゴの周りの底までを、1 つの大きな S 字として滑らかにする
  arcPts(L, 180, aEnd, 4); // 左の輪: 左辺 → 上 → 右上 (南南東向きで終わる。細かい点で刻む)
  const aL = (aEnd * Math.PI) / 180;
  const pL = pts[pts.length - 1];
  const tl = [-L.rx * Math.sin(aL), L.ry * Math.cos(aL)];
  const tn = Math.hypot(tl[0], tl[1]);
  const tL = [tl[0] / tn, tl[1] / tn];
  const pG = [G.cx - G.rxL, G.cy]; // ロゴの輪の左端 (南向き)
  hermite(pL, tL, pG, [0, 1], 260, 36); // S 字 (右へ曲がってから左、またロゴの輪へ)
  arcPts(G, 180, 90, 4); // ロゴの周り: 左 → 底
  const iB = pts.length;
  arcPts(G, 90, -90, 15);
  smoothS(iA, iB); // ロゴの周り: 左 → 底 → 右 → 頂上 (左回り 270°)
  arcPts(B, 90, 270, 15); // 青いエリアの周り: 底 (=ロゴの頂上) → 左 → 頂上 (右回り 180°)
  arcPts(R, 270, 450); // 右の大きな輪: 頂上 → 右辺 → 底 (西向き)
  pts.pop();
  // 重なる点 (輪の継ぎ目) を取り除く
  const out = [];
  for (const q of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 2) out.push(q);
  }
  return out;
})();

// 峠 (漫画風): 区間の並び (直線の長さ / 円弧の半径と角度) で形を決める。角度は + が右コーナー。座標は mm (scale = 1)。
// スタートは上辺を東へ。時計回りに、高速コーナー → 橋 → S 字 → トンネル → ジャンプ → 3 連ヘアピン → 狭い区間 → 登り返し。
// FIT の直線は、周回がちょうど閉じるように長さを計算する (南北向きと東西向きを 1 本ずつ)
const FIT = null;
const L = (len) => ({ len });
const A = (r, deg) => ({ r, deg });
const TOUGE_SECTIONS = [
  ['start', [L(900)]],
  ['sweeper', [A(600, 90)]],
  ['bridge', [L(500)]],
  ['ess', [A(260, -50), A(260, 100), A(260, -50)]],
  ['tunnel', [A(600, 90)]],
  ['jump', [L(700)]],
  ['approach', [A(210, 90), L(800)]],
  ['hairpin1', [A(190, -180)]],
  ['leg1', [L(950)]],
  ['hairpin2', [A(260, 180)]],
  ['leg2', [L(700)]],
  ['hairpin3', [A(210, -180)]],
  ['leg3', [L(500)]],
  ['narrow', [A(220, 90), L(200), A(220, 90)]],
  ['climb', [A(400, -40), A(400, 40), L(FIT), A(400, 40), A(400, -40), A(500, 90), L(FIT)]],
];

// 区間の並びを制御点にする。戻りは { points, zones: { 名前: [始点, 終点] } }
function buildSections(sections) {
  const rad = (d) => (d * Math.PI) / 180;
  // 直線 (長さ未定は 0 として) と円弧を順にたどる。visit(名前, 部品, 位置, 向き) を呼ぶ
  const walk = (lengths, visit) => {
    let x = 0;
    let y = 0;
    let h = 0;
    let fit = 0;
    for (const [name, parts] of sections) {
      for (const p of parts) {
        const len = p.r ? 0 : (p.len ?? lengths[fit++]);
        if (visit) visit(name, p, len, x, y, h);
        if (p.r) {
          const s = Math.sign(p.deg);
          const cx = x - Math.sin(rad(h)) * p.r * s;
          const cy = y + Math.cos(rad(h)) * p.r * s;
          h += p.deg;
          x = cx + Math.sin(rad(h)) * p.r * s;
          y = cy - Math.cos(rad(h)) * p.r * s;
        } else {
          x += Math.cos(rad(h)) * len;
          y += Math.sin(rad(h)) * len;
        }
      }
    }
    return [x, y];
  };
  // 長さ未定の 2 本の向きから、終点が始点へ戻る長さを解く
  const dirs = [];
  walk([0, 0], (n, p, len, x, y, h) => {
    if (!p.r && p.len === FIT) dirs.push([Math.cos(rad(h)), Math.sin(rad(h))]);
  });
  const [ex, ey] = walk([0, 0]);
  const [[ax, ay], [bx, by]] = dirs;
  const det = ax * by - bx * ay;
  const fitted = [(-ex * by + ey * bx) / det, (-ey * ax + ex * ay) / det];

  const points = [];
  const zones = {};
  walk(fitted, (name, p, len, x, y, h) => {
    const first = points.length;
    if (p.r) {
      const s = Math.sign(p.deg);
      const cx = x - Math.sin(rad(h)) * p.r * s;
      const cy = y + Math.cos(rad(h)) * p.r * s;
      const n = Math.ceil(Math.abs(p.deg) / 20);
      for (let k = 0; k < n; k++) {
        const a = rad(h + (p.deg * k) / n);
        points.push([cx + Math.sin(a) * p.r * s, cy - Math.cos(a) * p.r * s]);
      }
    } else {
      const n = Math.max(1, Math.round(len / 100));
      for (let k = 0; k < n; k++) points.push([x + (Math.cos(rad(h)) * len * k) / n, y + (Math.sin(rad(h)) * len * k) / n]);
    }
    zones[name] ||= [points[first], null];
  });
  const names = Object.keys(zones);
  names.forEach((n, i) => {
    zones[n][1] = i + 1 < names.length ? zones[names[i + 1]][0] : points[points.length - 1];
  });
  return { points, zones, fitted };
}
export const TOUGE = buildSections(TOUGE_SECTIONS);
// 側溝: ヘアピンの内側の [入口, 出口, 側]。側は法線の向き (右コーナーの内側が +1)
const TOUGE_GUTTERS = [['hairpin1', -1], ['hairpin2', 1], ['hairpin3', -1]].map(([name, side]) => [...TOUGE.zones[name], side]);
// 橋・トンネル・ジャンプ台 (仕組みは ridge と同じ)
const along = ([p, q], f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
const TOUGE_BRIDGES = [TOUGE.zones.bridge];
const TOUGE_TUNNELS = [TOUGE.zones.tunnel];
const TOUGE_JUMPS = [along(TOUGE.zones.jump, 0.2)];
const NARROW_SCALE = 0.8; // 狭い区間の道幅 (通常に対する比)
const NARROW_RAMP = 150; // 道幅を変える長さ (mm)
export const GUTTER_INSET = 7; // 側溝の中心の、路面の端から内側への距離 (mm)
export const GUTTER_WIDTH = 12;

export const COURSES = {
  ridge: { id: 'ridge', name: 'Ridge 風サーキット', points: RIDGE_POINTS, scale: SKETCH_SCALE, theme: 'circuit', indoor: false, jumps: RIDGE_JUMPS, tunnels: RIDGE_TUNNELS, bridges: RIDGE_BRIDGES, beaches: RIDGE_BEACHES },
  ddlabo: { id: 'ddlabo', name: 'DDL M', points: DDLABO_POINTS, scale: DDLABO_SCALE, theme: 'pad', indoor: false, studio: true, mat: [2080, 1360], matMargin: 80, padLines: DDLABO_LINES, driftK: { low: 1 / 2500, high: 1 / 520, gain: 1.35, slide: 0 } },
  garage: { id: 'garage', name: '地下駐車場 (ドリフト)', points: GARAGE_POINTS, scale: 6.5, theme: 'garage', indoor: true, pillars: GARAGE_PILLARS },
};
COURSES.touge = { id: 'touge', name: '峠 (漫画風)', points: TOUGE.points, scale: 1, theme: 'manga', indoor: false, studio: true, zones: TOUGE.zones, gutters: TOUGE_GUTTERS, bridges: TOUGE_BRIDGES, tunnels: TOUGE_TUNNELS, jumps: TOUGE_JUMPS, narrows: [TOUGE.zones.narrow] };
export const COURSE_IDS = Object.keys(COURSES);

// centripetal Catmull-Rom (alpha = 0.5)。閉ループ
function catmullRomClosed(pts, step) {
  const n = pts.length;
  const out = [];
  const knot = (t, a, b) => t + Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const t0 = 0;
    const t1 = knot(t0, p0, p1);
    const t2 = knot(t1, p1, p2);
    const t3 = knot(t2, p2, p3);
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const m = Math.max(1, Math.round(segLen / step));
    for (let j = 0; j < m; j++) {
      const t = t1 + ((t2 - t1) * j) / m;
      const lerp2 = (a, b, ta, tb) => {
        const k = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      };
      const A1 = lerp2(p0, p1, t0, t1);
      const A2 = lerp2(p1, p2, t1, t2);
      const A3 = lerp2(p2, p3, t2, t3);
      const B1 = lerp2(A1, A2, t0, t2);
      const B2 = lerp2(A2, A3, t1, t3);
      out.push(lerp2(B1, B2, t1, t2));
    }
  }
  return out;
}

function buildDensePolyline(course) {
  const pts = course.points.map(([x, y]) => [x * course.scale, y * course.scale]);
  return catmullRomClosed(pts, DENSE_STEP);
}

function gaussKernel(sigmaSamples) {
  const r = Math.ceil(sigmaSamples * 3);
  const k = new Float64Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigmaSamples * sigmaSamples));
    k[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return { k, r };
}

// 周期配列に対するガウス平滑
function smoothPeriodic(arr, sigmaSamples) {
  const n = arr.length;
  const { k, r } = gaussKernel(sigmaSamples);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = -r; j <= r; j++) {
      acc += arr[(((i + j) % n) + n) % n] * k[j + r];
    }
    out[i] = acc;
  }
  return out;
}

export class Track {
  constructor(courseId = 'ridge') {
    this.course = COURSES[courseId] || COURSES.ridge;
    const dense = buildDensePolyline(this.course);
    const n0 = dense.length;
    let xs = Float64Array.from(dense, (p) => p[0]);
    let ys = Float64Array.from(dense, (p) => p[1]);
    const sigma = SMOOTH_SIGMA / DENSE_STEP;
    xs = smoothPeriodic(xs, sigma);
    ys = smoothPeriodic(ys, sigma);

    // 等間隔に再サンプル
    const cum = new Float64Array(n0 + 1);
    for (let i = 0; i < n0; i++) {
      const j = (i + 1) % n0;
      cum[i + 1] = cum[i] + Math.hypot(xs[j] - xs[i], ys[j] - ys[i]);
    }
    const total = cum[n0];
    const N = Math.round(total / SAMPLE_STEP);
    const ds = total / N;
    this.N = N;
    this.ds = ds;
    this.length = total;
    this.x = new Float64Array(N);
    this.y = new Float64Array(N);
    let seg = 0;
    for (let i = 0; i < N; i++) {
      const target = i * ds;
      while (seg < n0 - 1 && cum[seg + 1] < target) seg++;
      const j = (seg + 1) % n0;
      const t = (target - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
      this.x[i] = xs[seg] + (xs[j] - xs[seg]) * t;
      this.y[i] = ys[seg] + (ys[j] - ys[seg]) * t;
    }

    // 接線角 (アンラップ) と曲率
    const theta = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i + 1) % N;
      const b = (i - 1 + N) % N;
      theta[i] = Math.atan2(this.y[a] - this.y[b], this.x[a] - this.x[b]);
    }
    for (let i = 1; i < N; i++) {
      theta[i] = theta[i - 1] + wrapAngle(theta[i] - theta[i - 1]);
    }
    this.theta = theta;
    this.totalTurn = theta[N - 1] + wrapAngle(theta[0] - theta[N - 1]) - theta[0];

    const kraw = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i + 1) % N;
      const b = (i - 1 + N) % N;
      kraw[i] = wrapAngle(this.thetaWrapped(a) - this.thetaWrapped(b)) / (2 * ds);
    }
    this.kappa = smoothPeriodic(kraw, KAPPA_SIGMA / ds);

    this.speedU = this.buildProfile();

    // トンネル: 入口・出口の図の点に最も近いサンプル (i0 → i1 の順に走る)
    const nearest = ([px, py]) => {
      const wx = px * this.course.scale;
      const wy = py * this.course.scale;
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Math.hypot(this.x[i] - wx, this.y[i] - wy);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return best;
    };
    this.tunnels = (this.course.tunnels || []).map(([a, b]) => {
      const i0 = nearest(a);
      const i1 = nearest(b);
      return { i0, i1, s0: i0 * ds, s1: i1 * ds };
    });

    this.bridges = (this.course.bridges || []).map(([a, b]) => {
      const i0 = nearest(a);
      const i1 = nearest(b);
      return { i0, i1, s0: i0 * ds, s1: i1 * ds };
    });

    this.beaches = (this.course.beaches || []).map(([a, b, side]) => {
      const i0 = nearest(a);
      const i1 = nearest(b);
      return { i0, i1, s0: i0 * ds, s1: i1 * ds, side };
    });

    this.gutters = (this.course.gutters || []).map(([a, b, side]) => {
      const i0 = nearest(a);
      const i1 = nearest(b);
      return { i0, i1, s0: i0 * ds, s1: i1 * ds, side };
    });

    // 区間 (名前つき)。景色と演出が使う
    this.zones = Object.entries(this.course.zones || {}).map(([name, [a, b]]) => {
      const i0 = nearest(a);
      const i1 = nearest(b);
      return { name, i0, i1, s0: i0 * ds, s1: i1 * ds };
    });

    // 道幅の倍率 (サンプルごと)。狭い区間は NARROW_SCALE で、前後はなめらかに変える。指定の無いコースはすべて 1
    this.widthScale = new Float64Array(N).fill(1);
    for (const [a, b] of this.course.narrows || []) {
      const s0 = nearest(a) * ds;
      const s1 = nearest(b) * ds;
      for (let i = 0; i < N; i++) {
        const s = i * ds;
        const outside = Math.max(s0 - s, s - s1, 0);
        if (outside >= NARROW_RAMP) continue;
        const u = 1 - outside / NARROW_RAMP;
        this.widthScale[i] = 1 - (1 - NARROW_SCALE) * u * u * (3 - 2 * u);
      }
    }

    this.padLines = (this.course.padLines || []).map(({ side, d, from, to }) => ({ side, d, i0: nearest(from), i1: nearest(to) }));

    // ジャンプ台: 図の点に最も近い走行距離 (踏み切り位置)
    this.jumps = (this.course.jumps || []).map(([px, py]) => {
      const wx = px * this.course.scale;
      const wy = py * this.course.scale;
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Math.hypot(this.x[i] - wx, this.y[i] - wy);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return { s: best * ds };
    });

    // S/F ライン: 折れ線の始点 (= コース図の START)。少し手前から走り出す
    this.finishS = 0;
    this.startS = this.length - 150;
  }

  thetaWrapped(i) {
    return this.theta[i];
  }

  buildProfile() {
    const { N, ds, kappa } = this;
    let u = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const k = Math.max(Math.abs(kappa[i]), 1e-9);
      u[i] = Math.min(1, Math.max(U_MIN, Math.sqrt(KAPPA0 / k)));
    }
    // 減速 (後ろ向き)、加速 (前向き)。周回の値が合うよう 2 周走査する
    for (let c = 0; c < 2 * N; c++) {
      const i = (N - 1 - (c % N)) % N;
      const j = (i + 1) % N;
      u[i] = Math.min(u[i], Math.sqrt(u[j] * u[j] + 2 * BRAKE * ds));
    }
    for (let c = 0; c < 2 * N; c++) {
      const i = c % N;
      const j = (i - 1 + N) % N;
      u[i] = Math.min(u[i], Math.sqrt(u[j] * u[j] + 2 * ACCEL * ds));
    }
    u = smoothPeriodic(u, 30 / ds);
    for (let i = 0; i < N; i++) u[i] = Math.min(1, Math.max(U_MIN, u[i]));
    return u;
  }

  // s (mm、無限に増えてよい) の位置。out を渡すとオブジェクトを再利用する。
  at(s, out = {}) {
    const { N, ds } = this;
    let f = s / ds;
    f -= Math.floor(f / N) * N;
    const i = Math.floor(f);
    const t = f - i;
    const j = (i + 1) % N;
    out.x = this.x[i] + (this.x[j] - this.x[i]) * t;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * t;
    // 周回の継ぎ目では θ が 2π ずれるので、差を折り返して補間する
    out.theta = this.theta[i] + wrapAngle(this.theta[j] - this.theta[i]) * t;
    out.kappa = this.kappa[i] + (this.kappa[j] - this.kappa[i]) * t;
    return out;
  }

  widthAt(s) {
    const { N, ds } = this;
    const i = Math.round(s / ds) % N;
    return this.widthScale[(i + N) % N];
  }

  zoneAt(s) {
    const L = this.length;
    const m = ((s % L) + L) % L;
    return this.zones.find((z) => m >= z.s0 && m < z.s1) || null;
  }

  kappaAt(s) {
    const { N, ds } = this;
    let f = s / ds;
    f -= Math.floor(f / N) * N;
    const i = Math.floor(f);
    const t = f - i;
    return this.kappa[i] + (this.kappa[(i + 1) % N] - this.kappa[i]) * t;
  }

  speedAt(s) {
    const { N, ds } = this;
    let f = s / ds;
    f -= Math.floor(f / N) * N;
    const i = Math.floor(f);
    const t = f - i;
    return this.speedU[i] + (this.speedU[(i + 1) % N] - this.speedU[i]) * t;
  }

  // バウンディングボックス
  bounds() {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.N; i++) {
      minX = Math.min(minX, this.x[i]);
      maxX = Math.max(maxX, this.x[i]);
      minY = Math.min(minY, this.y[i]);
      maxY = Math.max(maxY, this.y[i]);
    }
    return { minX, minY, maxX, maxY };
  }
}
