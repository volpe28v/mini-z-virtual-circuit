// 峠 (漫画風): 白黒の原稿のような絵。タイル (墨の木々・路面のトーン)、ペン線のガードレール・崖の斜線・側溝・中央線、煙と火花。
// すべてコードで描く (画像の素材は使わない)。r は Renderer。
import { mulberry32 } from '../rng.js';
import { GUTTER_INSET, GUTTER_WIDTH } from '../track.js';
import { smokeAlpha, smokeSize } from '../smoke.js';
import { CHUNK_MM, chunkRanges, chunkSet, off, sampleIdx } from './geometry.js';

export const MANGA_TILE_MM = { mangaGround: 340, mangaRoad: 96 };
export const MANGA_SOLID = { mangaGround: '#8f8d88', mangaRoad: '#cfcdc6' }; // 軽量表示の単色
const PAPER = '#eceae3';
const INK = '#141416';
const RAIL_OFFSET = 15; // ガードレールの、路面の端から外への距離 (mm)

// 継ぎ目の無いタイルにするため、上下左右の 8 方向にもずらして描く
function wrapped(g, S, x, y, draw) {
  for (const dx of [-S, 0, S]) {
    for (const dy of [-S, 0, S]) {
      g.save();
      g.translate(x + dx, y + dy);
      draw();
      g.restore();
    }
  }
}

// 木 1 本 (真上から): 縁がもこもこの墨のベタに、白い葉の線を左上へ入れる
function drawTree(g, rad, rnd) {
  const lobes = 9 + Math.floor(rnd() * 4);
  g.beginPath();
  for (let i = 0; i <= lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const m = ((i - 0.5) / lobes) * Math.PI * 2;
    if (i === 0) g.moveTo(rad, 0);
    else g.quadraticCurveTo(Math.cos(m) * rad * 1.28, Math.sin(m) * rad * 1.28, Math.cos(a) * rad, Math.sin(a) * rad);
  }
  g.fillStyle = INK;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = PAPER;
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.85 + rnd() * 0.8);
    const d = rad * (0.25 + rnd() * 0.55);
    g.beginPath();
    g.arc(Math.cos(a) * d, Math.sin(a) * d, 2 + rnd() * 3, Math.PI * 0.9, Math.PI * 1.75);
    g.stroke();
  }
}

// カケアミ (短い平行線を、向きを変えて重ねる)
function drawHatch(g, size, rnd) {
  g.strokeStyle = 'rgba(20,20,22,0.75)';
  g.lineWidth = 0.9;
  const base = rnd() * Math.PI;
  for (const turn of [0, Math.PI / 3]) {
    g.save();
    g.rotate(base + turn);
    g.beginPath();
    for (let y = -size / 2; y <= size / 2; y += 4) {
      g.moveTo(-size / 2, y);
      g.lineTo(size / 2, y);
    }
    g.stroke();
    g.restore();
  }
}

export function makeMangaTile(name) {
  const S = name === 'mangaGround' ? 512 : 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rnd = mulberry32(name === 'mangaGround' ? 5150 : 2323);
  if (name === 'mangaGround') {
    g.fillStyle = PAPER;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 46; i++) {
      const size = 30 + rnd() * 40;
      const seed = rnd() * 1e9;
      wrapped(g, S, rnd() * S, rnd() * S, () => drawHatch(g, size, mulberry32(seed)));
    }
    for (let i = 0; i < 70; i++) {
      const rad = 14 + rnd() * 22;
      const seed = rnd() * 1e9;
      wrapped(g, S, rnd() * S, rnd() * S, () => drawTree(g, rad, mulberry32(seed)));
    }
    return c;
  }
  // 路面: 薄いグレーに、細かい点のトーンと、ざらつき
  g.fillStyle = '#d6d4cd';
  g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(20,20,22,0.2)';
  for (let y = 0; y < S; y += 8) {
    for (let x = (y / 8) % 2 ? 4 : 0; x < S; x += 8) {
      g.beginPath();
      g.arc(x + 2, y + 2, 1.3, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (let i = 0; i < 520; i++) {
    g.fillStyle = `rgba(20,20,22,${(0.12 + rnd() * 0.3).toFixed(2)})`;
    g.fillRect(rnd() * (S - 3), rnd() * (S - 3), 0.8 + rnd() * 1.8, 0.8 + rnd() * 1.2);
  }
  return c;
}

// 走行ラインに沿った図形: 路肩、路面の端のペン線、中央の破線、ガードレールと支柱、ヘアピンの外の崖の斜線、側溝
export function buildManga(r, half) {
  const t = r.track;
  const per = Math.max(8, Math.round(CHUNK_MM / t.ds));
  const rail = half + RAIL_OFFSET;
  const line = (p, idx, d) => idx.forEach((i, k) => off(r, p, i, d, k === 0));
  const base = chunkSet(r, chunkRanges(0, t.N, per), ['shoulder', 'edge', 'center', 'rail', 'posts', 'cliff'], 60, (p, a, b) => {
    const idx = sampleIdx(r, a, b);
    for (const side of [-1, 1]) {
      line(p.shoulder, idx, side * (half + 11));
      line(p.edge, idx, side * half);
      line(p.rail, idx, side * rail);
    }
    for (let i = a; i < b; i++) {
      const s = i * t.ds;
      if (Math.floor(s / 40) % 2 === 0) {
        off(r, p.center, i, 0, true);
        off(r, p.center, i + 1, 0, false);
      }
      if (i % 14 === 0) {
        for (const side of [-1, 1]) {
          const x = t.x[i] + r.nx[i] * side * rail;
          const y = t.y[i] + r.ny[i] * side * rail;
          p.posts.moveTo(x + 4.5, y);
          p.posts.arc(x, y, 4.5, 0, Math.PI * 2);
        }
      }
      // ヘアピンなど急な曲がりの外側は崖: ガードレールの外へ、長さをばらした斜線
      if (i % 3 === 0 && Math.abs(t.kappa[i]) > 1 / 320) {
        const side = -Math.sign(t.kappa[i]);
        const len = 20 + ((i * 7) % 23);
        off(r, p.cliff, i, side * (rail + 5), true);
        off(r, p.cliff, i + 2, side * (rail + 5 + len), false);
      }
    }
  });

  // 側溝: 区間ごとに、蓋の無い溝 (暗い帯と両側の線) と、横切る桟
  const gutters = t.gutters.map((gu) => {
    const body = new Path2D();
    const bars = new Path2D();
    const d = gu.side * (half - GUTTER_INSET);
    const idx = sampleIdx(r, gu.i0, gu.i1);
    line(body, idx, d);
    for (let i = gu.i0; i <= gu.i1; i += 4) {
      off(r, bars, i, d - GUTTER_WIDTH / 2, true);
      off(r, bars, i, d + GUTTER_WIDTH / 2, false);
    }
    return { body, bars };
  });
  return { base, gutters };
}

export function drawMangaFloor(r, ctx, g, f) {
  const [x0, y0, x1, y1] = [f.vx0, f.vy0, f.vx1, f.vy1];
  const v = g.base.visible(x0, y0, x1, y1, f.stats);
  const stroke = (path, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  };
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  if (v) {
    stroke(v.shoulder, PAPER, 22);
    stroke(v.cliff, INK, 2);
    stroke(v.center, INK, 2.6);
    stroke(v.edge, INK, 3.4);
  }
  for (const gu of g.gutters) {
    stroke(gu.body, INK, GUTTER_WIDTH + 3);
    stroke(gu.body, '#77756f', GUTTER_WIDTH - 1);
    stroke(gu.bars, INK, 2.2);
  }
  if (v) {
    stroke(v.rail, INK, 9);
    stroke(v.rail, PAPER, 4);
    ctx.fillStyle = INK;
    ctx.fill(v.posts);
  }
}

// 輪郭線のあるモクモクの煙 (1 枚を拡大縮小して使い回す)
function makePuffSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 64);
  const lobes = 7;
  g.beginPath();
  for (let i = 0; i <= lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const m = ((i - 0.5) / lobes) * Math.PI * 2;
    if (i === 0) g.moveTo(44, 0);
    else g.quadraticCurveTo(Math.cos(m) * 72, Math.sin(m) * 72, Math.cos(a) * 44, Math.sin(a) * 44);
  }
  g.fillStyle = '#fbfaf6';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 5;
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(-6, 4, 24, Math.PI * 0.15, Math.PI * 0.8);
  g.stroke();
  return c;
}

export function drawMangaSmoke(r, ctx, cam, viewR) {
  const S = r.smoke;
  const sprite = (r._puff ||= makePuffSprite());
  // 輪郭線は重なると黒くつぶれるので、3 粒に 1 粒だけを濃く描く
  for (let i = 0; i < S.cap; i += 3) {
    if (!S.alive(i)) continue;
    const a = smokeAlpha(S, i);
    if (a < 0.02) continue;
    const rad = smokeSize(S, i);
    if (Math.abs(S.x[i] - cam.px) > viewR + rad || Math.abs(S.y[i] - cam.py) > viewR + rad) continue;
    ctx.globalAlpha = Math.min(1, a * 2.2);
    ctx.drawImage(sprite, S.x[i] - rad, S.y[i] - rad, rad * 2, rad * 2);
  }
  ctx.globalAlpha = 1;
}

// 火花: 白い紙の上では加算の光が見えないので、墨の線に白い芯
export function drawMangaSparks(ctx, S) {
  const path = new Path2D();
  for (let i = 0; i < S.sx.length; i++) {
    if (S.slife[i] <= 0) continue;
    const fade = 1 - S.sage[i] / S.slife[i];
    const len = (0.02 + 0.04 * S.sbr[i]) * fade;
    path.moveTo(S.sx[i], S.sy[i]);
    path.lineTo(S.sx[i] - S.svx[i] * len, S.sy[i] - S.svy[i] * len);
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.stroke(path);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 0.8;
  ctx.stroke(path);
}
