// 吊り橋: 橋の下の川 (橋と直交して流れる)、橋の影、床板の継ぎ目、縁の桁、主ケーブルとハンガー、主塔と梁、両端の伸縮継手。
// r は Renderer。
import { overlaps } from '../chunks.js';
import { off, sampleIdx } from './geometry.js';
import { WATER_TILE_MM, waterPattern } from './patterns.js';

const BRIDGE_WATER = 420; // 橋の下の川: 路面の端から外側へ (mm)

// 吊り橋: 橋の下の川 (橋と直交して流れる)、橋の影、床板の継ぎ目、縁の桁、主ケーブルとハンガー、主塔と梁、両端の伸縮継手
export function buildBridges(r, half) {
  const t = r.track;
  const out = [];
  const strip = (p, a, b, d0, d1) => {
    const ix = sampleIdx(r, a, b);
    ix.forEach((i, k) => off(r, p, i, d0, k === 0));
    for (let k = ix.length - 1; k >= 0; k--) off(r, p, ix[k], d1, false);
    p.closePath();
  };
  for (const br of t.bridges) {
    const a = br.i0;
    const b = br.i1;
    r._bb = [1e9, 1e9, -1e9, -1e9, 0]; // 橋の外接矩形 (川を含む)。画面に入らないときは、橋の図形を丸ごと飛ばす
    const o = { water: new Path2D(), shadow: new Path2D(), deck: new Path2D(), seams: new Path2D(), girder: new Path2D(), cables: new Path2D(), clamps: new Path2D(), towers: new Path2D(), beams: new Path2D(), plates: new Path2D() };
    const WL = half + BRIDGE_WATER;
    strip(o.water, a, b, -WL, WL);
    strip(o.shadow, a + 1, b - 1, -half + 18, half + 18); // 橋の影 (川面に落ちる。横にずれる)
    strip(o.deck, a, b, -half, half);
    for (let i = a + 4; i < b - 2; i += Math.round(60 / t.ds)) {
      off(r, o.seams, i, -half, true);
      off(r, o.seams, i, half, false);
    }
    const cx = half + 8; // 主ケーブルの位置 (路面の端のすぐ外)
    for (const side of [-1, 1]) {
      strip(o.girder, a, b, side * half, side * (half + 12));
      sampleIdx(r, a, b).forEach((i, k) => off(r, o.cables, i, side * cx, k === 0));
      // ハンガーの付け根 (上から見ると点)
      for (let i = a + 8; i < b - 6; i += Math.round(46 / t.ds)) {
        const j = ((i % t.N) + t.N) % t.N;
        const x = t.x[j] + r.nx[j] * side * cx;
        const y = t.y[j] + r.ny[j] * side * cx;
        o.clamps.moveTo(x + 2.2, y);
        o.clamps.arc(x, y, 2.2, 0, 6.2832);
      }
    }
    // 主塔: 両端の近くに、両側の柱 (四角) と、路面を横切る梁
    for (const ti of [a + 10, b - 10]) {
      for (const side of [-1, 1]) strip(o.towers, ti - 3, ti + 3, side * (half - 3), side * (half + 22));
      off(r, o.beams, ti, -half - 14, true);
      off(r, o.beams, ti, half + 14, false);
    }
    // 両端の伸縮継手 (鋼板)
    strip(o.plates, a, a + 3, -half - 12, half + 12);
    strip(o.plates, b - 3, b, -half - 12, half + 12);
    // 川の流れの向き (橋に直交) は、中央の位置の接線から決める
    const m = Math.round((a + b) / 2);
    o.mx = t.x[m];
    o.my = t.y[m];
    o.angle = (t.theta[m] * 180) / Math.PI;
    const bb = r._bb;
    r._bb = null;
    o.bb = [bb[0] - 60, bb[1] - 60, bb[2] + 60, bb[3] + 60];
    o.n = bb[4];
    out.push(o);
  }
  return out;
}

// 橋の下の川と橋の影 (芝・砂利のあと、縁石・路面の前に描く)
export function drawBridgeWater(r, ctx) {
  const pat = waterPattern(r, ctx);
  const flow = ((performance.now() / 1000) * 24) % WATER_TILE_MM; // 川の流れ (mm/s)
  for (const o of r.world.bridges) {
    if (!overlaps(o.bb, ...r._view)) continue;
    r.stats.vertices += o.n;
    const s = WATER_TILE_MM / r._waterSize;
    // 流れは橋の中央の位置で、橋と直交する向き (タイルの縦 = 路面の横方向)
    pat.setTransform(new DOMMatrix().translate(o.mx, o.my).rotate(o.angle).translate(0, flow).scale(s));
    ctx.fillStyle = pat;
    ctx.fill(o.water);
    // 岸: 川の両端の縁 (橋のたもと)
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(70,62,48,0.75)';
    ctx.lineWidth = 7;
    ctx.stroke(o.water);
    ctx.strokeStyle = 'rgba(190,182,160,0.4)';
    ctx.lineWidth = 1.6;
    ctx.stroke(o.water);
    // 橋の影
    ctx.fillStyle = 'rgba(2,14,22,0.42)';
    ctx.fill(o.shadow);
  }
}

// 吊り橋の見た目 (路面の上に重ねる)
export function drawBridges(r, ctx) {
  for (const o of r.world.bridges) {
    if (!overlaps(o.bb, ...r._view)) continue;
    // 床板: 鋼の板を並べた路面 (青みのある灰色を薄く重ね、約 60mm ごとの継ぎ目。上端に光、下端に影)
    ctx.fillStyle = 'rgba(112,124,138,0.22)';
    ctx.fill(o.deck, 'nonzero');
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(0,0,0,0.42)';
    ctx.lineWidth = 1.4;
    ctx.stroke(o.seams);
    ctx.save();
    ctx.translate(0.9, 0.9);
    ctx.strokeStyle = 'rgba(235,242,250,0.16)';
    ctx.lineWidth = 0.8;
    ctx.stroke(o.seams);
    ctx.restore();
    // 縁の桁 (鋼): 路面のすぐ外側。縁石や芝を隠す
    ctx.fillStyle = '#6d747c';
    ctx.fill(o.girder, 'nonzero');
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.4;
    ctx.stroke(o.girder);
    // 両端の伸縮継手
    ctx.fillStyle = '#8a8f95';
    ctx.fill(o.plates, 'nonzero');
    ctx.strokeStyle = 'rgba(20,22,26,0.7)';
    ctx.lineWidth = 1.6;
    ctx.stroke(o.plates);
    // 主塔の影のあと、梁と柱
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 7;
    ctx.save();
    ctx.translate(10, 10);
    ctx.stroke(o.beams);
    ctx.stroke(o.cables);
    ctx.restore();
    ctx.strokeStyle = '#4a5056';
    ctx.lineWidth = 5;
    ctx.stroke(o.beams);
    ctx.strokeStyle = 'rgba(210,216,222,0.5)';
    ctx.lineWidth = 1.4;
    ctx.stroke(o.beams);
    ctx.fillStyle = '#5b626a';
    ctx.fill(o.towers, 'nonzero');
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke(o.towers);
    // 主ケーブル (太い鋼線) とハンガーの付け根
    ctx.strokeStyle = '#2f3438';
    ctx.lineWidth = 4.2;
    ctx.stroke(o.cables);
    ctx.strokeStyle = 'rgba(205,212,218,0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke(o.cables);
    ctx.fillStyle = '#8f979f';
    ctx.fill(o.clamps);
  }
}
