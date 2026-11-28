// 夜・夕方の光 (全画面の暗さ、ヘッドライト、街灯・蛍光灯の光だまり)、雨 (粒・波紋・水煙)。
// r は Renderer。
import { inTunnel } from './tunnel.js';

// 夕方・夜: 全体を暗く色づけ (ヘッドライトの届く範囲だけ明るく残す)、街灯の光だまり、濡れた路面への反射
export function drawLighting(r, ctx, cam, st, w, viewR, m, wet, simple = false) {
  const dark = Math.min(1, Math.max(0, st.dark || 0));
  const warm = Math.min(1, Math.max(0, st.warm || 0));
  if (dark < 0.01 && warm < 0.01) return;
  const k = cam.k * r.pr;
  const W = r.canvas.width;
  const H = r.canvas.height;
  const on = Math.min(1, Math.max(0, (dark - 0.3) / 0.5)); // ヘッドライトの点き具合

  // 色: 夜は暗い青、夕焼け・朝焼けは赤みを混ぜる。暗さ (alpha) と色味は 1 回の塗りにまとめる
  const wm = warm / (warm + dark * 0.8 + 1e-6);
  const col = [8 + 142 * wm, 14 + 50 * wm, 36 - 6 * wm].map((v) => Math.round(v));
  const a = Math.min(0.88, 0.86 * dark + 0.18 * warm);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 光の中心: 車の前方 (画面の上) 約 120mm
  const cx = cam.ax * r.pr;
  const cy = cam.ay * r.pr - 120 * k;
  if (simple) {
    // 軽量表示: 全画面のグラデーションをやめ、単色の半透明で暗くするだけ (単色の塗りはほぼ無料)。ヘッドライトの光だまりも省く
    ctx.fillStyle = `rgba(${col},${(a * (1 - 0.35 * on)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 200 * k);
    const aIn = a * (1 - 0.7 * on);
    g.addColorStop(0, `rgba(${col},${aIn.toFixed(3)})`);
    g.addColorStop(1, `rgba(${col},${a.toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  ctx.globalCompositeOperation = 'lighter';
  // ヘッドライトの光 (暖色) と、濡れた路面への縦長の反射
  if (on > 0.01 && !simple) {
    const bx = cam.ax * r.pr;
    const by = cam.ay * r.pr - 110 * k;
    const rr = 170 * k;
    const hg = ctx.createRadialGradient(bx, by, 0, bx, by, rr);
    hg.addColorStop(0, `rgba(255,238,200,${(0.22 * on).toFixed(3)})`);
    hg.addColorStop(1, 'rgba(255,238,200,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(bx - rr, by - rr, 2 * rr, 2 * rr);
    if (wet > 0.05) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(0.28, 1);
      const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, rr * 1.1);
      sg.addColorStop(0, `rgba(210,230,255,${(0.34 * on * wet).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(210,230,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(-rr * 1.2, -rr * 1.2, rr * 2.4, rr * 2.4);
      ctx.restore();
    }
  }
  // 街灯の光だまり (路面に固定、路面と一緒に流れる)。濡れていると強く反射する
  const lampA = Math.min(1, dark * 1.3) * (0.55 + 0.45 * wet);
  if (st.indoor && lampA > 0.02) {
    // 天井の蛍光灯: 通路に沿って細長い、青白い光だまり。ときどき短くちらつく
    const t = performance.now() / 1000;
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const L = w.lamps;
    const RX = 105;
    const RY = 70;
    for (let i = 0, n = 0; i < L.length; i += 3, n++) {
      if (Math.abs(L[i] - cam.px) > viewR + RX || Math.abs(L[i + 1] - cam.py) > viewR + RX) continue;
      const flick = (t * 2.3 + n * 1.713) % 9 < 0.1 ? 0.35 : 1;
      ctx.globalAlpha = lampA * 0.8 * flick;
      ctx.save();
      ctx.translate(L[i], L[i + 1]);
      ctx.rotate(L[i + 2]);
      ctx.drawImage(r.glowCoolSprite, -RX, -RY, 2 * RX, 2 * RY);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  } else if (lampA > 0.02) {
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.globalAlpha = lampA;
    const R = 80 * (1 + 0.25 * wet);
    const L = w.lamps;
    for (let i = 0; i < L.length; i += 2) {
      if (Math.abs(L[i] - cam.px) > viewR + R || Math.abs(L[i + 1] - cam.py) > viewR + R) continue;
      ctx.drawImage(r.glowSprite, L[i] - R, L[i + 1] - R, 2 * R, 2 * R);
    }
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
}

// 雨粒が路面に当たってできる波紋。路面 (ワールド座標) に固定されていて、路面と一緒に流れる。
// ワールドを格子に区切り、格子ごとに「いつ・どこに落ちるか」を位置と時刻から決める (状態を持たない)
export function drawRain(r, ctx, cam, viewR, wet) {
  const C = 34; // 格子の大きさ (mm)
  const t = performance.now() / 1000;
  const hash = (x, y, z) => {
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const groups = [new Path2D(), new Path2D(), new Path2D()];
  const x0 = Math.floor((cam.px - viewR) / C);
  const x1 = Math.floor((cam.px + viewR) / C);
  const y0 = Math.floor((cam.py - viewR) / C);
  const y1 = Math.floor((cam.py + viewR) / C);
  const hasTunnel = r.world.tunnels.length > 0;
  const density = Math.min(1, 0.9 * wet); // wet は降り方 (rain)
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (hash(gx, gy, 1) > density) continue; // 雨が弱いと、落ちる格子が少ない
      const period = 0.8 + hash(gx, gy, 2) * 0.9;
      const ph = t / period + hash(gx, gy, 3);
      const cyc = Math.floor(ph);
      const f = ph - cyc;
      if (f > 0.7) continue; // 波紋が消えたあとは、次の雨粒まで空く
      const u = f / 0.7;
      const x = (gx + hash(gx, gy, 10 + cyc)) * C;
      const y = (gy + hash(gx, gy, 20 + cyc)) * C;
      if (hasTunnel && inTunnel(r, x, y)) continue; // トンネルの中は雨が降らない
      const rad = 0.8 + 4.6 * u; // 実物の雨粒の波紋ぐらい (数 mm)
      const g = groups[Math.min(2, Math.floor(u * 3))];
      g.moveTo(x + rad, y);
      g.arc(x, y, rad, 0, Math.PI * 2);
    }
  }
  ctx.lineWidth = 1.3 / cam.k;
  const al = [0.32, 0.2, 0.09];
  for (let g = 0; g < 3; g++) {
    ctx.strokeStyle = `rgba(215,228,245,${al[g]})`;
    ctx.stroke(groups[g]);
  }
}
