// 峠 (漫画風) の見どころ: 橋 (深い谷と川、主塔)、トンネル、ジャンプ台。区間 (track.tunnels・bridges・jumps) から組み立てる。
// 下の物 (drawMangaUnder) は路面より先に、上の物 (drawMangaOver) は路面とタイヤ痕の後に描く。r は Renderer。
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
  const wall = half + 22;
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
      if (i % 40 === 0) band(r, p.lamp, steps(i, Math.min(tu.i1, i + 9), 3), -6, 6);
      // 壁ぎわの影: 長さと間隔をばらした短い斜線
      for (const side of [-1, 1]) {
        if (rnd() > 0.28) continue;
        off(r, p.hatch, i, side * (half + 8), true);
        off(r, p.hatch, i + 2, side * (half - 3 - rnd() * 12), false);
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
  return { valleys, tunnels, towers, cables };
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
  for (const tu of s.tunnels) {
    const v = tu.mass.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
    if (!v) continue;
    ctx.fillStyle = INK;
    ctx.fill(v.mass);
    stroke(ctx, v.crack, PAPER, 1.3);
  }
}

export function drawMangaOver(r, ctx, s, f) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const tu of s.tunnels) {
    const v = tu.inside.visible(f.vx0, f.vy0, f.vx1, f.vy1, f.stats);
    if (v) {
      ctx.fillStyle = 'rgba(20,20,24,0.46)';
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
