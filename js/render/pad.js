// ドリフトトラック (DDL M): ペイント・ひび割れ・周囲 (js/padart.js)、走り込んだ路面の渦 (焼き込み)、擦れた白い破線。
// r は Renderer。
import { buildPadArt, drawPadArt } from '../padart.js';
import { mulberry32 } from '../rng.js';
import { off } from './geometry.js';

const PAD_LINE = 85; // ドリフトトラックの白い破線: 走行ラインの中心から左右 (mm)

// ドリフトトラック: ペイント・ひび割れ・周囲 (padart.js)、走り込んだ路面の渦 (焼き込み)、擦れた白い破線
export function buildPad(r) {
  const t = r.track;
  const S = t.course.scale;
  const rnd = mulberry32(20241128);
  const margin = t.course.matMargin || 0;
  const art = buildPadArt(S, 1.6, margin);
  const [MW0, MH0] = art.mat;
  const MW = MW0 + 2 * margin; // 余白を含めたマットの大きさ
  const MH = MH0 + 2 * margin;
  // 走り込んだ路面の渦: 低い解像度 (0.6 画素 / mm) の画像に、走行ラインに沿う細い黒ずみの筋を重ねる。拡大するとぼけるので、ちょうどよい柔らかさ
  const K = 0.6;
  const sw = document.createElement('canvas');
  sw.width = Math.ceil(MW * K);
  sw.height = Math.ceil(MH * K);
  const g = sw.getContext('2d');
  g.scale(K, K);
  g.translate(margin, margin); // 余白の分だけ、世界の (-margin, -margin) が画像の左上
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const N = t.N;
  const step = 3;
  const streak = (d0, w, alpha, from, len, f1, f2, p1, p2) => {
    g.strokeStyle = `rgba(0,0,0,${alpha.toFixed(3)})`;
    g.lineWidth = w;
    g.beginPath();
    for (let k = 0; k <= len; k += step) {
      const i = (from + k) % N;
      const d = d0 + 22 * Math.sin(k * f1 + p1) + 12 * Math.sin(k * f2 + p2);
      const x = t.x[i] + r.nx[i] * d;
      const y = t.y[i] + r.ny[i] * d;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  };
  for (const [w, a] of [[520, 0.02], [380, 0.025], [260, 0.03]]) streak(0, w, a, 0, N, 0, 0, 0, 0); // 全体の暗さ
  for (let n = 0; n < 260; n++) {
    const d0 = (rnd() + rnd() + rnd() - 1.5) * 300; // 中心に多く、外へ薄く
    const len = Math.round((0.2 + rnd() * 0.8) * N);
    streak(d0, 6 + rnd() * 40, 0.01 + rnd() * 0.04, Math.floor(rnd() * N), len, 0.004 + rnd() * 0.01, 0.015 + rnd() * 0.02, rnd() * 6.28, rnd() * 6.28);
  }
  // 濃い染みと薄い染み
  for (let n = 0; n < 90; n++) {
    const i = Math.floor(rnd() * N);
    const d = (rnd() - 0.5) * 420;
    const x = t.x[i] + r.nx[i] * d;
    const y = t.y[i] + r.ny[i] * d;
    const rad = 50 + rnd() * 130;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const dark = rnd() < 0.7;
    gr.addColorStop(0, dark ? `rgba(0,0,0,${(0.05 + rnd() * 0.07).toFixed(3)})` : `rgba(170,170,170,${(0.03 + rnd() * 0.04).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, 2 * rad, 2 * rad);
  }
  // 擦れた白い破線: 長さ・間隔・濃さをばらつかせる (濃さ 3 段階に分けて、それぞれ 1 本の Path2D)
  const dashes = (d, include) => {
    const b = [new Path2D(), new Path2D(), new Path2D()];
    let i = 0;
    while (i < N) {
      if (!include(i)) {
        i++;
        continue;
      }
      const end = Math.min(N, i + Math.round((38 + rnd() * 26) / t.ds));
      const p = b[Math.floor(rnd() * 3)];
      let first = true;
      for (let j = i; j < end && include(j); j++) {
        off(r, p, j, d, first);
        first = false;
      }
      i = end + Math.round((24 + rnd() * 24) / t.ds);
    }
    return b;
  };
  // 写真の位置の区間 (Track.padLines)。基本は外側の 1 本で、中央ラインが部分的に入る
  const groups = t.padLines.map((l) => {
    const inRange = (i) => (l.i0 <= l.i1 ? i >= l.i0 && i <= l.i1 : i >= l.i0 || i <= l.i1);
    return dashes(l.side * (l.d || PAD_LINE), inRange);
  });
  return { art, S, swirl: sw, dashes: groups.flatMap((b) => b.map((p, i) => [p, i])) };
}

export function drawPadFloor(r, ctx, pad, P) {
  drawPadArt(ctx, pad.art, P);
  // 走り込んだ路面の渦 (ペイントの上にもかぶる)
  const [MW0, MH0] = pad.art.mat;
  const m = pad.art.margin;
  ctx.drawImage(pad.swirl, -m, -m, MW0 + 2 * m, MH0 + 2 * m);
  // 擦れた白い破線 (マットの外には引かない: 外側の線がマットの端を越える所は、端で切れる)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-m, -m, MW0 + 2 * m, MH0 + 2 * m);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [p, level] of pad.dashes) {
    ctx.strokeStyle = `rgba(236,236,228,${[0.5, 0.68, 0.86][level]})`;
    ctx.lineWidth = 3 + level * 0.45;
    ctx.stroke(p);
  }
  ctx.restore();
}
