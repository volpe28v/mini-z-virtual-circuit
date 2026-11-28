// 砂浜と海: 路面の外側に、砂 → 濡れた砂 → 波打ち際 (泡) → 浅瀬 → 海。両端は草地へ細くなじむ。
// r は Renderer。
import { CHUNK_MM, chunkRanges, chunkSet, off, sampleIdx } from './geometry.js';
import { WATER_TILE_MM, sandPattern, waterPattern } from './patterns.js';

const BEACH_SAND = 11; // 砂浜: 路面の端から波打ち際まで (mm)。縦持ちの画面では路面の外側は約 18mm しか見えない
const BEACH_WET = 4; // 波打ち際の濡れた砂
const BEACH_SEA = 520; // 海: 波打ち際から外側へ (mm。画面の外まで届く長さ)
const BEACH_TAPER = 380; // 砂浜の両端が草地へなじむ長さ (mm)
const SAND_TILE_MM = 60;

// 砂浜と海: 路面の外側に、砂 → 濡れた砂 → 波打ち際 (泡) → 浅瀬 → 海。両端は草地へ細くなじむ
export function buildBeaches(r, half) {
  const t = r.track;
  const sm = (x) => {
    const u = Math.min(1, Math.max(0, x));
    return u * u * (3 - 2 * u);
  };
  const ch = Math.max(8, Math.round(CHUNK_MM / t.ds));
  return t.beaches.map((bc) => {
    const a = bc.i0;
    const b = bc.i1;
    const sg = bc.side;
    const edge = (i) => Math.min(i - a, b - i) * t.ds;
    const f = (i) => sm(edge(i) / BEACH_TAPER * 0.25); // 砂・波打ち際は両端の近くまで幅を保つ
    const fSea = (i) => sm(edge(i) / BEACH_TAPER); // 海の広がりはゆるやかに
    const shore = (i) => half + (BEACH_SAND + BEACH_WET) * f(i);
    // 砂・濡れた砂・海・浅瀬: 周回に沿った約 400mm ごとの塊 (画面に入る塊だけを描く)
    const set = chunkSet(r, chunkRanges(a, b, ch), ['sand', 'wetBand', 'sea', 'shallow'], 60, (p, ca, cb) => {
      const ix = sampleIdx(r, ca, cb);
      const strip = (path, d0, d1) => {
        ix.forEach((i, k) => off(r, path, i, sg * d0(i), k === 0));
        for (let k = ix.length - 1; k >= 0; k--) off(r, path, ix[k], sg * d1(ix[k]), false);
        path.closePath();
      };
      strip(p.sand, () => half - 1, shore); // 濡れた砂の下も砂
      strip(p.wetBand, (i) => half + BEACH_SAND * f(i), shore);
      strip(p.sea, shore, (i) => shore(i) + BEACH_SEA * fSea(i));
      strip(p.shallow, shore, (i) => shore(i) + 12 * f(i));
    });
    const m = (a + b) >> 1;
    return { set, a, b, sg, half, f, mx: t.x[m], my: t.y[m], angle: (t.theta[m] * 180) / Math.PI };
  });
}

// 砂浜と海 (芝・砂利のあと、縁石・路面の前に描く)
export function drawBeaches(r, ctx) {
  const sandPat = sandPattern(r, ctx);
  const seaPat = waterPattern(r, ctx);
  const tsec = performance.now() / 1000;
  const [vx0, vy0, vx1, vy1] = r._view;
  const t = r.track;
  for (const o of r.world.beaches) {
    const v = o.set.visible(vx0, vy0, vx1, vy1, r.stats);
    if (!v) continue; // 画面に入らない砂浜は、何も処理しない
    const { a, b, sg, half, f } = o;
    // 砂
    sandPat.setTransform(new DOMMatrix().scale(SAND_TILE_MM / r._sandSize));
    ctx.fillStyle = sandPat;
    ctx.fill(v.sand);
    // 海: 波は岸 (法線の向き) へ寄せる
    const swell = (tsec * 18) % WATER_TILE_MM;
    seaPat.setTransform(new DOMMatrix().translate(o.mx, o.my).rotate(o.angle).translate(0, -sg * swell).scale(WATER_TILE_MM / r._waterSize));
    ctx.fillStyle = seaPat;
    ctx.fill(v.sea);
    ctx.fillStyle = 'rgba(28,135,158,0.32)'; // 川より明るい青緑
    ctx.fill(v.sea);
    ctx.fillStyle = 'rgba(130,220,205,0.30)'; // 浅瀬
    ctx.fill(v.shallow);
    // 濡れた砂 (固定の帯)
    ctx.fillStyle = 'rgba(96,78,48,0.42)';
    ctx.fill(v.wetBand);
    // 寄せては引く波: 泡の線の位置が時間と場所でゆれる
    // 泡の線は、見える区間 (サンプル) だけ作る。画面から遠い所は計算しない
    const px0 = vx0 - 100;
    const py0 = vy0 - 100;
    const px1 = vx1 + 100;
    const py1 = vy1 + 100;
    let lo = -1;
    let hi = -1;
    for (let i = a; i <= b; i += 2) {
      if (t.x[i] < px0 || t.x[i] > px1 || t.y[i] < py0 || t.y[i] > py1) continue;
      if (lo < 0) lo = i;
      hi = i;
    }
    if (lo < 0) continue;
    const tide = new Path2D();
    const foam = new Path2D();
    const foam2 = new Path2D();
    const base = (i) => half + (BEACH_SAND + BEACH_WET) * f(i);
    const wob = (i, k) => f(i) * (k * (BEACH_WET * 0.9) * Math.sin(tsec * 0.9 + i * 0.06) + 1.4 * Math.sin(tsec * 1.7 + i * 0.17 + 1.3));
    for (let i = lo; i <= hi; i += 2) off(r, tide, i, sg * (base(i) + wob(i, 1)), i === lo);
    for (let i = hi; i >= lo; i -= 2) off(r, tide, i, sg * (half + BEACH_SAND * f(i)), false);
    tide.closePath();
    ctx.fillStyle = 'rgba(70,56,34,0.3)'; // 引いた後の濡れ跡
    ctx.fill(tide);
    for (let i = lo; i <= hi; i += 2) off(r, foam, i, sg * (base(i) + wob(i, 1)), i === lo);
    for (let i = lo; i <= hi; i += 2) off(r, foam2, i, sg * (base(i) + wob(i, 1) + 3.5 * f(i) + 1.2 * f(i) * Math.sin(i * 0.4)), i === lo);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(235,248,248,0.55)';
    ctx.lineWidth = 2.4;
    ctx.stroke(foam);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 0.9;
    ctx.stroke(foam);
    ctx.strokeStyle = 'rgba(225,245,245,0.28)';
    ctx.lineWidth = 1.4;
    ctx.stroke(foam2);
  }
}
