// 走行ラインに沿った図形を作るための道具 (DOM 非依存の計算 + Path2D)。
// - off: サンプル i の位置を、法線方向に d だけずらした点をパスに足す (外接矩形と点の数も記録できる)
// - sampleIdx: 4mm 間隔のサンプルを、誤差 SIMPLIFY_MM 以内で間引いた添字の列
// - chunkRanges / chunkSet: 周回を約 CHUNK_MM ごとの塊に分け、塊ごとに Path2D と外接矩形を作る (画面に入る塊だけを描くため。js/chunks.js)
// - findCorners: 曲がりの強い区間 (コーナー) を探す
// r は Renderer (track・nx・ny を持つ)。
import { ChunkSet } from '../chunks.js';

const CORNER_K = 1 / 650; // この曲率より急な区間をコーナーとみなす
export const CHUNK_MM = 160; // 周回の図形を、この長さごとの塊に分ける (画面に入る塊だけを描く。画面の半径 (約 125mm) より少し長い)
const SIMPLIFY_MM = 0.1; // 図形の点を間引く許容誤差 (mm)。直線や緩いカーブでは、4mm 間隔の点を、最大 100mm おきまで減らす

// a..b (含む) の走行ライン上のサンプルを、折れ線の誤差が SIMPLIFY_MM 以内になるように間引いた添字の列。a と b は必ず含む
// (4mm 間隔の点は、半径 170mm のカーブでも誤差 0.012mm なので、細かすぎる。直線や緩いカーブでは、数十 mm おきで足りる)
export function sampleIdx(r, a, b) {
  const t = r.track;
  const N = t.N;
  const px = (i) => t.x[((i % N) + N) % N];
  const py = (i) => t.y[((i % N) + N) % N];
  const out = [a];
  let s = a;
  while (s < b) {
    let e = s + 1;
    while (e < b && e - s < 25) {
      const c = e + 1;
      const x0 = px(s);
      const y0 = py(s);
      const dx = px(c) - x0;
      const dy = py(c) - y0;
      const len = Math.hypot(dx, dy) || 1;
      let ok = true;
      for (let k = s + 1; k < c; k++) {
        if (Math.abs((px(k) - x0) * dy - (py(k) - y0) * dx) / len > SIMPLIFY_MM) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      e = c;
    }
    out.push(e);
    s = e;
  }
  return out;
}

// 塊の組み立て用: a..b (含む) を size サンプルごとの区間に分ける。区間の境のサンプルは、前後の塊で共有する
export function chunkRanges(a, b, size) {
  const out = [];
  for (let s = a; s < b; s += size) out.push([s, Math.min(b, s + size)]);
  if (out.length === 0) out.push([a, b]);
  return out;
}

// ranges ごとに fn(paths, a, b, k, last) で図形 (名前 → Path2D) を作り、_off が通った点の外接矩形 (pad 広げる) と数を記録する
export function chunkSet(r, ranges, names, pad, fn) {
  const set = new ChunkSet();
  ranges.forEach(([a, b], k) => {
    const paths = {};
    for (const n of names) paths[n] = new Path2D();
    r._bb = [1e9, 1e9, -1e9, -1e9, 0];
    fn(paths, a, b, k, k === ranges.length - 1);
    const bb = r._bb;
    r._bb = null;
    if (bb[4] > 0) set.add([bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad], paths, bb[4]);
  });
  return set;
}

export function off(r, path, i, d, first) {
  const t = r.track;
  const j = ((i % t.N) + t.N) % t.N;
  const x = t.x[j] + r.nx[j] * d;
  const y = t.y[j] + r.ny[j] * d;
  const bb = r._bb;
  if (bb) {
    if (x < bb[0]) bb[0] = x;
    if (y < bb[1]) bb[1] = y;
    if (x > bb[2]) bb[2] = x;
    if (y > bb[3]) bb[3] = y;
    bb[4]++;
  }
  if (first) path.moveTo(x, y);
  else path.lineTo(x, y);
}

// |κ| が大きい連続区間をコーナーとして抽出 (サンプル添字は i0 からの相対)
export function findCorners(r) {
  const { N, kappa } = r.track;
  let i0 = 0;
  for (let i = 0; i < N; i++) {
    if (Math.abs(kappa[i]) < CORNER_K * 0.4) {
      i0 = i;
      break;
    }
  }
  const runs = [];
  let cur = null;
  for (let c = 0; c < N; c++) {
    const k = kappa[(i0 + c) % N];
    if (Math.abs(k) > CORNER_K) {
      if (!cur) cur = { a: c, b: c, peak: 0, sign: 0 };
      cur.b = c;
      if (Math.abs(k) > cur.peak) {
        cur.peak = Math.abs(k);
        cur.sign = Math.sign(k);
      }
    } else if (cur) {
      runs.push(cur);
      cur = null;
    }
  }
  if (cur) runs.push(cur);
  // 同じ向きで近い区間は 1 つにまとめる
  const merged = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && last.sign === run.sign && run.a - last.b < 20) {
      last.b = run.b;
      last.peak = Math.max(last.peak, run.peak);
    } else merged.push({ ...run });
  }
  // 短い曲がり (約 200mm 未満) には縁石・ランオフを付けない
  const minLen = Math.round(200 / r.track.ds);
  return merged.filter((c) => c.b - c.a > minLen).map((c) => ({ ...c, i0 }));
}
