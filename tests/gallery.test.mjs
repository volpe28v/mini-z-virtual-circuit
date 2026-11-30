import test from 'node:test';
import assert from 'node:assert/strict';
import { Gallery, placeBubble, pinBubble, MAX_BUBBLES } from '../js/gallery.js';
import { Track } from '../js/track.js';
import { Vehicle } from '../js/vehicle.js';
import { defaults } from '../js/settings.js';

const DEG = Math.PI / 180;
const touge = new Track('touge');
const car = (progress, patch = {}) => ({ track: touge, progress, driftAngle: 0, inGutter: false, landings: 0, ...patch });
const step = (g, veh, st = defaults()) => g.update(1 / 60, veh, st);
const spotOf = (g, name) => g.spots.find((s) => s.name === name);

test('ギャラリー: 峠だけに観客がいて、路面の外に立つ。ほかのコースは 0 人', () => {
  const g = new Gallery(touge);
  assert.equal(g.spots.length, 7);
  assert.equal(g.spots.reduce((n, s) => n + s.people.length, 0), 156);
  for (const s of g.spots) for (const p of s.people) assert.ok(p.out >= 6 && Math.abs(p.side) === 1);
  for (const n of ['hairpin1', 'hairpin2', 'hairpin3']) {
    const s = spotOf(g, n);
    assert.equal(s.side, -Math.sign(touge.kappaAt(s.s)), `${n} は外側`);
  }
  for (const id of ['ridge', 'garage', 'ddlabo']) assert.equal(new Gallery(new Track(id)).spots.length, 0, id);
});

test('ギャラリー: 近づくと盛り上がって声を上げる。行き来しても場所ごとに周 1 回', () => {
  const g = new Gallery(touge);
  const s = spotOf(g, 'hairpin2');
  const i = g.spots.indexOf(s);
  for (let k = 0; k < 20; k++) step(g, car(s.s - (k % 2 ? 400 : 480)));
  assert.equal(g.bubbles.filter((b) => b.kind === 'near').length, 1);
  assert.ok(g.excite[i] > 0);
  for (let k = 0; k < 200; k++) step(g, car(s.s - 2000));
  assert.equal(g.excite[i], 0);
  assert.equal(g.bubbles.length, 0);
});

test('ギャラリー: 周回の継ぎ目の手前でも、先のスタートの観客が反応する', () => {
  const g = new Gallery(touge);
  const s = spotOf(g, 'start');
  assert.ok(s.s < 450);
  step(g, car(touge.length + s.s - 400));
  assert.equal(g.bubbles.length, 1);
  assert.equal(g.bubbles[0].spot, g.spots.indexOf(s));
});

test('ギャラリー: 吹き出しは 2 個まで。出来事は接近の声を押しのけて出る', () => {
  const g = new Gallery(touge);
  const near = ['hairpin1', 'hairpin2', 'hairpin3'].map((n) => spotOf(g, n));
  for (const s of near) step(g, car(s.s - 300));
  assert.equal(g.bubbles.length, MAX_BUBBLES);
  step(g, car(near[2].s - 300, { inGutter: true }));
  assert.equal(g.bubbles.length, MAX_BUBBLES);
  assert.ok(g.bubbles.some((b) => b.kind === 'gutter' && b.shout));
});

test('ギャラリー: 着地と深いドリフトでも叫ぶ。OFF にすると声もフラッシュも消える', () => {
  const g = new Gallery(touge);
  const s = spotOf(g, 'jump');
  step(g, car(s.s - 200));
  step(g, car(s.s - 190, { landings: 1 }));
  assert.ok(g.bubbles.some((b) => b.kind === 'land'));
  step(g, car(s.s - 50, { landings: 1, driftAngle: 34 * DEG }));
  assert.ok(g.bubbles.some((b) => b.kind === 'deep'));
  step(g, car(s.s), { ...defaults(), mangaFx: false });
  assert.equal(g.bubbles.length + g.flashes.length, 0);
  assert.ok(g.excite.every((v) => v === 0));
});

test('ギャラリー: 実走行の 2 周で、接近・溝・着地・通過の声がそろい、同時に 2 個を超えない', () => {
  const st = defaults();
  const v = new Vehicle(touge);
  v.reset(0);
  const g = new Gallery(touge);
  const seen = new Set();
  while (v.progress < 2 * touge.length) {
    v.update(1 / 60, st);
    g.update(1 / 60, v, st);
    assert.ok(g.bubbles.length <= MAX_BUBBLES);
    for (const b of g.bubbles) seen.add(b.kind);
  }
  for (const k of ['near', 'gutter', 'land', 'passed']) assert.ok(seen.has(k), `${k}: ${[...seen]}`);
});

test('吹き出しの位置: 車体が覆う中央を避けて、画面の中の左右の帯に収まる', () => {
  const view = { w: 768, h: 1024 };
  const c = { x: 384, half: 192 };
  const size = { w: 110, h: 220 };
  for (const x of [-500, 100, 380, 390, 700, 2000]) {
    for (const y of [-500, 0, 500, 3000]) {
      const p = placeBubble({ x, y }, size, view, c);
      assert.ok(p.x >= 0 && p.x + size.w <= view.w, `x ${p.x}`);
      assert.ok(p.y >= view.h * 0.24 && p.y + size.h <= view.h, `y ${p.y}`);
      assert.ok(p.x + size.w <= c.x - c.half + 1e-9 || p.x >= c.x + c.half - 1e-9, `車体に重なる ${x} → ${p.x}`);
    }
  }
});

test('吹き出しの位置: 出た瞬間に固定し、観客が反対側へ移っても動かない。重ならず、画面が変われば決め直す', () => {
  const view = { w: 768, h: 1024 };
  const c = { x: 384, half: 192 };
  const size = { w: 110, h: 220 };
  const a = {};
  const first = { ...pinBubble(a, [a], { x: 100, y: 500 }, size, view, c) };
  for (const x of [200, 380, 390, 700]) assert.deepEqual(pinBubble(a, [a], { x, y: 900 }, size, view, c), first);
  const b = {};
  const second = pinBubble(b, [a, b], { x: 100, y: 500 }, size, view, c);
  assert.ok(second.y >= first.y + first.h || second.y + size.h <= first.y, `${first.y} ${second.y}`);
  const turned = pinBubble(a, [a], { x: 700, y: 500 }, size, { w: 1024, h: 768 }, { x: 512, half: 192 });
  assert.ok(turned.x > 512);
});
