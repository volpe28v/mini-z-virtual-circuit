import test from 'node:test';
import assert from 'node:assert/strict';

// node には Path2D が無いので、addPath の回数を数える代用品を置く
globalThis.Path2D = class {
  constructor() {
    this.added = [];
  }
  addPath(p) {
    this.added.push(p);
  }
};
const { ChunkSet, overlaps } = await import('../js/chunks.js');

const mk = (tag) => ({ a: Object.assign(new Path2D(), { tag }), b: Object.assign(new Path2D(), { tag: tag + '!' }) });

test('overlaps: 外接矩形が見える範囲に触れるか', () => {
  assert.equal(overlaps([0, 0, 10, 10], 5, 5, 20, 20), true);
  assert.equal(overlaps([0, 0, 10, 10], 11, 0, 20, 20), false);
  assert.equal(overlaps([0, 0, 10, 10], 0, -20, 10, -1), false);
  assert.equal(overlaps([0, 0, 10, 10], 10, 10, 20, 20), true); // 端が触れる
});

test('ChunkSet: 見える範囲に入る塊だけを、名前ごとに 1 本へまとめる。入らなければ null', () => {
  const set = new ChunkSet();
  set.add([0, 0, 100, 100], mk('p0'), 10);
  set.add([100, 0, 200, 100], mk('p1'), 20);
  set.add([1000, 1000, 1100, 1100], mk('far'), 500);
  const stats = { vertices: 0 };
  const v = set.visible(50, 50, 150, 150, stats);
  assert.ok(v);
  assert.deepEqual(Object.keys(v).sort(), ['a', 'b']);
  assert.deepEqual(v.a.added.map((p) => p.tag), ['p0', 'p1']); // 遠い塊は入らない
  assert.deepEqual(v.b.added.map((p) => p.tag), ['p0!', 'p1!']);
  assert.equal(stats.vertices, 30); // 処理した頂点は、見えた塊の合計だけ
  assert.equal(set.visible(5000, 5000, 5100, 5100, stats), null);
  assert.equal(stats.vertices, 30); // 何も見えなければ足さない
});

test('ChunkSet: 前のフレームと同じ塊の組み合わせなら、まとめた Path2D を使い回す。塊が変わると作り直す。追加すると無効になる', () => {
  const set = new ChunkSet();
  set.add([0, 0, 100, 100], mk('p0'), 1);
  set.add([100, 0, 200, 100], mk('p1'), 1);
  const a = set.visible(10, 10, 20, 20);
  assert.equal(set.visible(30, 30, 40, 40), a, '同じ塊 → 同じ Path2D');
  const b = set.visible(150, 10, 160, 20);
  assert.notEqual(b, a, '別の塊 → 作り直し');
  assert.equal(b.a.added.length, 1);
  set.add([0, 200, 100, 300], mk('p2'), 1);
  const c = set.visible(10, 10, 20, 20);
  assert.notEqual(c, a, '塊を追加したら、キャッシュを捨てる');
});

test('ChunkSet: 塊が 0 個でも安全 (null を返す)', () => {
  assert.equal(new ChunkSet().visible(0, 0, 10, 10), null);
});
