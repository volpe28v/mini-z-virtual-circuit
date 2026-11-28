// 周回に沿って分けた図形の塊 (Path2D) と、その外接矩形 (世界座標 mm)。
// 全周の大きな Path2D を毎フレーム丸ごと処理すると重いので、画面に入る塊だけをまとめて描く。
// 画面外の塊は、頂点の処理も塗りも、まったく行わない。
//
// 塊を 1 本の Path2D にまとめてから 1 回で塗る (線を引く) ので、塊の継ぎ目に隙間 (AA の細い線) や、
// 半透明の二重塗りは出ない (同じ Path2D の中で、重なりは 1 つの図形として扱われる)。

export class ChunkSet {
  constructor() {
    this.items = []; // { x0, y0, x1, y1, n, paths: { 名前: Path2D } }
    this._key = '';
    this._cache = null;
  }

  // bb: [x0, y0, x1, y1] (線の太さや外へのはみ出しを含めた外接矩形)。n: 頂点の数 (処理の量を測るため)
  add(bb, paths, n = 0) {
    this.items.push({ x0: bb[0], y0: bb[1], x1: bb[2], y1: bb[3], n, paths });
    this._key = '';
    this._cache = null;
  }

  get size() {
    return this.items.length;
  }

  // 見える範囲 [x0, y0, x1, y1] に入る塊を、名前ごとに 1 本の Path2D へまとめて返す。1 つも無ければ null。
  // 前のフレームと同じ塊の組み合わせなら、まとめた Path2D を使い回す。stats があれば、処理した頂点の数を足す。
  visible(x0, y0, x1, y1, stats) {
    const items = this.items;
    let key = '';
    let n = 0;
    let any = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.x1 < x0 || it.x0 > x1 || it.y1 < y0 || it.y0 > y1) continue;
      key += `${i},`;
      n += it.n;
      any = true;
    }
    if (stats) stats.vertices += n;
    if (!any) return null;
    if (key === this._key && this._cache) return this._cache;
    const merged = {};
    const names = Object.keys(items[0].paths);
    for (const name of names) merged[name] = new Path2D();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.x1 < x0 || it.x0 > x1 || it.y1 < y0 || it.y0 > y1) continue;
      for (const name of names) merged[name].addPath(it.paths[name]);
    }
    this._key = key;
    this._cache = merged;
    return merged;
  }
}

// 外接矩形だけで見えるかを調べる (塊に分けない図形用)
export function overlaps(bb, x0, y0, x1, y1) {
  return !(bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1);
}
