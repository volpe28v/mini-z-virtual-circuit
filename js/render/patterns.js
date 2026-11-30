// パターン (ワールド座標に固定した、路面・芝・砂利・砂・水のタイル) と、光・煙のスプライト。
// r は Renderer (tex・patCache などを持つ)。
import { mulberry32 } from '../rng.js';
import { TILE_MM } from '../textures.js';
import { MANGA_SOLID, MANGA_TILE_MM, makeMangaTile } from './manga.js';

export const WATER_TILE_MM = 150;

// 煙 1 粒ぶんの、ふわっとした円形のスプライト (1 枚を拡大縮小して使い回す)
export function makeSmokeSprite(rgb = [240, 240, 240]) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  const [R, G, B] = rgb;
  grad.addColorStop(0, `rgba(${R + 6},${G + 6},${B + 6},1)`);
  grad.addColorStop(0.35, `rgba(${R},${G},${B},0.6)`);
  grad.addColorStop(1, `rgba(${R - 8},${G - 8},${B - 8},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

// 街灯の光だまり (暖色の円形グラデーション。加算で重ねる)
export function makeGlowSprite(rgb) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (rgb) {
    const [R, G, B] = rgb;
    grad.addColorStop(0, `rgba(${R},${G},${B},0.9)`);
    grad.addColorStop(0.4, `rgba(${R},${G},${B},0.38)`);
    grad.addColorStop(1, `rgba(${R},${G},${B},0)`);
  } else {
    grad.addColorStop(0, 'rgba(255,238,200,1)');
    grad.addColorStop(0.12, 'rgba(255,222,160,0.8)');
    grad.addColorStop(0.45, 'rgba(255,196,120,0.28)');
    grad.addColorStop(1, 'rgba(255,180,100,0)');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

// ---- パターン (ワールド座標に固定) ----
export function patterns(r, ctx) {
  let p = r.patCache.get(ctx);
  if (p) return p;
  const mk = (img, mm, rot = 0) => {
    const pat = ctx.createPattern(img, 'repeat');
    if (pat.setTransform && typeof DOMMatrix !== 'undefined') {
      pat.setTransform(new DOMMatrix().rotate(rot).scale(mm / img.width));
    }
    return pat;
  };
  p = {
    asphalt: mk(r.tex.asphalt, TILE_MM.asphalt),
    grass: mk(r.tex.grass, TILE_MM.grass),
    gravel: mk(r.tex.gravel, TILE_MM.gravel),
  };
  // 地下駐車場の床は、使うときに作る (テクスチャも最初に必要になったとき生成される)
  for (const name of ['concrete', 'concreteDark']) {
    let v = null;
    Object.defineProperty(p, name, { get: () => (v ||= mk(r.tex[name], TILE_MM[name])), enumerable: true });
  }
  // 峠 (漫画風) のタイルも、使うときに作る
  for (const name of Object.keys(MANGA_TILE_MM)) {
    let v = null;
    Object.defineProperty(p, name, { get: () => (v ||= mk(makeMangaTile(name), MANGA_TILE_MM[name])), enumerable: true });
  }
  // 軽量表示用: テクスチャの平均色 (回転するパターンの全画面塗りは重いので、単色で置き換える)
  const avg = (img) => {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return `rgb(${d[0]},${d[1]},${d[2]})`;
  };
  const solid = { asphalt: avg(r.tex.asphalt), grass: avg(r.tex.grass), gravel: avg(r.tex.gravel) };
  for (const name of ['concrete', 'concreteDark']) {
    let v = null;
    Object.defineProperty(solid, name, { get: () => (v ||= avg(r.tex[name])), enumerable: true });
  }
  Object.assign(solid, MANGA_SOLID);
  p.solid = solid;
  // 軽量表示用の P: パターンの代わりに平均色 (単色) を返す。必要になるまでテクスチャは作らない
  const lite = Object.create(p);
  for (const n of ['asphalt', 'grass', 'gravel']) lite[n] = solid[n];
  for (const n of Object.keys(MANGA_SOLID)) Object.defineProperty(lite, n, { value: MANGA_SOLID[n] });
  for (const n of ['concrete', 'concreteDark']) Object.defineProperty(lite, n, { get: () => solid[n] });
  Object.defineProperty(p, 'lite', { value: lite, enumerable: false });
  r.patCache.set(ctx, p);
  return p;
}

// 砂のタイル (継ぎ目なし): 淡い黄土色に、細かい粒と風紋のむら
export function sandPattern(r, ctx) {
  if (r._sand) return r._sand;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rnd = mulberry32(777123);
  g.fillStyle = '#cdb98c';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rad = 16 + rnd() * 26;
    const dark = rnd() < 0.5;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        gr.addColorStop(0, dark ? 'rgba(120,96,56,0.22)' : 'rgba(250,238,205,0.26)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x + dx - rad, y + dy - rad, 2 * rad, 2 * rad);
      }
    }
  }
  for (let i = 0; i < 900; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const light = rnd() < 0.5;
    g.fillStyle = light ? `rgba(255,246,222,${(0.25 + rnd() * 0.35).toFixed(2)})` : `rgba(110,88,52,${(0.2 + rnd() * 0.3).toFixed(2)})`;
    const rad = 0.35 + rnd() * 0.6;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) g.fillRect(x + dx, y + dy, rad, rad);
    }
  }
  r._sand = ctx.createPattern(c, 'repeat');
  r._sandSize = S;
  return r._sand;
}

// 川面のタイル (継ぎ目なし): 暗い青緑に、流れの向き (タイルの縦) に伸びた明暗の筋
export function waterPattern(r, ctx) {
  if (r._water) return r._water;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rnd = mulberry32(424242);
  g.fillStyle = '#25505e';
  g.fillRect(0, 0, S, S);
  // 大きな明暗のむら
  for (let i = 0; i < 14; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rad = 18 + rnd() * 26;
    const dark = rnd() < 0.5;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        gr.addColorStop(0, dark ? 'rgba(8,28,38,0.35)' : 'rgba(80,140,150,0.22)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x + dx - rad, y + dy - rad, 2 * rad, 2 * rad);
      }
    }
  }
  // 流れの筋 (縦に細長い。端はタイルの反対側にも描いてつなぐ)
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const len = 6 + rnd() * 22;
    const light = rnd() < 0.62;
    g.strokeStyle = light ? `rgba(195,228,236,${(0.16 + rnd() * 0.3).toFixed(2)})` : `rgba(6,22,30,${(0.2 + rnd() * 0.25).toFixed(2)})`;
    g.lineWidth = light ? 0.8 + rnd() * 0.9 : 1.2 + rnd() * 1.4;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.quadraticCurveTo(x + dx + (rnd() - 0.5) * 4, y + dy + len / 2, x + dx + (rnd() - 0.5) * 3, y + dy + len);
        g.stroke();
      }
    }
  }
  r._water = ctx.createPattern(c, 'repeat');
  r._waterSize = S;
  return r._water;
}
