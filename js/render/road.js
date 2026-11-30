// 路面・縁線・縁石・ランオフ・水たまり・ラバーライン (走行ラインの黒ずみ)・タイヤ痕・街灯の組み立てと、タイヤ痕の見える分の取り出し。
// r は Renderer。
import { ChunkSet, overlaps } from '../chunks.js';
import { simulateRubber } from '../marks.js';
import { mulberry32 } from '../rng.js';
import { CHUNK_MM, chunkRanges, chunkSet, off, sampleIdx } from './geometry.js';

const KERB_W = 18; // 縁石の幅 (mm)
const KERB_QUAD = 7; // 縁石 1 区画 = 7 サンプル (約 28mm)
const RUNOFF_W = 55; // ランオフの最大幅 (mm)

// 路面・縁線・縁石・ランオフ: 周回に沿った塊 (路面は約 160mm ごと、縁石・ランオフはコーナーごと) にして、画面に入る塊だけを描けるようにする
export function buildRoadSets(r, st) {
  const t = r.track;
  const W = st.trackWidth;
  const half = W / 2;
  // 路面と縁線: 周回に沿って約 400mm ごとの塊にする (画面に入る塊だけを描く)
  const ch = Math.max(8, Math.round(CHUNK_MM / t.ds));
  const hole = Math.max(1, half - 2.5); // 地面 (草・コンクリート) を塗らない範囲。路面より少し内側にして、境目に隙間を出さない
  const roadSet = chunkSet(r, chunkRanges(0, t.N, ch), ['road', 'left', 'right', 'hole'], 30, (p, a, b) => {
    // 道幅が変わる区間 (狭い区間) は、点を間引かない
    const ws = t.widthScale;
    const sc = (i) => ws[i % t.N];
    let idx = sampleIdx(r, a, b);
    for (let i = a; i <= b; i++) {
      if (sc(i) !== 1) {
        idx = [];
        for (let k = a; k < b; k += 3) idx.push(k);
        idx.push(b);
        break;
      }
    }
    idx.forEach((i, k) => {
      off(r, p.road, i, half * sc(i), k === 0);
      off(r, p.left, i, half * sc(i), k === 0);
    });
    for (let k = idx.length - 1; k >= 0; k--) {
      off(r, p.road, idx[k], -half * sc(idx[k]), false);
      off(r, p.right, idx[k], -half * sc(idx[k]), k === idx.length - 1);
    }
    p.road.closePath();
    idx.forEach((i, k) => off(r, p.hole, i, hole * sc(i), k === 0));
    for (let k = idx.length - 1; k >= 0; k--) off(r, p.hole, idx[k], -hole * sc(idx[k]), false);
    p.hole.closePath();
  });

  // 縁石 (赤白)・ランオフ: コーナーごとの塊
  const kerb = (P, corner, side, c0, c1) => {
    const a = Math.round(c0);
    const b = Math.round(c1);
    if (b - a < KERB_QUAD * 3) return;
    const d0 = side * (half - 1.5);
    const d1 = side * (half + KERB_W);
    const idx = (c) => corner.i0 + c;
    let q = 0;
    let c = a;
    for (; c + KERB_QUAD <= b; c += KERB_QUAD, q++) {
      const p = q & 1 ? P.white : P.red;
      for (let j = 0; j <= KERB_QUAD; j++) off(r, p, idx(c + j), d0, j === 0);
      for (let j = KERB_QUAD; j >= 0; j--) off(r, p, idx(c + j), d1, false);
      p.closePath();
    }
    const ix = sampleIdx(r, idx(a), idx(c));
    ix.forEach((i, k) => off(r, P.kerbOuter, i, d1 + side * 0.8, k === 0));
    ix.forEach((i, k) => off(r, P.kerbInner, i, d0 + side * 2, k === 0));
  };

  const runoffStrip = (P, corner, side, c0, c1) => {
    const a = Math.round(c0);
    const b = Math.round(c1);
    if (b - a < 12) return;
    const dBase = side * (half + KERB_W - 1);
    const idx = (c) => corner.i0 + c;
    const ix = sampleIdx(r, idx(a), idx(b)).map((i) => i - corner.i0); // 角の添字に戻す
    ix.forEach((c, k) => off(r, P.runoff, idx(c), dBase, k === 0));
    for (let k = ix.length - 1; k >= 0; k--) {
      const c = ix[k];
      const u = (c - a) / (b - a);
      const w = RUNOFF_W * Math.pow(Math.sin(Math.PI * u), 0.7);
      off(r, P.runoff, idx(c), dBase + side * w, false);
    }
    P.runoff.closePath();
  };

  const kerbSet = new ChunkSet();
  for (const co of r.corners) {
    const L = co.b - co.a;
    const inside = co.sign; // κ > 0 の内側は法線側
    const outside = -co.sign;
    const P = { red: new Path2D(), white: new Path2D(), kerbOuter: new Path2D(), kerbInner: new Path2D(), runoff: new Path2D() };
    r._bb = [1e9, 1e9, -1e9, -1e9, 0];
    kerb(P, co, inside, co.a + 0.15 * L, co.b - 0.15 * L);
    kerb(P, co, outside, co.a + 0.3 * L, Math.min(co.b + 0.1 * L, co.b + 12));
    if (r.theme !== 'garage') runoffStrip(P, co, outside, co.a + 0.3 * L, co.b + 0.2 * L);
    const bb = r._bb;
    r._bb = null;
    if (bb[4] > 0) kerbSet.add([bb[0] - 20, bb[1] - 20, bb[2] + 20, bb[3] + 20], P, bb[4]);
  }
  return { roadSet, kerbSet };
}

// 街灯: コースの外側に、左右交互に一定間隔で置く (夜の光だまり用)。[x0, y0, x1, y1, ...]
export function buildLamps(r, half) {
  const t = r.track;
  const out = [];
  if (r.theme === 'garage') {
    // 天井の蛍光灯: 通路の中心に沿って一定間隔 (x, y, 向き)。縦横の通路が交わる所だけ間引く必要はない
    const step = Math.round(430 / t.ds);
    for (let i = 0; i < t.N; i += step) out.push(t.x[i], t.y[i], t.theta[i]);
    return out;
  }
  const step = Math.round(520 / t.ds);
  for (let i = 0, n = 0; i < t.N; i += step, n++) {
    if (t.tunnels.some((tu) => i >= tu.i0 && i <= tu.i1)) continue; // トンネルの中は天井の照明
    if (t.bridges.some((br) => i >= br.i0 - 10 && i <= br.i1 + 10)) continue; // 橋の脇は川
    const side = n & 1 ? 1 : -1;
    if (t.beaches.some((bc) => bc.side === side && i >= bc.i0 - 10 && i <= bc.i1 + 10)) continue; // 砂浜の側には街灯が無い
    const d = side * (half + KERB_W + 22);
    out.push(t.x[i] + r.nx[i] * d, t.y[i] + r.ny[i] * d);
  }
  return out;
}

// 水たまり: 路面に固定した楕円 (走行方向に細長い)。固定の種で作るので毎回同じ場所
export function buildPuddles(r, half) {
  const t = r.track;
  const set = new ChunkSet();
  const per = Math.max(1, Math.round(CHUNK_MM / t.ds));
  const chunks = new Map(); // 塊の番号 → { paths, bb, n }
  const rnd = mulberry32(20260101);
  const count = Math.round(t.length / 95);
  for (let n = 0; n < count; n++) {
    const i = Math.floor(rnd() * t.N);
    const d = (rnd() - 0.5) * 2 * half * 0.8;
    const x = t.x[i] + r.nx[i] * d;
    const y = t.y[i] + r.ny[i] * d;
    const rx = 10 + rnd() * 26; // 走行方向
    const ry = 4 + rnd() * 9;
    const k = Math.floor(i / per);
    let c = chunks.get(k);
    if (!c) {
      c = { paths: { body: new Path2D(), shine: new Path2D() }, bb: [1e9, 1e9, -1e9, -1e9], n: 0 };
      chunks.set(k, c);
    }
    const { body, shine } = c.paths;
    body.moveTo(x + rx * Math.cos(t.theta[i]), y + rx * Math.sin(t.theta[i]));
    body.ellipse(x, y, rx, ry, t.theta[i], 0, Math.PI * 2);
    shine.moveTo(x - rx * 0.2 + rx * 0.5, y);
    shine.ellipse(x - rx * 0.15 * Math.cos(t.theta[i]), y - rx * 0.15 * Math.sin(t.theta[i]) - ry * 0.25, rx * 0.5, ry * 0.3, t.theta[i], 0, Math.PI * 2);
    c.bb[0] = Math.min(c.bb[0], x - rx - 4);
    c.bb[1] = Math.min(c.bb[1], y - rx - 4);
    c.bb[2] = Math.max(c.bb[2], x + rx + 4);
    c.bb[3] = Math.max(c.bb[3], y + rx + 4);
    c.n += 40;
  }
  for (const c of chunks.values()) set.add(c.bb, c.paths, c.n);
  return set;
}

// ラバーライン (走行ラインの黒ずみ)。設定が変わったときに作り直す
export function buildMarks(r, st) {
  const rubber = simulateRubber(r.track, st);
  const set = new ChunkSet();
  const PTS = 12; // 1 つの塊の点数 (約 180mm)
  const n = rubber.length / 2;
  for (let k = 0; k < n - 1; k += PTS) {
    const e = Math.min(n - 1, k + PTS); // 境の点は前後の塊で共有する
    const p = new Path2D();
    const bb = [1e9, 1e9, -1e9, -1e9];
    for (let i = k; i <= e; i++) {
      const x = rubber[2 * i];
      const y = rubber[2 * i + 1];
      if (i === k) p.moveTo(x, y);
      else p.lineTo(x, y);
      bb[0] = Math.min(bb[0], x);
      bb[1] = Math.min(bb[1], y);
      bb[2] = Math.max(bb[2], x);
      bb[3] = Math.max(bb[3], y);
    }
    if (e === n - 1 && n > 2) p.lineTo(rubber[0], rubber[1]); // 全体の閉じる線
    set.add([bb[0] - 40, bb[1] - 40, bb[2] + 40, bb[3] + 40], { rubber: p }, e - k + 1);
  }
  r.marks = { rubber: set };
}

// 画面に入るタイヤ痕の塊だけを、濃さ (3 段階) ごとに 1 本の Path2D にまとめる。塊ごとの Path2D と外接矩形は、初めて使うときに作って覚える
export function skidPaths(r, x0, y0, x1, y1) {
  const out = [new Path2D(), new Path2D(), new Path2D()];
  let n = 0;
  for (const c of r.skids.chunks) {
    let bb = c._bb;
    if (!bb) {
      bb = [1e9, 1e9, -1e9, -1e9];
      for (let i = 0; i < c.pts.length; i += 2) {
        bb[0] = Math.min(bb[0], c.pts[i]);
        bb[1] = Math.min(bb[1], c.pts[i + 1]);
        bb[2] = Math.max(bb[2], c.pts[i]);
        bb[3] = Math.max(bb[3], c.pts[i + 1]);
      }
      bb[0] -= 6;
      bb[1] -= 6;
      bb[2] += 6;
      bb[3] += 6;
      c._bb = bb;
    }
    if (!overlaps(bb, x0, y0, x1, y1)) continue;
    let p = c._p;
    if (!p) {
      p = new Path2D();
      p.moveTo(c.pts[0], c.pts[1]);
      for (let i = 2; i < c.pts.length; i += 2) p.lineTo(c.pts[i], c.pts[i + 1]);
      c._p = p;
    }
    out[c.b].addPath(p);
    n += c.pts.length >> 1;
  }
  r.stats.vertices += n;
  return out;
}
