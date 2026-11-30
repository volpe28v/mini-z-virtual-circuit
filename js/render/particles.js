// 煙の粒と、着地の火花。
// r は Renderer。
import { smokeAlpha, smokeSize } from '../smoke.js';
import { drawMangaSmoke, drawMangaSparks } from './manga.js';

// 着地の火花: 夜の暗さの上に、加算で明るく描く。細かい粒を大量に、粒ごとに明るさと長さを変える。
// 線の太さは 0.6〜1.4mm (画面で数 px) の細い線 + 先端の小さな点。明るさを 4 段階にまとめて、描画の呼び出しを減らす
export function drawSparks(r, ctx, m) {
  const S = r.smoke;
  if (S.sparkCount === 0) return;
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  if (r.theme === 'manga') {
    drawMangaSparks(ctx, S);
    return;
  }
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const LV = 4;
  for (let lv = 0; lv < LV; lv++) {
    const lo = lv / LV;
    const hi = (lv + 1) / LV;
    const aMid = (lo + hi) / 2;
    const glow = new Path2D();
    const core = new Path2D();
    const heads = new Path2D();
    let any = false;
    for (let i = 0; i < S.sx.length; i++) {
      if (S.slife[i] <= 0) continue;
      const fade = 1 - S.sage[i] / S.slife[i];
      const t = Math.min(1, 1.5 * fade) * (0.45 + 0.55 * S.sbr[i]);
      if (t < lo || t >= hi + (lv === LV - 1 ? 1 : 0)) continue;
      any = true;
      const x = S.sx[i];
      const y = S.sy[i];
      const len = 0.03 + 0.03 * S.sbr[i];
      const tx = x - S.svx[i] * len;
      const ty = y - S.svy[i] * len;
      glow.moveTo(x, y);
      glow.lineTo(tx, ty);
      core.moveTo(x, y);
      core.lineTo(x + (tx - x) * 0.5, y + (ty - y) * 0.5);
      if (S.sbr[i] > 0.6) {
        heads.moveTo(x + 0.9, y);
        heads.arc(x, y, 0.9, 0, 6.2832);
      }
    }
    if (!any) continue;
    ctx.strokeStyle = `rgba(255,130,35,${Math.min(1, aMid * 0.95 + 0.1).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.stroke(glow);
    ctx.strokeStyle = `rgba(255,236,170,${Math.min(1, aMid + 0.1).toFixed(3)})`;
    ctx.lineWidth = 0.65;
    ctx.stroke(core);
    ctx.fillStyle = `rgba(255,248,215,${Math.min(1, aMid + 0.1).toFixed(3)})`;
    ctx.fill(heads);
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function drawSmoke(r, ctx, cam, viewR, wet = 0) {
  const S = r.smoke;
  if (r.theme === 'manga') {
    drawMangaSmoke(r, ctx, cam, viewR);
    return;
  }
  const sprite = wet > 0.3 ? r.spraySprite : r.smokeSprite;
  for (let i = 0; i < S.cap; i++) {
    if (!S.alive(i)) continue;
    const a = smokeAlpha(S, i);
    if (a < 0.01) continue;
    const rad = smokeSize(S, i);
    // 視野の外は描かない
    if (Math.abs(S.x[i] - cam.px) > viewR + rad || Math.abs(S.y[i] - cam.py) > viewR + rad) continue;
    ctx.globalAlpha = a;
    ctx.drawImage(sprite, S.x[i] - rad, S.y[i] - rad, rad * 2, rad * 2);
  }
  ctx.globalAlpha = 1;
}
