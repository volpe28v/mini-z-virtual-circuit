// 漫画の演出を描く: 擬音の文字、スピード線・集中線、コマ風の決めカット。状態は js/manga-fx.js。
// 画像の素材は使わず、文字はシステムのフォントを一度だけ offscreen canvas に描いて使い回す。
import { cameraMatrix } from '../camera.js';
import { mulberry32 } from '../rng.js';
import { FOCUS_TIME, PANEL_TIME } from '../manga-fx.js';

const INK = '#141416';
const FONT = '900 112px "Hiragino Kaku Gothic StdN", "Hiragino Sans", "Noto Sans JP", sans-serif';
const TEXT = { scream: 'ギャアア', clunk: 'ガコッ' };
const CHAR_MM = 17; // 擬音の 1 文字の大きさ
const CELL = 140; // 1 文字ぶんの offscreen の大きさ (px)

// 縦書きの擬音: 太い黒の縁と白い中身。1 文字ずつ少し傾けて手描き風にする
function makeWord(text) {
  const chars = [...text];
  const c = document.createElement('canvas');
  c.width = CELL;
  c.height = CELL * chars.length;
  const g = c.getContext('2d');
  g.font = FONT;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  chars.forEach((ch, i) => {
    g.save();
    g.translate(CELL / 2, CELL * (i + 0.5));
    g.rotate((i % 2 ? 1 : -1) * 0.11);
    g.transform(1, 0, -0.16, 1, 0, 0);
    g.strokeStyle = INK;
    g.lineWidth = 22;
    g.strokeText(ch, 0, 0);
    g.fillStyle = '#fff';
    g.fillText(ch, 0, 0);
    g.restore();
  });
  return c;
}

// 線の図形 (画面の px)。3 種類を作っておき、入れ替えて動いて見せる
function makeLines(W, H) {
  const speed = [];
  const focus = [];
  const cx = W / 2;
  const cy = H * 0.6;
  const far = Math.hypot(W, H);
  for (let v = 0; v < 3; v++) {
    const rnd = mulberry32(900 + v);
    const s = new Path2D();
    for (let i = 0; i < 26; i++) {
      // 左右の端の 16% に、上下に流れる細い三角
      const x = (i % 2 ? 1 - rnd() * 0.16 : rnd() * 0.16) * W;
      const y = rnd() * H;
      const len = (0.1 + rnd() * 0.22) * H;
      const wid = (0.002 + rnd() * 0.006) * W;
      s.moveTo(x, y);
      s.lineTo(x + wid, y + len * 0.3);
      s.lineTo(x, y + len);
      s.closePath();
    }
    speed.push(s);
    const f = new Path2D();
    for (let i = 0; i < 90; i++) {
      const a = ((i + rnd() * 0.8) / 90) * Math.PI * 2;
      const c = Math.cos(a);
      const n = Math.sin(a);
      // 中央の車体のまわりは空ける
      const k = 0.78 + rnd() * 0.3;
      const x0 = cx + c * W * 0.5 * k;
      const y0 = cy + n * H * 0.46 * k;
      const wid = 0.006 + rnd() * 0.012;
      f.moveTo(x0, y0);
      f.lineTo(cx + Math.cos(a - wid) * far, cy + Math.sin(a - wid) * far);
      f.lineTo(cx + Math.cos(a + wid) * far, cy + Math.sin(a + wid) * far);
      f.closePath();
    }
    focus.push(f);
  }
  return { W, H, speed, focus };
}

function circle(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
}

function line(g, x0, y0, x1, y1) {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}

function caption(g, text, x, y, size) {
  g.font = FONT.replace('112px', `${size}px`);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = '#fff';
  g.lineWidth = size * 0.22;
  g.strokeText(text, x, y);
  g.fillStyle = INK;
  g.fillText(text, x, y);
}

// コマの中身 (幅 400 × 高さ 200 の座標)。t は 0〜1 の経過
const PANELS = {
  // 回転計: 針がレッドゾーンへ振れる
  tacho(g, t) {
    const x = 140;
    const y = 128;
    g.lineWidth = 7;
    circle(g, x, y, 112);
    g.stroke();
    g.lineWidth = 4;
    const at = (v) => Math.PI * (0.8 + 1.4 * v);
    for (let i = 0; i <= 10; i++) {
      const a = at(i / 10);
      line(g, x + Math.cos(a) * 88, y + Math.sin(a) * 88, x + Math.cos(a) * 106, y + Math.sin(a) * 106);
    }
    g.lineWidth = 18;
    g.beginPath();
    g.arc(x, y, 80, at(0.8), at(1));
    g.stroke();
    const a = at(Math.min(0.97, 0.35 + 0.9 * t) + Math.sin(t * 90) * 0.012);
    g.lineWidth = 9;
    line(g, x, y, x + Math.cos(a) * 98, y + Math.sin(a) * 98);
    circle(g, x, y, 13);
    g.fill();
    caption(g, 'フオォン', 320, 62, 38);
  },
  // シフトノブ: ゲートの中を動く
  shift(g, t) {
    g.lineWidth = 12;
    for (const x of [70, 130, 190]) line(g, x, 46, x, 154);
    line(g, 70, 100, 190, 100);
    const u = Math.min(1, t * 3);
    const x = u < 0.5 ? 70 + 120 * u : 130;
    const y = u < 0.5 ? 100 : 100 - 108 * (u - 0.5);
    circle(g, x, y, 28);
    g.fillStyle = '#fff';
    g.fill();
    g.lineWidth = 8;
    g.stroke();
    g.fillStyle = INK;
    caption(g, 'ガコン', 300, 100, 54);
  },
  // 溝に落ちたタイヤ: 回りながら火花を散らす
  gutter(g, t) {
    g.lineWidth = 6;
    line(g, 0, 140, 400, 140);
    g.fillRect(90, 140, 120, 36);
    g.save();
    g.translate(150, 108);
    circle(g, 0, 0, 62);
    g.fill();
    g.rotate(t * 18);
    g.strokeStyle = '#fff';
    circle(g, 0, 0, 34);
    g.stroke();
    for (let i = 0; i < 5; i++) {
      g.rotate((Math.PI * 2) / 5);
      line(g, 0, 0, 34, 0);
    }
    g.restore();
    const rnd = mulberry32(100 + Math.floor(t * 20));
    g.lineWidth = 4;
    for (let i = 0; i < 22; i++) {
      const a = -0.05 - rnd() * 0.9;
      const d = 20 + rnd() * 140;
      line(g, 200 + Math.cos(a) * d * 0.5, 150 + Math.sin(a) * d * 0.5, 200 + Math.cos(a) * d, 150 + Math.sin(a) * d);
    }
    caption(g, 'ガリッ', 318, 52, 46);
  },
};

// コマは画面の上部の右側 (実物の車体に隠れず、左上の操作ボタンに重ならない)
function drawPanel(ctx, panel, W, H) {
  const w = W * 0.5;
  const h = Math.min(w / 2, H * 0.2);
  const t = panel.age / PANEL_TIME;
  const slide = Math.max(0, 1 - panel.age / 0.12);
  const x = W - w - W * 0.025 + slide * (w + W * 0.03);
  const y = H * 0.025;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.fillStyle = '#f4f2ec';
  ctx.fill();
  ctx.save();
  ctx.clip();
  const s = Math.min(w / 400, h / 200);
  ctx.translate((w - 400 * s) / 2, (h - 200 * s) / 2);
  ctx.scale(s, s);
  ctx.fillStyle = INK;
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  PANELS[panel.type](ctx, t);
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(3, W * 0.007);
  ctx.strokeRect(0, 0, w, h);
  ctx.restore();
}

// ブラーの残像が乗らないよう、本画面へ最後に描く
export function drawMangaFx(r, ctx, cam, fx) {
  const W = r.canvas.width;
  const H = r.canvas.height;
  const words = (r._words ||= { scream: makeWord(TEXT.scream), clunk: makeWord(TEXT.clunk) });
  if (!r._lines || r._lines.W !== W || r._lines.H !== H) r._lines = makeLines(W, H);
  const v = Math.floor(fx.time * 12) % 3;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = INK;
  if (fx.focus > 0) {
    ctx.globalAlpha = 0.75 * Math.min(1, fx.focus / (FOCUS_TIME * 0.4));
    ctx.fill(r._lines.focus[v]);
  } else if (fx.speed > 0) {
    ctx.globalAlpha = 0.6 * fx.speed;
    ctx.fill(r._lines.speed[v]);
  }

  const m = cameraMatrix(cam, r.pr);
  const s = CHAR_MM / CELL;
  for (const w of fx.words) {
    const img = words[w.kind];
    const pop = 1 + 0.35 * Math.max(0, 1 - w.age / 0.1); // 出た瞬間に少し大きい
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.translate(w.x, w.y);
    ctx.rotate(w.angle);
    ctx.scale(s * pop, s * pop);
    ctx.globalAlpha = Math.min(1, (w.life - w.age) / 0.3);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (fx.panel) drawPanel(ctx, fx.panel, W, H);
}
