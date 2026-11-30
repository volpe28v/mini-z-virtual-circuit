// 峠 (漫画風): 手描きの白黒の原稿のような絵。タイル (墨の木々・紙)、太さの揺れるペン線、鉛筆の流し線、側溝、煙と火花。
// すべてコードで描く (画像の素材は使わない)。r は Renderer。
import { mulberry32 } from '../rng.js';
import { GUTTER_INSET, GUTTER_WIDTH } from '../track.js';
import { smokeAlpha, smokeSize } from '../smoke.js';
import { CHUNK_MM, chunkRanges, chunkSet, off } from './geometry.js';

export const MANGA_TILE_MM = { mangaGround: 600, mangaRoad: 128 };
export const MANGA_SOLID = { mangaGround: '#a9a7a1', mangaRoad: '#e4e2da' }; // 軽量表示の単色
const PAPER = '#eceae3';
const INK = '#141416';
const RAIL_OFFSET = 15; // ガードレールの、路面の端から外への距離 (mm)
const STEP = 2; // ペン線の点の間隔 (サンプル数。約 8mm)
const SHAKE = 0.65; // 線の震えの強さ (手描き感が強すぎない程度)
const PRESSURE = 0.18; // 線の太さの強弱 (太さに対する比)

// 手の震え: 位置 x (格子の単位) のなめらかな乱数 (-1〜1)。period で元に戻るので、周回の継ぎ目で線が切れない
export function inkNoise(x, period, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const at = (k) => {
    const h = Math.sin(((((k % period) + period) % period) + 1) * 127.1 + seed * 311.7) * 43758.5453;
    return (h - Math.floor(h)) * 2 - 1;
  };
  return at(i) + (at(i + 1) - at(i)) * f * f * (3 - 2 * f);
}

// 継ぎ目の無いタイルにするため、はみ出す分を反対側にも描く
function wrapped(g, S, x, y, reach, draw) {
  for (const dx of [-S, 0, S]) {
    for (const dy of [-S, 0, S]) {
      if (x + dx < -reach || x + dx > S + reach || y + dy < -reach || y + dy > S + reach) continue;
      g.save();
      g.translate(x + dx, y + dy);
      draw();
      g.restore();
    }
  }
}

// 手描きの、もこもこした輪郭 (膨らみの大きさをばらつかせる)
function scallop(g, rad, rnd) {
  const lobes = 7 + Math.floor(rnd() * 5);
  const turn = rnd() * Math.PI * 2;
  g.beginPath();
  for (let i = 0; i <= lobes; i++) {
    const a = turn + ((i % lobes) / lobes) * Math.PI * 2;
    const m = turn + ((i - 0.5) / lobes) * Math.PI * 2;
    const x = Math.cos(a) * rad;
    const y = Math.sin(a) * rad;
    const bulge = rad * (1.18 + rnd() * 0.24);
    if (i === 0) g.moveTo(x, y);
    else g.quadraticCurveTo(Math.cos(m) * bulge, Math.sin(m) * bulge, x, y);
  }
}

// 木 1 本 (真上から): 白地にペンの輪郭、右下に影のベタ、その境目に葉の線
function drawTree(g, rad, rnd) {
  scallop(g, rad, rnd);
  g.fillStyle = '#f2f0e9';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 3.5 + rnd() * 2;
  g.stroke();
  g.save();
  g.clip();
  g.fillStyle = INK;
  g.beginPath();
  g.rect(-rad * 2, -rad * 2, rad * 4, rad * 4);
  g.arc(-rad * 0.34, -rad * 0.34, rad * (0.95 + rnd() * 0.15), 0, Math.PI * 2, true);
  g.fill('evenodd');
  g.restore();
  g.lineWidth = 1.4;
  for (let i = 0; i < rad * 0.9; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * rad * 0.8;
    const lit = Math.cos(a - Math.PI / 4) * d < rad * 0.2;
    if (!lit && rnd() < 0.6) continue;
    g.strokeStyle = lit ? INK : PAPER;
    g.beginPath();
    g.arc(Math.cos(a) * d, Math.sin(a) * d, 2 + rnd() * 4, rnd() * 2, 2.2 + rnd() * 2);
    g.stroke();
  }
}

// カケアミ (短い平行線を、向きを変えて重ねる)。線は 1 本ずつ長さと向きをばらつかせる
function drawHatch(g, size, rnd) {
  g.strokeStyle = 'rgba(20,20,22,0.8)';
  const base = rnd() * Math.PI;
  for (const turn of [0, 1.1]) {
    g.save();
    g.rotate(base + turn);
    for (let y = -size / 2; y <= size / 2; y += 4 + rnd() * 2) {
      g.lineWidth = 0.6 + rnd() * 0.9;
      g.beginPath();
      g.moveTo(-size / 2 + rnd() * 8, y + rnd() * 2);
      g.lineTo(size / 2 - rnd() * 8, y + rnd() * 2 - 1);
      g.stroke();
    }
    g.restore();
  }
}

export function makeMangaTile(name) {
  const ground = name === 'mangaGround';
  const S = ground ? 1024 : 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rnd = mulberry32(ground ? 5150 : 2323);
  g.lineCap = 'round';
  g.fillStyle = ground ? PAPER : '#e6e4dc';
  g.fillRect(0, 0, S, S);
  if (ground) {
    for (let i = 0; i < 150; i++) {
      const size = 34 + rnd() * 50;
      const seed = rnd() * 1e9;
      wrapped(g, S, rnd() * S, rnd() * S, size, () => drawHatch(g, size, mulberry32(seed)));
    }
    // 草: 3 本ずつの短いはね
    g.strokeStyle = INK;
    for (let i = 0; i < 420; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const len = 6 + rnd() * 9;
      wrapped(g, S, x, y, 20, () => {
        g.lineWidth = 1.5;
        g.beginPath();
        for (const lean of [-0.6, 0, 0.6]) {
          g.moveTo(lean * 4, 0);
          g.quadraticCurveTo(lean * 5, -len * 0.5, lean * 10, -len);
        }
        g.stroke();
      });
    }
    // 木は、まとまり (林) で置いて、紙の白い所を残す
    for (let k = 0; k < 26; k++) {
      const cx = rnd() * S;
      const cy = rnd() * S;
      const count = 3 + Math.floor(rnd() * 7);
      for (let i = 0; i < count; i++) {
        const rad = 18 + rnd() * 30;
        const seed = rnd() * 1e9;
        wrapped(g, S, (cx + (rnd() - 0.5) * 150 + S) % S, (cy + (rnd() - 0.5) * 150 + S) % S, rad * 1.5, () => drawTree(g, rad, mulberry32(seed)));
      }
    }
    return c;
  }
  // 路面: 紙の地に、鉛筆のざらつきだけ (流れる線は走行ラインに沿って別に描く)
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(30,28,26,${(0.08 + rnd() * 0.22).toFixed(2)})`;
    g.fillRect(rnd() * (S - 3), rnd() * (S - 3), 0.8 + rnd() * 1.4, 0.8 + rnd() * 0.8);
  }
  return c;
}

// 走行ラインに沿った図形。どの線も、震え (inkNoise) と太さの強弱を付けた手描きのペン線にする
export function buildManga(r, half) {
  const t = r.track;
  const per = Math.max(STEP, Math.round(CHUNK_MM / t.ds / STEP) * STEP);
  const hw = (i) => half * t.widthScale[((i % t.N) + t.N) % t.N]; // その場所の道幅の半分
  const noise = (i, mm, seed) => {
    const period = Math.max(1, Math.round(t.length / mm));
    return inkNoise((((i % t.N) + t.N) % t.N) * (period / t.N), period, seed);
  };
  const steps = (a, b) => {
    const out = [];
    for (let i = a; i < b; i += STEP) out.push(i);
    out.push(b);
    return out;
  };
  // 太さの揺れる線: 両側の輪郭を結んだ面
  // at は、道の中心からの距離 (mm)。数か、サンプルごとの関数 (道幅が変わる区間のため)
  const brush = (p, idx, at, width, seed, shake) => {
    const d = typeof at === 'function' ? at : () => at;
    const mid = (i) => d(i) + SHAKE * shake * (noise(i, 48, seed) + 0.45 * noise(i, 17, seed + 1));
    const w = (i) => (width * (1 + PRESSURE * noise(i, 40, seed + 2))) / 2;
    idx.forEach((i, k) => off(r, p, i, mid(i) + w(i), k === 0));
    for (let k = idx.length - 1; k >= 0; k--) off(r, p, idx[k], mid(idx[k]) - w(idx[k]), false);
    p.closePath();
  };
  const thin = (p, idx, at, seed, shake) => idx.forEach((i, k) => off(r, p, i, (typeof at === 'function' ? at(i) : at) + SHAKE * shake * noise(i, 45, seed), k === 0));

  const base = chunkSet(r, chunkRanges(0, t.N, per), ['shoulder', 'ink', 'sketch', 'pencil', 'railBody', 'posts', 'cliff'], 60, (p, a, b, k) => {
    const idx = steps(a, b);
    const rnd = mulberry32(9000 + k);
    for (const side of [-1, 1]) {
      const at = (d) => (i) => side * (hw(i) + d);
      thin(p.shoulder, idx, at(11), 3 + side, 1);
      brush(p.ink, idx, at(0), 3.4, 10 + side, 2);
      // 下描きの線: ペン線から少しずれて、ところどころ交わる
      thin(p.sketch, idx, at(-2.2), 20 + side, 3.6);
      thin(p.sketch, idx, at(2), 25 + side, 3);
      // ガードレール: 白い帯を、上下のペン線で挟む
      thin(p.railBody, idx, at(RAIL_OFFSET), 30 + side, 1.5);
      brush(p.ink, idx, at(RAIL_OFFSET - 3.6), 2.2, 30 + side, 1.5);
      brush(p.ink, idx, at(RAIL_OFFSET + 3.6), 3, 40 + side, 1.7);
    }
    for (let i = a; i < b; i++) {
      const half = hw(i);
      const rail = half + RAIL_OFFSET;
      // 中央の破線: 1 本ずつ、長さと傾きがばらつく
      if (i % 22 === 0) {
        const d = (rnd() - 0.5) * 3;
        const dash = [i, i + 3, i + 6, i + 8 + Math.floor(rnd() * 4)];
        brush(p.ink, dash, d, 2.4, 50, 1.4);
      }
      // 鉛筆の流し線: 走る向きに、長さの違う細い線
      if (i % 2 === 0) {
        const edge = rnd() < 0.6 ? (rnd() < 0.5 ? -1 : 1) * half * (0.55 + 0.38 * rnd()) : (rnd() - 0.5) * 2 * half * 0.9;
        const len = 3 + Math.floor(rnd() * 10);
        off(r, p.pencil, i, edge, true);
        off(r, p.pencil, i + Math.ceil(len / 2), edge + (rnd() - 0.5) * 1.6, false);
        off(r, p.pencil, i + len, edge + (rnd() - 0.5) * 2, false);
      }
      // 路面の端の影: 斜めの短い線の束
      if (noise(i, 260, 60) > -0.25) {
        const side = noise(i, 640, 61) > 0 ? 1 : -1;
        off(r, p.pencil, i, side * (half - 1.5), true);
        off(r, p.pencil, i + 2, side * (half - 7 - rnd() * 9), false);
      }
      // 支柱: いびつな丸と、足元の影の線
      if (i % 14 === 0) {
        for (const side of [-1, 1]) {
          const x = t.x[((i % t.N) + t.N) % t.N] + r.nx[i % t.N] * side * rail;
          const y = t.y[((i % t.N) + t.N) % t.N] + r.ny[i % t.N] * side * rail;
          const turn = rnd() * 6;
          for (let v = 0; v <= 7; v++) {
            const ang = turn + (v / 7) * Math.PI * 2;
            const rr = 4 + rnd() * 1.8;
            if (v === 0) p.posts.moveTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
            else p.posts.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
          }
          p.posts.closePath();
          for (let h = 0; h < 3; h++) {
            off(r, p.cliff, i + h, side * (rail + 4), true);
            off(r, p.cliff, i + h + 2, side * (rail + 12 + rnd() * 5), false);
          }
        }
      }
      // ヘアピンなど急な曲がりの外側は崖: ガードレールの外へ、長さをばらした斜線
      if (i % 2 === 0 && Math.abs(t.kappa[i % t.N]) > 1 / 320) {
        const side = -Math.sign(t.kappa[i % t.N]);
        const len = 14 + rnd() * 34;
        off(r, p.cliff, i, side * (rail + 6), true);
        off(r, p.cliff, i + 1 + Math.floor(rnd() * 3), side * (rail + 6 + len), false);
      }
    }
  });

  // 側溝: 区間ごとに、暗い底と、縁のペン線、1 本ずつ傾きの違う桟
  const gutters = t.gutters.map((gu, k) => {
    const body = new Path2D();
    const edges = new Path2D();
    const bars = new Path2D();
    const rnd = mulberry32(700 + k);
    const d = gu.side * (half - GUTTER_INSET);
    const idx = steps(gu.i0, gu.i1);
    thin(body, idx, d, 70, 0.8);
    brush(edges, idx, d - GUTTER_WIDTH / 2, 2, 71, 0.8);
    brush(edges, idx, d + GUTTER_WIDTH / 2, 2, 72, 0.8);
    for (let i = gu.i0; i <= gu.i1; i += 3) {
      off(r, bars, i, d - GUTTER_WIDTH / 2 + rnd() * 2, true);
      off(r, bars, i + (rnd() < 0.5 ? 1 : 2), d + GUTTER_WIDTH / 2 - rnd() * 2, false);
    }
    return { body, edges, bars };
  });
  return { base, gutters };
}

export function drawMangaFloor(r, ctx, g, f) {
  const v = g.base.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
  const stroke = (path, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (v) {
    stroke(v.shoulder, PAPER, 22);
    stroke(v.pencil, 'rgba(30,28,26,0.55)', 0.55);
    stroke(v.sketch, 'rgba(30,28,26,0.5)', 0.5);
    stroke(v.cliff, INK, 1.3);
    stroke(v.railBody, PAPER, 7);
  }
  for (const gu of g.gutters) {
    stroke(gu.body, '#8d8b84', GUTTER_WIDTH);
    stroke(gu.bars, INK, 1.8);
    ctx.fillStyle = INK;
    ctx.fill(gu.edges);
  }
  if (v) {
    ctx.fillStyle = INK;
    ctx.fill(v.ink);
    ctx.fill(v.posts);
  }
}

// スタートライン: 手で塗ったような、いびつな市松
export function drawMangaFinish(r, ctx, W) {
  const c = r.track.at(r.track.finishS, r._tmp);
  const cols = Math.max(4, Math.round(W / 12));
  const cw = W / cols;
  const jx = (row, col) => -15 + row * 10 + 1.3 * inkNoise(row * 7 + col, 97, 81);
  const jy = (row, col) => -W / 2 + col * cw + 1.3 * inkNoise(row * 7 + col, 97, 82);
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.theta);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.lineJoin = 'round';
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < cols; col++) {
      ctx.beginPath();
      ctx.moveTo(jx(row, col), jy(row, col));
      ctx.lineTo(jx(row + 1, col), jy(row + 1, col));
      ctx.lineTo(jx(row + 1, col + 1), jy(row + 1, col + 1));
      ctx.lineTo(jx(row, col + 1), jy(row, col + 1));
      ctx.closePath();
      ctx.fillStyle = (row + col) & 1 ? '#f4f2ec' : INK;
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

// 輪郭線のあるモクモクの煙。形の違う 3 枚を使い回す
function makePuffSprite(seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rnd = mulberry32(seed);
  g.translate(64, 64);
  g.lineCap = 'round';
  scallop(g, 43, rnd);
  g.fillStyle = '#fbfaf6';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 4.5;
  g.stroke();
  g.lineWidth = 2.2;
  for (let i = 0; i < 4; i++) {
    const from = rnd() * Math.PI;
    g.beginPath();
    g.arc((rnd() - 0.5) * 34, (rnd() - 0.2) * 30, 8 + rnd() * 16, from, from + 0.8 + rnd());
    g.stroke();
  }
  return c;
}

export function drawMangaSmoke(r, ctx, cam, viewR) {
  const S = r.smoke;
  const sprites = (r._puffs ||= [11, 22, 33].map(makePuffSprite));
  // 輪郭線は重なると黒くつぶれるので、3 粒に 1 粒だけを濃く描く
  for (let i = 0; i < S.cap; i += 3) {
    if (!S.alive(i)) continue;
    const a = smokeAlpha(S, i);
    if (a < 0.02) continue;
    const rad = smokeSize(S, i);
    if (Math.abs(S.x[i] - cam.px) > viewR + rad || Math.abs(S.y[i] - cam.py) > viewR + rad) continue;
    ctx.save();
    ctx.translate(S.x[i], S.y[i]);
    ctx.rotate(i * 2.4);
    ctx.globalAlpha = Math.min(1, a * 3.5);
    ctx.drawImage(sprites[(i / 3) % 3], -rad, -rad, rad * 2, rad * 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// 火花: 白い紙の上では加算の光が見えないので、先の細い墨の線
export function drawMangaSparks(ctx, S) {
  const path = new Path2D();
  for (let i = 0; i < S.sx.length; i++) {
    if (S.slife[i] <= 0) continue;
    const fade = 1 - S.sage[i] / S.slife[i];
    const len = (0.02 + 0.04 * S.sbr[i]) * fade;
    const dx = S.svx[i] * len;
    const dy = S.svy[i] * len;
    const w = (0.6 + 1.2 * S.sbr[i]) / (Math.hypot(dx, dy) || 1);
    path.moveTo(S.sx[i] - dy * w, S.sy[i] + dx * w);
    path.lineTo(S.sx[i] - dx, S.sy[i] - dy);
    path.lineTo(S.sx[i] + dy * w, S.sy[i] - dx * w);
    path.closePath();
  }
  ctx.fillStyle = INK;
  ctx.fill(path);
}
