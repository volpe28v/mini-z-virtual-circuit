// 漫画の演出を描く: 擬音の文字、スピード線・集中線、コマ風の決めカット。状態は js/manga-fx.js。
// 画像の素材は使わず、文字はシステムのフォントを一度だけ offscreen canvas に描いて使い回す。
import { cameraMatrix } from '../camera.js';
import { mulberry32 } from '../rng.js';
import { FOCUS_TIME, PANEL_TIME } from '../manga-fx.js';

const INK = '#141416';
const FONT = '900 112px "Hiragino Kaku Gothic StdN", "Hiragino Sans", "Noto Sans JP", sans-serif';
const TEXT = { scream: 'ギャアア', clunk: 'ガコッ', wind: 'ビュウウ', echo: 'ゴォォォ', narrow: 'ヒュッ', flick: 'キュッ', fly: 'フワッ', land: 'ドンッ' };
const CHAR_MM = 20; // 擬音の 1 文字の大きさ
const CELL = 140; // 1 文字ぶんの offscreen の大きさ (px)

// 描いた絵の画素を、なめらかな乱数だけずらして、フォントの整った輪郭を手描きのようにがたつかせる (一度だけ)
function roughen(c, amp, grain, seed) {
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  const src = g.getImageData(0, 0, W, H);
  const out = g.createImageData(W, H);
  const from = new Uint32Array(src.data.buffer);
  const to = new Uint32Array(out.data.buffer);
  const cols = Math.ceil(W / grain) + 2;
  const rows = Math.ceil(H / grain) + 2;
  const rnd = mulberry32(seed);
  const field = () => Float32Array.from({ length: cols * rows }, () => (rnd() - 0.5) * 2 * amp);
  const fx = field();
  const fy = field();
  const at = (f, x, y) => {
    const u = x / grain;
    const v = y / grain;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = f[j * cols + i] + (f[j * cols + i + 1] - f[j * cols + i]) * (u - i);
    const b = f[(j + 1) * cols + i] + (f[(j + 1) * cols + i + 1] - f[(j + 1) * cols + i]) * (u - i);
    return a + (b - a) * (v - j);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = Math.round(x + at(fx, x, y));
      const sy = Math.round(y + at(fy, x, y));
      if (sx >= 0 && sx < W && sy >= 0 && sy < H) to[y * W + x] = from[sy * W + sx];
    }
  }
  g.putImageData(out, 0, 0);
  return c;
}

// 縦書きの擬音: 太い筆の縁と白い中身。1 文字ずつ大きさと傾きを変え、勢いの線を添える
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
    g.translate(CELL / 2 + (i % 2 ? 5 : -5), CELL * (i + 0.5));
    g.rotate((i % 2 ? 1 : -1) * 0.14);
    g.transform(1, 0, -0.2, 1, 0, 0);
    const grow = 1.08 - 0.07 * i; // 書き出しが大きく、だんだん小さく
    g.scale(grow, grow);
    g.strokeStyle = INK;
    g.lineWidth = 13;
    g.strokeText(ch, 0, 0);
    g.lineWidth = 8;
    g.strokeText(ch, 4, 5); // 縁の片側を太らせる
    g.fillStyle = '#fff';
    g.fillText(ch, 0, 0);
    g.restore();
  });
  return roughen(c, 3, 16, 31 + chars.length);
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

// コマの中の線は、震える線を 2 回なぞる。震え方は 1 秒に 8 回描き変える (手描きのアニメのように)
let jitter = mulberry32(1);

function wobbly(g, points, amp = 2.4) {
  const width = g.lineWidth;
  for (let pass = 0; pass < 2; pass++) {
    g.lineWidth = pass ? width * 0.4 : width;
    g.beginPath();
    points.forEach(([x, y], i) => {
      const jx = x + (jitter() - 0.5) * 2 * amp;
      const jy = y + (jitter() - 0.5) * 2 * amp;
      if (i === 0) g.moveTo(jx, jy);
      else g.lineTo(jx, jy);
    });
    g.stroke();
  }
  g.lineWidth = width;
}

function arcPoints(x, y, r, a0, a1) {
  const n = Math.max(4, Math.ceil((Math.abs(a1 - a0) * r) / 22));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });
}

const ring = (g, x, y, r) => wobbly(g, arcPoints(x, y, r, -0.2, Math.PI * 2));

function disc(g, x, y, r) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function line(g, x0, y0, x1, y1) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 30));
  wobbly(g, Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]));
}

const captions = new Map();
function caption(g, text, x, y, size) {
  let c = captions.get(text);
  if (!c) {
    c = document.createElement('canvas');
    c.width = size * (text.length + 1);
    c.height = size * 2;
    const o = c.getContext('2d');
    o.font = FONT.replace('112px', `${size}px`);
    o.textAlign = 'center';
    o.textBaseline = 'middle';
    o.lineJoin = 'round';
    o.translate(c.width / 2, c.height / 2);
    o.rotate(-0.09);
    o.transform(1, 0, -0.18, 1, 0, 0);
    o.strokeStyle = INK;
    o.lineWidth = size * 0.24;
    o.strokeText(text, 0, 0);
    o.fillStyle = '#fff';
    o.fillText(text, 0, 0);
    captions.set(text, roughen(c, size * 0.04, size * 0.12, 57));
  }
  g.drawImage(c, x - c.width / 2, y - c.height / 2);
}

// コマの中身 (幅 400 × 高さ 200 の座標)。t は 0〜1 の経過
const PANELS = {
  // 回転計: 針がレッドゾーンへ振れる
  tacho(g, t) {
    const x = 140;
    const y = 128;
    g.lineWidth = 7;
    ring(g, x, y, 112);
    g.lineWidth = 4;
    const at = (v) => Math.PI * (0.8 + 1.4 * v);
    for (let i = 0; i <= 10; i++) {
      const a = at(i / 10);
      line(g, x + Math.cos(a) * 88, y + Math.sin(a) * 88, x + Math.cos(a) * 106, y + Math.sin(a) * 106);
    }
    g.lineWidth = 18;
    wobbly(g, arcPoints(x, y, 80, at(0.8), at(1)));
    const a = at(Math.min(0.97, 0.35 + 0.9 * t) + Math.sin(t * 90) * 0.012);
    g.lineWidth = 9;
    line(g, x, y, x + Math.cos(a) * 98, y + Math.sin(a) * 98);
    disc(g, x, y, 13);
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
    g.fillStyle = '#fff';
    disc(g, x, y, 28);
    g.lineWidth = 8;
    ring(g, x, y, 28);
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
    disc(g, 0, 0, 62);
    g.rotate(t * 18);
    g.strokeStyle = '#fff';
    ring(g, 0, 0, 34);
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
  // ハンドル: 素早く逆へ切る
  steer(g, t) {
    g.save();
    g.translate(140, 112);
    g.rotate(1.1 - 2.2 * Math.min(1, t * 2.5));
    g.lineWidth = 18;
    ring(g, 0, 0, 80);
    g.lineWidth = 12;
    line(g, -76, 8, 76, 8);
    line(g, 0, 8, 0, 76);
    disc(g, 0, 6, 20);
    g.restore();
    g.lineWidth = 6;
    wobbly(g, arcPoints(140, 112, 106, -2.4, -0.9));
    caption(g, 'クッ', 316, 100, 62);
  },
  // ペダル: ブレーキとアクセルを踏み替える (つま先とかかと)
  pedal(g, t) {
    const press = Math.floor(t * 6) % 2;
    for (const [x, w, down] of [[60, 50, 0], [140, 66, 1 - press], [236, 40, press]]) {
      const y = 62 + down * 22;
      g.lineWidth = 8;
      wobbly(g, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y + 86], [x - w / 2, y + 86], [x - w / 2, y]]);
      g.lineWidth = 5;
      for (let k = 20; k < 80; k += 18) line(g, x - w / 2 + 8, y + k, x + w / 2 - 8, y + k);
    }
    caption(g, 'ダダッ', 328, 100, 46);
  },
  // サスペンション: ばねが縮んで受け止める
  suspension(g, t) {
    const squash = 1 - 0.45 * Math.sin(Math.PI * Math.min(1, t * 2));
    const top = 172 - 140 * squash;
    g.lineWidth = 10;
    line(g, 60, top, 220, top);
    line(g, 40, 176, 240, 176);
    const turns = 6;
    wobbly(g, Array.from({ length: turns * 2 + 1 }, (_, i) => [i % 2 ? 190 : 90, top + ((172 - top) * i) / (turns * 2)]));
    g.lineWidth = 5;
    for (const x of [20, 40, 250, 270]) line(g, x, 172, x + (x < 140 ? -14 : 14), 140);
    caption(g, 'ガツン', 330, 80, 46);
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
  jitter = mulberry32(1 + Math.floor(panel.age * 8));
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
  ctx.lineCap = 'round';
  const edge = (x0, y0, x1, y1) => wobbly(ctx, Array.from({ length: 7 }, (_, i) => [x0 + ((x1 - x0) * i) / 6, y0 + ((y1 - y0) * i) / 6]), W * 0.0025);
  edge(-4, 0, w + 5, 0);
  edge(w, -5, w, h + 4);
  edge(w + 4, h, -5, h);
  edge(0, h + 5, 0, -4);
  ctx.restore();
}

// ブラーの残像が乗らないよう、本画面へ最後に描く
export function drawMangaFx(r, ctx, cam, fx) {
  const W = r.canvas.width;
  const H = r.canvas.height;
  const words = (r._words ||= Object.fromEntries(Object.entries(TEXT).map(([k, v]) => [k, makeWord(v)])));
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
