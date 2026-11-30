// 峠のギャラリーを描く: 真上から見た観客・横断幕・フラッシュ (路面の座標) と、縦書きの吹き出し (画面の座標)。状態は js/gallery.js。
import { worldToScreen } from '../camera.js';
import { mulberry32 } from '../rng.js';
import { FLASH_LIFE, placeBubble } from '../gallery.js';

const INK = '#141416';
const PAPER = '#fbfaf6';
const PERSON_MM = 26;
const SPRITE = 128;
const FONT = '"Hiragino Kaku Gothic StdN", "Hiragino Sans", "Noto Sans JP", sans-serif';

// 観客 1 人を斜め上から見た姿 (上が頭)。pose 0: 立って見ている、1: 両腕を上げる。
// 真上から見た頭と肩の輪は目玉に見えるので、顔・胴・脚の分かる形にする
function makePerson(look, pose) {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const limb = (points) => {
    for (const [color, width] of [[INK, 15], [PAPER, 6]]) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  };
  // 脚
  limb([[56, 86], [52, 118]]);
  limb([[72, 86], [76, 118]]);
  // 腕
  for (const side of [-1, 1]) {
    limb(pose ? [[64 + side * 16, 56], [64 + side * 36, 40], [64 + side * 40, 12]] : [[64 + side * 16, 56], [64 + side * 28, 74], [64 + side * 24, 90]]);
  }
  // 胴 (服の塗り: 白 / ベタ / 斜線)
  g.beginPath();
  g.moveTo(44, 50);
  g.lineTo(84, 50);
  g.lineTo(78, 90);
  g.lineTo(50, 90);
  g.closePath();
  g.fillStyle = look === 1 ? INK : PAPER;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 6;
  g.stroke();
  if (look === 2) {
    g.save();
    g.clip();
    g.lineWidth = 4;
    for (let x = 20; x < 110; x += 11) {
      g.beginPath();
      g.moveTo(x, 94);
      g.lineTo(x + 24, 46);
      g.stroke();
    }
    g.restore();
  }
  // 顔と髪
  g.beginPath();
  g.arc(64, 31, 18, 0, Math.PI * 2);
  g.fillStyle = PAPER;
  g.fill();
  g.lineWidth = 5;
  g.stroke();
  g.beginPath();
  g.arc(64, 29, 19, Math.PI * 0.95, Math.PI * 2.05);
  g.quadraticCurveTo(66, 22, 46, 32);
  g.fillStyle = INK;
  g.fill();
  // 目と口 (盛り上がると口を開ける)
  g.fillRect(55, 31, 4, 6);
  g.fillRect(69, 31, 4, 6);
  g.beginPath();
  g.ellipse(64, 43, pose ? 5 : 4, pose ? 5 : 1.5, 0, 0, Math.PI * 2);
  g.fill();
  return c;
}

// フラッシュ: とがった星形の白い光
function makeFlash() {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d');
  const rnd = mulberry32(13);
  g.translate(SPRITE / 2, SPRITE / 2);
  g.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 ? 14 : 36 + rnd() * 26;
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = '#fff';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.stroke();
  return c;
}

// 道に沿った座標 (s, 側, 路面の端からの距離) の、位置と道の向き
function along(r, s, side, out, W) {
  const t = r.track;
  const c = t.at(s, r._tmp);
  const d = side * ((W / 2) * t.widthAt(((s % t.length) + t.length) % t.length) + out);
  return { x: c.x - Math.sin(c.theta) * d, y: c.y + Math.cos(c.theta) * d, theta: c.theta };
}

export function drawGalleryPeople(r, ctx, gallery, f) {
  gallery.bind(r.track);
  const people = (r._people ||= [0, 1, 2].map((look) => [makePerson(look, 0), makePerson(look, 1)]));
  const flash = (r._flash ||= makeFlash());
  const W = f.w.W;
  const visible = (p, pad) => p.x > f.vx0 - pad && p.x < f.vx1 + pad && p.y > f.vy0 - pad && p.y < f.vy1 + pad;
  gallery.spots.forEach((spot, i) => {
    const heat = f.overview ? 0 : gallery.excite[i];
    const b = spot.banner;
    if (b) {
      const p = along(r, b.s, b.side, 44, W);
      if (visible(p, 80)) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.theta + (b.side > 0 ? 0 : Math.PI)); // 道の側から読める向き
        const len = b.text.length * 17 + 12;
        ctx.fillStyle = PAPER;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.fillRect(-len / 2, -11, len, 22);
        ctx.strokeRect(-len / 2, -11, len, 22);
        ctx.fillStyle = INK;
        ctx.font = `900 16px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.text, 0, 1);
        ctx.restore();
      }
    }
    for (const person of spot.people) {
      const p = along(r, person.s, person.side, person.out, W);
      if (!visible(p, PERSON_MM)) continue;
      // 盛り上がっている間は、腕を上げ下げして跳ねる (人ごとにずれる)
      const up = heat > 0.2 && (gallery.time * 6 + person.phase * 2) % 2 < 1 ? 1 : 0;
      const size = PERSON_MM * (1 + 0.18 * up * heat);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.theta + (person.side > 0 ? 0 : Math.PI)); // 頭を道の側へ
      ctx.drawImage(people[person.look][up], -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  });
  if (f.overview) return;
  for (const fl of gallery.flashes) {
    const person = gallery.spots[fl.spot].people[fl.person];
    const p = along(r, person.s, person.side, person.out, W);
    if (!visible(p, 40)) continue;
    const size = 26 + 22 * (fl.age / FLASH_LIFE);
    ctx.drawImage(flash, p.x - size / 2, p.y - size / 2, size, size);
  }
}

// 縦書きの吹き出し 1 つ (一度だけ描いて使い回す)
function makeBubble(text, shout, size) {
  const cols = text.split('\n');
  const long = Math.max(...cols.map((t) => t.length));
  const step = size * 1.05;
  // トゲトゲは内側に食い込むので、余白を広くとる
  const w = Math.ceil(cols.length * size * 1.25 + size * (shout ? 2.3 : 1.6));
  const h = Math.ceil(long * step + size * (shout ? 3.2 : 1.8));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const rx = w / 2 - 3;
  const ry = h / 2 - 3;
  g.translate(w / 2, h / 2);
  g.beginPath();
  if (shout) {
    const rnd = mulberry32(text.length * 77);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const k = i % 2 ? 0.86 + rnd() * 0.04 : 0.96 + rnd() * 0.04;
      if (i === 0) g.moveTo(Math.cos(a) * rx * k, Math.sin(a) * ry * k);
      else g.lineTo(Math.cos(a) * rx * k, Math.sin(a) * ry * k);
    }
    g.closePath();
  } else {
    g.ellipse(0, 0, rx * 0.97, ry * 0.97, 0, 0, Math.PI * 2);
  }
  g.fillStyle = '#fff';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = Math.max(2, size * (shout ? 0.14 : 0.1));
  g.lineJoin = 'miter';
  g.stroke();
  g.fillStyle = INK;
  g.font = `900 ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // 行は右から左へ。長音と三点リーダーは縦向きに回す
  cols.forEach((col, i) => {
    const x = ((cols.length - 1) / 2 - i) * size * 1.25;
    [...col].forEach((ch, k) => {
      const y = (k - (long - 1) / 2) * step;
      g.save();
      g.translate(x, y);
      if ('ー…'.includes(ch)) g.rotate(Math.PI / 2);
      g.fillText(ch, 0, 0);
      g.restore();
    });
  });
  return c;
}

// 吹き出し: ブラーの残像が乗らないよう、本画面へ最後に描く
export function drawGalleryBubbles(r, ctx, cam, st, gallery) {
  if (!gallery.bubbles.length) return;
  const W = r.canvas.width;
  const H = r.canvas.height;
  const size = Math.round(Math.min(W, H) * 0.042);
  if (r._bubbleSize !== size) {
    r._bubbles = new Map();
    r._bubbleSize = size;
  }
  const car = { x: cam.ax * r.pr, half: (st.carWidth / 2 + 4) * cam.k * r.pr };
  let prev = null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const b of gallery.bubbles) {
    const key = `${b.shout}:${b.text}`;
    let img = r._bubbles.get(key);
    if (!img) {
      img = makeBubble(b.text, b.shout, size);
      r._bubbles.set(key, img);
    }
    const spot = gallery.spots[b.spot];
    const side = spot.side || 1;
    const at = along(r, spot.s, side, 20, st.trackWidth);
    const q = worldToScreen(cam, at.x, at.y);
    const pos = placeBubble({ x: q.x * r.pr, y: q.y * r.pr }, { w: img.width, h: img.height }, { w: W, h: H }, car);
    // 同じ側で重なるときは下へずらす
    if (prev && Math.abs(prev.x - pos.x) < img.width && Math.abs(prev.y - pos.y) < img.height) {
      pos.y = prev.y + prev.h + 6 + img.height <= H ? prev.y + prev.h + 6 : Math.max(H * 0.24, prev.y - img.height - 6);
    }
    prev = { x: pos.x, y: pos.y, h: img.height };
    const pop = 1 + 0.25 * Math.max(0, 1 - b.age / 0.12);
    ctx.globalAlpha = Math.min(1, (b.life - b.age) / 0.25);
    ctx.drawImage(img, pos.x - (img.width * (pop - 1)) / 2, pos.y - (img.height * (pop - 1)) / 2, img.width * pop, img.height * pop);
  }
  ctx.globalAlpha = 1;
}
