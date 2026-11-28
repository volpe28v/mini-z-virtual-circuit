// 地下駐車場: 床の駐車枠・駐車している車・柱・天井の蛍光灯の位置。
// r は Renderer。
import { mulberry32 } from '../rng.js';

// 地下駐車場: 通路の両側の駐車車両と、5 番の目に並ぶ柱。固定の種で作るので毎回同じ
export function buildGarage(r, half, W) {
  const t = r.track;
  const depth = 110; // 駐車枠の奥行き (mm)
  const margin = 8;
  const stall = 62; // 駐車枠の幅 (mm)
  const rnd = mulberry32(77031);
  const COLORS = ['#c9ccd2', '#2b2e36', '#8d1f26', '#d9d6cc', '#27456e', '#5b6068', '#b58a2a', '#e8e8ea'];
  const bodies = COLORS.map(() => new Path2D());
  const roofs = new Path2D();
  const glass = new Path2D();
  const lines = new Path2D();
  const stripe = (p, cx, cy, ux, uy, vx, vy, hu, hv) => {
    // 中心 (cx, cy)、u 方向の半長 hu、v 方向の半長 hv の長方形
    p.moveTo(cx - ux * hu - vx * hv, cy - uy * hu - vy * hv);
    p.lineTo(cx + ux * hu - vx * hv, cy + uy * hu - vy * hv);
    p.lineTo(cx + ux * hu + vx * hv, cy + uy * hu + vy * hv);
    p.lineTo(cx - ux * hu + vx * hv, cy - uy * hu + vy * hv);
    p.closePath();
  };
  const sc = t.course.scale;
  const pillars = [];
  for (const [px, py] of t.course.pillars || []) pillars.push(px * sc, py * sc);
  const near = Math.round(130 / t.ds);
  const skip = Math.round(stall / t.ds);
  const off = half + margin + depth / 2;
  let count = 0;
  for (let i = 0; i < t.N; i += skip) {
    // 直線部だけ (曲がりの途中には置かない)
    let straight = true;
    for (let d = -22; d <= 22; d += 4) {
      if (Math.abs(t.kappa[(i + d + t.N) % t.N]) > 1 / 2500) {
        straight = false;
        break;
      }
    }
    if (!straight) continue;
    const tx = Math.cos(t.theta[i]);
    const ty = Math.sin(t.theta[i]);
    for (const side of [-1, 1]) {
      const cx = t.x[i] + r.nx[i] * side * off;
      const cy = t.y[i] + r.ny[i] * side * off;
      // 他の通路 (弧の距離が離れた中心線) までの最短距離
      let dmin = Infinity;
      for (let j = 0; j < t.N; j += 2) {
        let dj = Math.abs(j - i);
        dj = Math.min(dj, t.N - dj);
        if (dj < near) continue;
        const dd = Math.hypot(t.x[j] - cx, t.y[j] - cy);
        if (dd < dmin) dmin = dd;
      }
      if (dmin < half + depth / 2 + 4) continue; // 隣の通路に重なる
      let hitPillar = false;
      for (let p = 0; p < pillars.length; p += 2) {
        if (Math.hypot(pillars[p] - cx, pillars[p + 1] - cy) < 85) hitPillar = true;
      }
      if (hitPillar) continue;
      // 駐車枠の白線 (道路の端から奥へ)
      const lx = t.x[i] + r.nx[i] * side * (half + margin) + tx * (stall / 2);
      const ly = t.y[i] + r.ny[i] * side * (half + margin) + ty * (stall / 2);
      lines.moveTo(lx, ly);
      lines.lineTo(lx + r.nx[i] * side * depth, ly + r.ny[i] * side * depth);
      if (rnd() < 0.18) continue; // 空き枠
      const ci = Math.floor(rnd() * COLORS.length);
      const nose = rnd() < 0.5 ? 1 : -1; // 頭から入れた車と、バックで入れた車
      const hl = depth / 2 - 2; // 車の半長 (通路に直角)
      const hw = (stall - 8) / 2; // 車の半幅
      // 車の向きは、通路に直角 (u = 通路の外向き、v = 通路方向)
      const ux = r.nx[i] * side;
      const uy = r.ny[i] * side;
      stripe(bodies[ci], cx, cy, ux, uy, tx, ty, hl, hw);
      stripe(roofs, cx - ux * nose * hl * 0.05, cy - uy * nose * hl * 0.05, ux, uy, tx, ty, hl * 0.42, hw * 0.78);
      stripe(glass, cx + ux * nose * hl * 0.5, cy + uy * nose * hl * 0.5, ux, uy, tx, ty, hl * 0.13, hw * 0.74);
      stripe(glass, cx - ux * nose * hl * 0.5, cy - uy * nose * hl * 0.5, ux, uy, tx, ty, hl * 0.1, hw * 0.7);
      count++;
    }
  }
  return { bodies, colors: COLORS, roofs, glass, lines, pillars, count, depth };
}

// 地下駐車場の床: 駐車枠の線、駐車している車。柱は縁石のあとで描く (_drawPillars)
export function drawGarageFloor(r, ctx, g) {
  ctx.lineCap = 'butt';
  ctx.strokeStyle = 'rgba(232,232,224,0.5)';
  ctx.lineWidth = 1.4;
  ctx.stroke(g.lines);
  // 影 (少しずらした暗い塊) → 車体 → ルーフ → ガラス
  ctx.save();
  ctx.translate(3, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (const p of g.bodies) ctx.fill(p);
  ctx.restore();
  for (let i = 0; i < g.bodies.length; i++) {
    ctx.fillStyle = g.colors[i];
    ctx.fill(g.bodies[i]);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.fill(g.roofs);
  ctx.fillStyle = 'rgba(14,18,26,0.86)';
  ctx.fill(g.glass);
}

export function drawPillars(r, ctx, g) {
  const S = 58; // 柱の一辺 (mm)
  for (let i = 0; i < g.pillars.length; i += 2) {
    const x = g.pillars[i];
    const y = g.pillars[i + 1];
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x - S / 2 + 4, y - S / 2 + 4, S, S);
    ctx.fillStyle = '#8b8d92';
    ctx.fillRect(x - S / 2, y - S / 2, S, S);
    ctx.fillStyle = '#e0b01c';
    for (const [dx, dy] of [[-S / 2, -S / 2], [S / 2 - 6, -S / 2], [-S / 2, S / 2 - 6], [S / 2 - 6, S / 2 - 6]]) {
      ctx.fillRect(x + dx, y + dy, 6, 6);
    }
    ctx.strokeStyle = 'rgba(40,40,44,0.7)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - S / 2, y - S / 2, S, S);
  }
}
