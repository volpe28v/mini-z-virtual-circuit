// 峠 (漫画風) の見どころ: 橋 (深い谷と川、主塔)、トンネル、ジャンプ台。区間 (track.tunnels・bridges・jumps) から組み立てる。
// 下の物 (drawMangaUnder) は路面より先に、上の物 (drawMangaOver) は路面とタイヤ痕の後に描く。r は Renderer。
import { ChunkSet } from '../chunks.js';
import { mulberry32 } from '../rng.js';
import { CHUNK_MM, chunkRanges, chunkSet, off } from './geometry.js';

const INK = '#141416';
const PAPER = '#eceae3';
const VALLEY_HALF = 230; // 橋の下の谷の、道の中心からの幅 (mm)
const MOUNTAIN_HALF = 170; // トンネルの岩山の幅 (mm)

// a..b を、step サンプルおきの添字の列にする (b を含む)
function steps(a, b, step) {
  const out = [];
  for (let i = a; i < b; i += step) out.push(i);
  out.push(b);
  return out;
}

// 走行ラインの左右 d0..d1 の帯
function band(r, path, idx, d0, d1) {
  idx.forEach((i, k) => off(r, path, i, d0, k === 0));
  for (let k = idx.length - 1; k >= 0; k--) off(r, path, idx[k], d1, false);
  path.closePath();
}

// 区間 [i0, i1] を約 CHUNK_MM ごとの塊にして組み立てる
function section(r, i0, i1, names, pad, fn) {
  const per = Math.max(4, Math.round(CHUNK_MM / r.track.ds / 4) * 4);
  return chunkSet(r, chunkRanges(i0, i1, per), names, pad, fn);
}

// 橋の下の谷: 紙より暗い底、道と直角に流れる川の線、両岸の崖の斜線
function buildValley(r, br, k) {
  const rnd = mulberry32(3100 + k);
  return section(r, br.i0, br.i1, ['floor', 'water', 'cliff'], 40, (p, a, b) => {
    const idx = steps(a, b, 4);
    band(r, p.floor, idx, -VALLEY_HALF, VALLEY_HALF);
    const mid = (br.i0 + br.i1) / 2;
    const river = (br.i1 - br.i0) * 0.2;
    for (let i = a; i < b; i += 4) {
      if (Math.abs(i - mid) < river) {
        // 川: 道と直角の向きの、切れ切れの波線
        for (let d = -VALLEY_HALF; d < VALLEY_HALF - 40; d += 34 + rnd() * 26) {
          off(r, p.water, i, d, true);
          off(r, p.water, i + 1, d + 14, false);
          off(r, p.water, i, d + 28, false);
        }
      }
    }
    for (let i = a; i < b; i += 2) {
      for (const [edge, dir] of [[br.i0, 1], [br.i1, -1]]) {
        if (i !== edge) continue;
        // 岸の崖: 谷の底へ向かって落ちる線
        for (let d = -VALLEY_HALF; d <= VALLEY_HALF; d += 9) {
          const len = 8 + Math.floor(rnd() * 12);
          off(r, p.cliff, edge, d, true);
          off(r, p.cliff, edge + dir * len, d + (rnd() - 0.5) * 12, false);
        }
        off(r, p.cliff, edge, -VALLEY_HALF, true);
        off(r, p.cliff, edge, VALLEY_HALF, false);
      }
    }
  });
}

// いびつな多角形 (岩)
function rock(path, x, y, rad, rnd) {
  const turn = rnd() * 6;
  const n = 5 + Math.floor(rnd() * 3);
  for (let v = 0; v < n; v++) {
    const a = turn + (v / n) * Math.PI * 2;
    const rr = rad * (0.7 + rnd() * 0.5);
    if (v === 0) path.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else path.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  path.closePath();
}

// トンネル: 両側の黒い岩山 (白いひび)、路面を暗くする網、天井の照明、出入口の石積み
function buildTunnel(r, tu, half, k) {
  const t = r.track;
  const rnd = mulberry32(5200 + k);
  const wall = half + 7; // 壁は路面のすぐ外 (直線でも画面の端に入る)
  const mass = section(r, tu.i0, tu.i1, ['mass', 'crack'], 60, (p, a, b) => {
    const idx = steps(a, b, 4);
    for (const side of [-1, 1]) {
      band(r, p.mass, idx, side * wall, side * MOUNTAIN_HALF);
      for (let i = a; i < b; i += 5) {
        const d = side * (wall + 10 + rnd() * (MOUNTAIN_HALF - wall - 20));
        off(r, p.crack, i, d, true);
        off(r, p.crack, i + 2 + Math.floor(rnd() * 4), d + side * (rnd() - 0.3) * 22, false);
      }
    }
  });
  const inside = section(r, tu.i0, tu.i1, ['shade', 'lamp', 'hatch'], 30, (p, a, b) => {
    band(r, p.shade, steps(a, b, 4), -wall, wall);
    for (let i = a; i < b; i++) {
      // 壁の照明: 短い間隔で左右に並び、速さが分かる
      if (i % 20 === 0) {
        for (const side of [-1, 1]) band(r, p.lamp, steps(i, Math.min(tu.i1, i + 7), 3), side * (wall - 1), side * (wall + 9));
      }
      // 壁ぎわの影: 長さと間隔をばらした短い斜線
      for (const side of [-1, 1]) {
        if (rnd() > 0.4) continue;
        off(r, p.hatch, i, side * wall, true);
        off(r, p.hatch, i + 2, side * (half - 5 - rnd() * 16), false);
      }
    }
  });
  const portals = new Path2D();
  for (const i of [tu.i0, tu.i1]) {
    for (let d = -MOUNTAIN_HALF + 10; d <= MOUNTAIN_HALF - 10; d += 17) {
      if (Math.abs(d) < half) continue; // 道の上には置かない
      rock(portals, t.x[i] + r.nx[i] * d, t.y[i] + r.ny[i] * d, 11, rnd);
    }
  }
  return { mass, inside, portals };
}

// ---- 区間ごとの道ぎわ。直線で画面に入る路面の外は左右 約 18mm なので、違いは路面の端〜30mm に集める ----

// サンプル i の、道の中心から d の点
const point = (r, i, d) => {
  const j = ((i % r.track.N) + r.track.N) % r.track.N;
  return [r.track.x[j] + r.nx[j] * d, r.track.y[j] + r.ny[j] * d];
};

function polygon(path, points) {
  points.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
}

// もこもこした木の枝葉
function canopy(path, x, y, rad, rnd) {
  const n = 8;
  const turn = rnd() * 6;
  for (let v = 0; v <= n; v++) {
    const a = turn + (v / n) * Math.PI * 2;
    const m = turn + ((v - 0.5) / n) * Math.PI * 2;
    if (v === 0) path.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    else path.quadraticCurveTo(x + Math.cos(m) * rad * 1.35, y + Math.sin(m) * rad * 1.35, x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
}

// 林: 路面の端へ張り出す枝葉と、落ち葉
function forest(r, p, i, hw, rnd) {
  for (const side of [-1, 1]) {
    if (i % 6 === 0 && rnd() < 0.6) {
      const rad = 9 + rnd() * 9;
      const [x, y] = point(r, i, side * (hw + rad * 0.5 + 4 + rnd() * 8));
      canopy(p.paper, x, y, rad, rnd);
      for (let k = 0; k < 5; k++) {
        const a = rnd() * 6;
        p.line.moveTo(x + Math.cos(a) * rad * 0.2, y + Math.sin(a) * rad * 0.2);
        p.line.lineTo(x + Math.cos(a) * rad * 0.75, y + Math.sin(a) * rad * 0.75);
      }
    }
    if (rnd() < 0.18) {
      const [x, y] = point(r, i, side * (hw - 3 - rnd() * 14));
      const a = rnd() * 6;
      polygon(p.black, [[x, y], [x + Math.cos(a) * 4, y + Math.sin(a) * 4], [x + Math.cos(a + 0.8) * 2.6, y + Math.sin(a + 0.8) * 2.6]]);
    }
  }
}

// 岩壁: 角ばった岩を重ねる
function rocks(r, p, i, hw, rnd) {
  if (i % 3) return;
  for (const side of [-1, 1]) {
    const rad = 7 + rnd() * 6;
    const [x, y] = point(r, i, side * (hw + rad + 3 + rnd() * 4));
    rock(p.paper, x, y, rad, rnd);
    for (let k = 0; k < 3; k++) {
      p.line.moveTo(x - rad * 0.5 + k * 3, y + rad * 0.55);
      p.line.lineTo(x + k * 3, y - rad * 0.1);
    }
  }
}

// 石垣 (内側だけ): 2 段の石を、目地をずらして積む
function stoneWall(r, p, i, hw, rnd, zone) {
  if (i % 4) return;
  const mid = Math.round((zone.i0 + zone.i1) / 2);
  const side = Math.sign(r.track.kappa[mid]) || 1;
  for (const row of [0, 1]) {
    const d0 = side * (hw + 9 + row * 10);
    const d1 = side * (hw + 18 + row * 10);
    const a = i + row * 2;
    const j = () => (rnd() - 0.5) * 2;
    polygon(p.paper, [point(r, a, d0 + j()), point(r, a + 3, d0 + j()), point(r, a + 3, d1 + j()), point(r, a, d1 + j())]);
  }
}

// 民家の塀と瓦屋根 (両側)
function houses(r, p, i, hw) {
  for (const side of [-1, 1]) {
    if (i % 5 === 0) polygon(p.paper, [point(r, i, side * (hw + 7)), point(r, i + 4, side * (hw + 7)), point(r, i + 4, side * (hw + 15)), point(r, i, side * (hw + 15))]);
    if (i % 24 === (side > 0 ? 0 : 12)) {
      polygon(p.black, [point(r, i, side * (hw + 18)), point(r, i + 18, side * (hw + 18)), point(r, i + 18, side * (hw + 70)), point(r, i, side * (hw + 70))]);
      for (let k = 2; k < 18; k += 2) {
        const [x0, y0] = point(r, i + k, side * (hw + 20));
        const [x1, y1] = point(r, i + k, side * (hw + 68));
        p.white.moveTo(x0, y0);
        p.white.lineTo(x1, y1);
      }
    }
  }
}

// 橋の欄干 (柱と 2 本の横木) と、路面の継ぎ目
function railing(r, p, i, hw) {
  for (const side of [-1, 1]) {
    for (const d of [7, 20]) {
      const [x0, y0] = point(r, i, side * (hw + d));
      const [x1, y1] = point(r, i + 1, side * (hw + d));
      p.bold.moveTo(x0, y0);
      p.bold.lineTo(x1, y1);
    }
    if (i % 4 === 0) polygon(p.paper, [point(r, i, side * (hw + 5)), point(r, i + 1, side * (hw + 5)), point(r, i + 1, side * (hw + 23)), point(r, i, side * (hw + 23))]);
  }
  if (i % 24 === 0) {
    for (const k of [0, 1]) {
      const [x0, y0] = point(r, i + k, -hw);
      const [x1, y1] = point(r, i + k, hw);
      p.line.moveTo(x0, y0);
      p.line.lineTo(x1, y1);
    }
  }
}

// ドライブイン: 進行方向の左に屋根と駐車枠
function driveIn(r, p, i, hw) {
  // 駐車枠と車止め (路肩の上に描く)
  if (i % 16 === 0) {
    const [x0, y0] = point(r, i, -(hw + 2));
    const [x1, y1] = point(r, i, -(hw + 34));
    p.bold.moveTo(x0, y0);
    p.bold.lineTo(x1, y1);
  }
  if (i % 16 === 5) polygon(p.black, [point(r, i, -(hw + 11)), point(r, i + 6, -(hw + 11)), point(r, i + 6, -(hw + 17)), point(r, i, -(hw + 17))]);
  if (i % 60 === 24) {
    polygon(p.paper, [point(r, i, -(hw + 38)), point(r, i + 34, -(hw + 38)), point(r, i + 34, -(hw + 100)), point(r, i, -(hw + 100))]);
    for (let k = 3; k < 34; k += 4) {
      const [x0, y0] = point(r, i + k, -(hw + 38));
      const [x1, y1] = point(r, i + k, -(hw + 100));
      p.line.moveTo(x0, y0);
      p.line.lineTo(x1, y1);
    }
  }
}

// ジャンプの区間: 路面の端の小石
function pebbles(r, p, i, hw, rnd) {
  for (const side of [-1, 1]) {
    if (rnd() > 0.4) continue;
    const rad = 1 + rnd() * 3;
    const [x, y] = point(r, i, side * (hw - 8 + rnd() * 22));
    rock(rnd() < 0.5 ? p.black : p.paper, x, y, rad, rnd);
  }
}

const EDGE_STYLES = {
  start: driveIn,
  sweeper: forest,
  bridge: railing,
  ess: rocks,
  jump: pebbles,
  hairpin1: stoneWall,
  hairpin2: stoneWall,
  hairpin3: stoneWall,
  narrow: houses,
  climb: forest,
};
const EDGE_NAMES = ['black', 'white', 'paper', 'line', 'bold'];

function buildEdges(r, half) {
  const t = r.track;
  const set = new ChunkSet();
  const per = Math.max(4, Math.round(CHUNK_MM / t.ds));
  t.zones.forEach((zone, k) => {
    const draw = EDGE_STYLES[zone.name];
    if (!draw) return;
    const rnd = mulberry32(8800 + k);
    for (let a = zone.i0; a < zone.i1; a += per) {
      const b = Math.min(zone.i1, a + per);
      const paths = Object.fromEntries(EDGE_NAMES.map((n) => [n, new Path2D()]));
      for (let i = a; i < b; i++) draw(r, paths, i, half * t.widthScale[i % t.N], rnd, zone);
      const bb = [1e9, 1e9, -1e9, -1e9];
      for (let i = a; i <= b; i++) {
        const [x, y] = point(r, i, 0);
        bb[0] = Math.min(bb[0], x);
        bb[1] = Math.min(bb[1], y);
        bb[2] = Math.max(bb[2], x);
        bb[3] = Math.max(bb[3], y);
      }
      const pad = half + 130;
      set.add([bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad], paths, b - a);
    }
  });
  return set;
}

// 路面に手で塗った注意書き。区間の手前に置く
const ROAD_SIGNS = [
  ['sweeper', '峠道'], // スタート直線の終わり
  ['tunnel', 'トンネル'],
  ['hairpin1', '急カーブ'],
  ['narrow', 'せまい'],
];

function drawRoadSigns(r, ctx, f) {
  ctx.font = '900 22px "Hiragino Kaku Gothic StdN", "Hiragino Sans", "Noto Sans JP", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = INK;
  ctx.fillStyle = '#fff';
  for (const [name, text] of ROAD_SIGNS) {
    const zone = r.track.zones.find((z) => z.name === name);
    if (!zone) continue;
    const c = r.track.at(zone.s0 - 230, r._tmp);
    if (c.x < f.vx0 - 100 || c.x > f.vx1 + 100 || c.y < f.vy0 - 100 || c.y > f.vy1 + 100) continue;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.theta + Math.PI / 2); // 走る向きが文字の上
    [...text].forEach((ch, i) => {
      const y = (i - (text.length - 1) / 2) * 27;
      ctx.strokeText(ch, 0, y);
      ctx.fillText(ch, 0, y);
    });
    ctx.restore();
  }
}

export function buildMangaScenery(r, half) {
  const t = r.track;
  const valleys = t.bridges.map((br, k) => buildValley(r, br, k));
  const tunnels = t.tunnels.map((tu, k) => buildTunnel(r, tu, half, k));
  // 橋の主塔: 両端の道の外に、黒い柱と、柱へ張るケーブル
  const towers = new Path2D();
  const cables = new Path2D();
  for (const br of t.bridges) {
    for (const [i, dir] of [[br.i0 + 8, 1], [br.i1 - 8, -1]]) {
      for (const side of [-1, 1]) {
        const d = side * (half + 30);
        band(r, towers, [i - 4, i + 4], d - 9, d + 9);
        for (const reach of [28, 52, 76]) {
          off(r, cables, i, d, true);
          off(r, cables, i + dir * reach, side * (half + 16), false);
        }
      }
    }
  }
  return { valleys, tunnels, towers, cables, edges: buildEdges(r, half) };
}

function stroke(ctx, path, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

export function drawMangaUnder(r, ctx, s, f) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const set of s.valleys) {
    const v = set.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
    if (!v) continue;
    ctx.fillStyle = '#b9b7b0';
    ctx.fill(v.floor);
    stroke(ctx, v.water, PAPER, 5);
    stroke(ctx, v.water, INK, 1.4);
    stroke(ctx, v.cliff, INK, 2);
  }
}

export function drawMangaOver(r, ctx, s, f) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawRoadSigns(r, ctx, f);
  const e = s.edges.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
  if (e) {
    ctx.fillStyle = INK;
    ctx.fill(e.black);
    stroke(ctx, e.white, PAPER, 1.4);
    ctx.fillStyle = PAPER;
    ctx.fill(e.paper);
    stroke(ctx, e.paper, INK, 1.8);
    stroke(ctx, e.line, INK, 1.1);
    stroke(ctx, e.bold, INK, 2.6);
  }
  for (const tu of s.tunnels) {
    const rockMass = tu.mass.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
    if (rockMass) {
      ctx.fillStyle = INK;
      ctx.fill(rockMass.mass);
      stroke(ctx, rockMass.crack, PAPER, 1.3);
    }
    const v = tu.inside.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
    if (v) {
      ctx.fillStyle = 'rgba(20,20,24,0.55)';
      ctx.fill(v.shade);
      stroke(ctx, v.hatch, INK, 1.1);
      ctx.fillStyle = 'rgba(250,249,242,0.75)';
      ctx.fill(v.lamp);
    }
    ctx.fillStyle = PAPER;
    ctx.fill(tu.portals);
    stroke(ctx, tu.portals, INK, 2);
  }
  ctx.fillStyle = INK;
  ctx.fill(s.towers);
  stroke(ctx, s.cables, INK, 1.4);
  if (f.st.jump > 0) drawJump(r, ctx, f.w.W);
}

// ジャンプ台: 踏み切りの太い線と、進む向きの矢羽根
function drawJump(r, ctx, W) {
  for (const j of r.track.jumps) {
    const c = r.track.at(j.s, r._tmp);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.theta);
    ctx.fillStyle = INK;
    ctx.fillRect(10, -W / 2, 7, W);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const x of [-52, -30, -8]) {
      for (const side of [-1, 1]) {
        ctx.moveTo(x - 12, side * W * 0.42);
        ctx.lineTo(x, side * W * 0.26);
        ctx.lineTo(x - 12, side * W * 0.1);
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}
