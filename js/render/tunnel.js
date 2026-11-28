// トンネル: 路面の側面に側壁、その外側に上の構造物、天井の照明。約 CHUNK_MM ごとの塊にして、画面に入る塊だけを描く。
// r は Renderer。
import { CHUNK_MM, chunkRanges, chunkSet, off, sampleIdx } from './geometry.js';

const TUNNEL_WALL = 16; // トンネルの側壁の見える幅 (mm)
const TUNNEL_ROOF = 300; // 側壁の外側の、トンネルの上の構造物 (mm)

// トンネル: 側壁、その外側 (上の構造物)、床の陰、継ぎ目、天井の照明の列、入口・出口の枠
export function buildTunnels(r, half) {
  const t = r.track;
  const out = [];
  const strip = (p, a, b, d0, d1) => {
    const ix = sampleIdx(r, a, b); // 点を間引く (直線では数十 mm おき)
    ix.forEach((i, k) => off(r, p, i, d0, k === 0));
    for (let k = ix.length - 1; k >= 0; k--) off(r, p, ix[k], d1, false);
    p.closePath();
  };
  const ch = Math.max(8, Math.round(CHUNK_MM / t.ds));
  for (const tu of t.tunnels) {
    const a = tu.i0;
    const b = tu.i1;
    const w1 = half + TUNNEL_WALL;
    const w2 = w1 + TUNNEL_ROOF;
    const jStep = Math.round(220 / t.ds); // 上の構造物の継ぎ目 (約 220mm ごと)
    const sStep = Math.round(90 / t.ds); // 側壁のパネルの継ぎ目 (約 90mm ごと)
    const bStep = Math.round(380 / t.ds); // 天井の照明の列 (約 380mm ごと)
    const pl = Math.round(40 / t.ds); // 入口・出口の枠 (厚み 40mm)
    // 周回に沿った約 400mm ごとの塊 (画面に入る塊だけを描く)。継ぎ目・照明は、トンネルの入口からの間隔で並べ、塊の左端 (含む) から右端 (含まない) だけ入れる
    const names = ['shade', 'wall', 'roof', 'edgeShade', 'joints', 'seams', 'bars', 'portals'];
    const chunks = chunkSet(r, chunkRanges(a, b, ch), names, 80, (p, ca, cb, k, last) => {
      strip(p.shade, ca, cb, -half, half);
      for (const side of [-1, 1]) {
        strip(p.wall, ca, cb, side * half, side * w1);
        strip(p.roof, ca, cb, side * w1, side * w2);
        strip(p.edgeShade, ca, cb, side * (half - 12), side * half);
      }
      for (let i = a + jStep; i < b; i += jStep) {
        if (i < ca || i >= cb) continue;
        for (const side of [-1, 1]) {
          off(r, p.joints, i, side * w1, true);
          off(r, p.joints, i, side * w2, false);
        }
      }
      for (let i = a + sStep; i < b; i += sStep) {
        if (i < ca || i >= cb) continue;
        for (const side of [-1, 1]) {
          off(r, p.seams, i, side * half, true);
          off(r, p.seams, i, side * w1, false);
        }
      }
      for (let i = a + Math.round(bStep / 2); i < b - 10; i += bStep) {
        if (i < ca || i >= cb) continue;
        off(r, p.bars, i, -half + 4, true);
        off(r, p.bars, i, half - 4, false);
      }
      if (k === 0) strip(p.portals, a, a + pl, -w2, w2);
      if (last) strip(p.portals, b - pl, b, -w2, w2);
    });
    const o = { chunks, pts: [], reach: half + TUNNEL_WALL };
    for (let i = a; i <= b; i += Math.round(40 / t.ds)) o.pts.push(t.x[i], t.y[i]);
    out.push(o);
  }
  return out;
}

// トンネルの中か (雨の波紋を消すために使う)
export function inTunnel(r, x, y) {
  for (const tu of r.world.tunnels) {
    const R2 = tu.reach * tu.reach;
    for (let i = 0; i < tu.pts.length; i += 2) {
      const dx = x - tu.pts[i];
      const dy = y - tu.pts[i + 1];
      if (dx * dx + dy * dy < R2) return true;
    }
  }
  return false;
}

// トンネルの見た目 (路面の上に重ねる): 床の陰 → 上の構造物 (コンクリート) → 側壁 → 入口・出口の枠
export function drawTunnels(r, ctx, P) {
  const [vx0, vy0, vx1, vy1] = r._view;
  for (const tu0 of r.world.tunnels) {
    const tu = tu0.chunks.visible(vx0, vy0, vx1, vy1, r.stats);
    if (!tu) continue; // 画面に入らないトンネルは、何も処理しない
    ctx.fillStyle = 'rgba(2,4,12,0.34)';
    ctx.fill(tu.shade);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fill(tu.edgeShade, 'nonzero');
    // 上の構造物: 暗いコンクリートに継ぎ目
    ctx.fillStyle = P.concreteDark;
    ctx.fill(tu.roof, 'nonzero');
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fill(tu.roof, 'nonzero');
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1.6;
    ctx.stroke(tu.joints);
    // 側壁: 明るめのコンクリートの面 (上から見ると細い帯) と、立体感の縁
    ctx.fillStyle = '#7b7d82';
    ctx.fill(tu.wall, 'nonzero');
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 0.9;
    ctx.stroke(tu.seams);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1.2;
    ctx.stroke(tu.wall);
    // 入口・出口の枠
    ctx.fillStyle = '#9b9a93';
    ctx.fill(tu.portals, 'nonzero');
    ctx.strokeStyle = 'rgba(20,20,22,0.7)';
    ctx.lineWidth = 2;
    ctx.stroke(tu.portals);
  }
}

// トンネルの天井の照明: 夜の暗さの上に、加算で光らせる。細い明るい線の周りに、幅の違う弱い線を重ねてなめらかに広げる
export function drawTunnelLights(r, ctx, m) {
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt';
  const layers = [
    [64, 0.025, '255,170,80'],
    [44, 0.03, '255,176,90'],
    [28, 0.04, '255,186,100'],
    [14, 0.06, '255,200,120'],
    [6, 0.12, '255,226,170'],
    [1.8, 0.8, '255,244,210'],
  ];
  const [vx0, vy0, vx1, vy1] = r._view;
  for (const tu0 of r.world.tunnels) {
    const tu = tu0.chunks.visible(vx0, vy0, vx1, vy1);
    if (!tu) continue;
    for (const [w, a, c] of layers) {
      ctx.strokeStyle = `rgba(${c},${a})`;
      ctx.lineWidth = w;
      ctx.stroke(tu.bars);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}
