// 診断・確認用: 俯瞰のときの車の印、仮想車両 (デバッグ)。
// r は Renderer。
import { cameraMatrix, carGeometry } from '../camera.js';

// 俯瞰のとき、車の現在位置と向きを赤い三角で示す
export function drawOverviewCar(r, ctx, cam, v) {
  const m = cameraMatrix(cam, r.pr);
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.translate(v.position.x, v.position.y);
  ctx.rotate(v.heading);
  ctx.fillStyle = 'rgba(255,70,70,0.95)';
  ctx.beginPath();
  ctx.moveTo(60, 0);
  ctx.lineTo(-40, -32);
  ctx.lineTo(-40, 32);
  ctx.closePath();
  ctx.fill();
}

export function drawDebugCar(r, ctx, cam, st, v) {
  const k = cam.k;
  ctx.setTransform(r.pr, 0, 0, r.pr, 0, 0);
  ctx.save();
  ctx.translate(cam.ax, cam.ay);
  const L = st.carLength * k;
  const Wd = st.carWidth * k;
  ctx.fillStyle = 'rgba(255,70,70,0.22)';
  ctx.strokeStyle = 'rgba(255,90,90,0.95)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(-Wd / 2, -L / 2, Wd, L);
  ctx.fill();
  ctx.stroke();
  // 車輪は車両の長さ・幅の設定に追従する
  const g = carGeometry(st.carLength, st.carWidth);
  const wx = (g.track / 2) * k;
  const wy = (g.wheelbase / 2) * k;
  const tw = g.wheelW * k;
  const th = g.wheelH * k;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) ctx.strokeRect(sx * wx - tw / 2, sy * wy - th / 2, tw, th);
  }
  // 車体の前方 (上)
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -L / 2 - 14);
  ctx.stroke();
  // 進行方向 (車体基準では上から -driftAngle だけ回る)
  const ang = -Math.PI / 2 - v.driftAngle;
  ctx.strokeStyle = 'rgba(80,220,255,0.95)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(ang) * 90 * k, Math.sin(ang) * 90 * k);
  ctx.stroke();
  ctx.restore();
}
