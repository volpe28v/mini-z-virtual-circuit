#!/usr/bin/env python3
"""描画の回帰確認 (デグレチェック) のスクリプトを作る。

リファクタリングや描画の変更のあとに、変更前 (git の参照。既定は HEAD) と作業ツリーを、
同じコース・位置・天候・時間帯で描いて、画素の差を比べる。時刻は固定する (performance.now を差し替える)。

使い方 (Playwright MCP の browser_run_code_unsafe を使う場合):
  python3 scripts/regress/build.py [--base REF] [--out FILE]
  → FILE (既定は .playwright-mcp/regress.js) を browser_run_code_unsafe の filename に渡して実行する。
    出力が大きすぎる (ファイルに保存された) ときは、そのファイルを次で読む:
  python3 scripts/regress/summarize.py <保存されたファイル>

Playwright を直接使う場合も、生成した関数 (async (page) => {...}) をそのまま渡せる。
サーバーは要らない (ファイルの中身を埋め込み、ルーティングで返す)。
"""
import argparse, glob, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

CASES = [
    # [コース, 名前, 走行距離 mm, 暗さ, 濡れ]
    ['ridge', 'plain500', 500, 0, 0], ['ridge', 'tunnel1', 1000, 0, 0], ['ridge', 'tunnel1end', 1700, 0, 0],
    ['ridge', 'bridge', 3000, 0, 0], ['ridge', 'bridge_edge', 2830, 0, 0], ['ridge', 'beach', 5700, 0, 0],
    ['ridge', 'beach_start', 5200, 0, 0], ['ridge', 'jump', 8450, 0, 0], ['ridge', 'tunnel8', 9700, 0, 0],
    ['ridge', 'plain', 11500, 0, 0], ['ridge', 'corner', 4400, 0, 0],
    ['ridge', 'tunnel1_night', 1000, 0.8, 0], ['ridge', 'beach_night_rain', 5700, 0.8, 1],
    ['ridge', 'plain_wet', 11500, 0, 1], ['ridge', 'corner_wet', 4400, 0, 1], ['ridge', 'dusk', 6500, 0.45, 0],
    ['garage', 'g1', 3000, 0, 0], ['garage', 'g2', 7000, 0, 0], ['garage', 'g_dark', 5000, 0.74, 0],
    ['ddlabo', 'd1', 3000, 0, 0], ['ddlabo', 'd2', 6000, 0, 0],
]
# 動的なケース (煙・タイヤ痕・火花・仮想車両・軽量表示)。車を走らせて状態を作ってから描く。
# [コース, 名前, 種類, 開始位置 mm, ステップ数 / 'landing', 暗さ, 濡れ, 追加の設定]
DYNAMIC = [
    ['ridge', 'dyn_smoke_skids', 'run', 4000, 260, 0, 0, {}],
    ['ridge', 'dyn_smoke_night', 'run', 4000, 260, 0.8, 1, {}],
    ['ridge', 'dyn_sparks_landing', 'landing', 8250, 6, 0, 0, {}],
    ['ridge', 'dyn_sparks_night', 'landing', 8250, 6, 0.8, 0, {}],
    ['ridge', 'dyn_debug_car', 'run', 11500, 30, 0, 0, {'showCar': True}],
    ['ridge', 'dyn_lite1', 'run', 11500, 30, 0, 0, {'lite': 1}],
    ['ridge', 'dyn_lite2_night', 'run', 11500, 30, 0.8, 0, {'lite': 2}],
    ['ridge', 'dyn_tunnel_rain', 'run', 1000, 40, 0, 1, {}],
    ['garage', 'dyn_garage_smoke', 'run', 2000, 240, 0.74, 0, {}],
    ['ddlabo', 'dyn_pad_smoke', 'run', 5000, 240, 0, 0, {}],
]
# 俯瞰 (overview) の確認用: コースごとに 1 枚
OVERVIEW = ['ridge', 'garage', 'ddlabo']

FILES = ['index.html', 'manifest.webmanifest', 'css/style.css', 'sw.js']


def read_tree():
    names = FILES + sorted(glob.glob('js/*.js', root_dir=ROOT)) + sorted(glob.glob('js/**/*.js', root_dir=ROOT, recursive=True))
    out = {}
    for p in dict.fromkeys(names):
        fp = os.path.join(ROOT, p)
        if os.path.isfile(fp):
            out[p] = open(fp, encoding='utf-8').read()
    return out


def read_ref(ref):
    out = {}
    ls = subprocess.run(['git', 'ls-tree', '-r', '--name-only', ref, 'js', 'css', 'index.html', 'manifest.webmanifest', 'sw.js'], cwd=ROOT, capture_output=True, text=True)
    if ls.returncode != 0:
        sys.exit(ls.stderr)
    for p in ls.stdout.split():
        if p.endswith(('.js', '.css', '.html', '.webmanifest')):
            r = subprocess.run(['git', 'show', f'{ref}:{p}'], cwd=ROOT, capture_output=True, text=True)
            if r.returncode == 0:
                out[p] = r.stdout
    return out


TEMPLATE = r"""async (page0) => {
  const NEW = __NEW__;
  const OLD = __OLD__;
  const CASES = __CASES__;
  const OVERVIEW = __OVERVIEW__;
  const DYNAMIC = __DYNAMIC__;
  const ctx = page0.context();
  async function mk(host, files) {
    const pg = await ctx.newPage();
    await pg.route('http://' + host + '/**', (r) => {
      const p = new URL(r.request().url()).pathname.slice(1) || 'index.html';
      if (files[p] === undefined) return r.fulfill({ status: 404, body: '' });
      const ct = p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.html') ? 'text/html' : 'application/json';
      r.fulfill({ status: 200, contentType: ct, headers: { 'cache-control': 'no-store' }, body: files[p] });
    });
    await pg.setViewportSize({ width: 768, height: 1024 });
    return pg;
  }
  const data = { old: {}, cur: {} };
  const errors = [];
  for (const [files, host, key] of [[OLD, 'old.test', 'old'], [NEW, 'new.test', 'cur']]) {
    for (const course of ['ridge', 'garage', 'ddlabo']) {
      const pg = await mk(host, files);
      pg.on('pageerror', (e) => errors.push(key + ':' + course + ': ' + String(e)));
      await pg.addInitScript((c) => { localStorage.setItem('mzvc.settings.v1', JSON.stringify({ version: 99, course: c, autoTime: false, autoWeather: false, autoRes: false })); }, course);
      await pg.goto('http://' + host + '/');
      await pg.waitForFunction(() => window.__mzvc && window.__mzvc.renderer, null, { timeout: 20000 }); // モジュールの読み込みが終わるまで待つ
      await pg.waitForTimeout(500);
      const out = await pg.evaluate(([cs, ov, dyn]) => {
        const z = window.__mzvc; z.settings.playing = false; performance.now = () => 1000;
        const R = z.renderer; const res = {};
        // 暖機: 最初の 1 回は、パターン・スプライトの遅延生成や、起動直後の状態の影響が出るので、捨てる
        { z.vehicle.reset(300); z.vehicle.update(1 / 60, z.live); const w0 = { px: z.vehicle.position.x, py: z.vehicle.position.y, heading: z.vehicle.heading, k: 5, ax: 384, ay: 614 }; R.render(w0, z.live, z.vehicle, false); R.render(w0, z.live, z.vehicle, false); }
        const grab = (name, overview) => {
          const c = R.canvas; const w = c.width, h = c.height;
          const d = R.ctx.getImageData(0, 0, w, h).data;
          const arr = []; for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const i = (y * w + x) * 4; arr.push(d[i], d[i + 1], d[i + 2]); }
          res[name] = { arr, verts: R.stats ? R.stats.vertices : null, fx: [z.smoke.count, z.smoke.sparkCount, z.skids.chunks.length + z.skids.open.filter(Boolean).length] };
        };
        for (const [cname, name, s, dark, wet] of cs) {
          if (z.track.course.id !== cname) continue;
          z.vehicle.reset(s); for (let i = 0; i < 10; i++) z.vehicle.update(1 / 60, z.live);
          z.live.dark = dark; z.live.wet = wet; z.live.rain = wet; z.settings.wet = wet; z.live.indoor = !!z.track.course.indoor;
          const cam = { px: z.vehicle.position.x, py: z.vehicle.position.y, heading: z.vehicle.heading, k: 5, ax: 384, ay: 614 };
          R.render(cam, z.live, z.vehicle, false); grab(name);
        }
        // 動的なケース: 車を走らせ、煙・タイヤ痕・火花の状態を作ってから描く
        for (const [cname, name, kind, s0, n, dark, wet, extra] of dyn) {
          if (z.track.course.id !== cname) continue;
          z.settings.showCar = false; R.lite = 0;
          z.live.dark = dark; z.live.wet = wet; z.live.rain = wet; z.settings.wet = wet; z.live.indoor = !!z.track.course.indoor;
          Object.assign(z.settings, extra); if ('lite' in extra) R.lite = Number(extra.lite);
          z.vehicle.reset(s0); z.skids.reset(); z.smoke.reset();
          const step = () => { z.vehicle.update(1 / 60, z.live, (v) => z.skids.update(v, z.live)); z.smoke.update(1 / 60, z.vehicle, z.live); };
          if (kind === 'landing') { let guard = 0; const l0 = z.vehicle.landings; while (z.vehicle.landings === l0 && guard++ < 600) step(); for (let i = 0; i < n; i++) step(); }
          else for (let i = 0; i < n; i++) step();
          const cam = { px: z.vehicle.position.x, py: z.vehicle.position.y, heading: z.vehicle.heading, k: 5, ax: 384, ay: 614 };
          R.render(cam, z.live, z.vehicle, false); grab(name);
          z.settings.showCar = false; R.lite = 0; delete z.settings.lite; z.settings.lite = '0';
        }
        if (ov.includes(z.track.course.id)) {
          z.vehicle.reset(1000);
          const b = z.track.bounds();
          const cam = { px: (b.minX + b.maxX) / 2, py: (b.minY + b.maxY) / 2, heading: -Math.PI / 2, k: Math.min(768 / (b.maxY - b.minY + 400), 1024 / (b.maxX - b.minX + 400)), ax: 384, ay: 512 };
          z.live.dark = 0; z.live.wet = 0; z.live.rain = 0;
          R.render(cam, z.live, z.vehicle, true); grab('overview_' + z.track.course.id);
        }
        return res;
      }, [CASES, OVERVIEW, DYNAMIC]);
      Object.assign(data[key], out);
      await pg.close();
    }
  }
  const names = [...CASES.map((c) => c[1]), ...DYNAMIC.map((c) => c[1]), ...OVERVIEW.map((c) => 'overview_' + c)];
  const summary = {};
  for (const name of names) {
    const a = data.old[name], b = data.cur[name];
    if (!a || !b) { summary[name] = 'missing'; continue; }
    let maxd = 0, big = 0, sum = 0; const n = a.arr.length;
    for (let i = 0; i < n; i++) { const dd = Math.abs(a.arr[i] - b.arr[i]); if (dd > maxd) maxd = dd; if (dd > 24) big++; sum += dd; }
    summary[name] = { maxDiff: maxd, over24: big, pixels: n / 3, mean: +(sum / n).toFixed(4), vertsOld: a.verts, vertsNew: b.verts, fx: b.fx };
  }
  return 'REGRESS_RESULT=' + JSON.stringify({ summary, errors });
}"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='HEAD', help='比べる元の git 参照 (既定 HEAD)')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(ROOT), '.playwright-mcp', 'regress.js'))
    a = ap.parse_args()
    code = (TEMPLATE.replace('__NEW__', json.dumps(read_tree())).replace('__OLD__', json.dumps(read_ref(a.base)))
            .replace('__CASES__', json.dumps(CASES)).replace('__DYNAMIC__', json.dumps(DYNAMIC)).replace('__OVERVIEW__', json.dumps(OVERVIEW)))
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    open(a.out, 'w', encoding='utf-8').write(code)
    print(a.out)


if __name__ == '__main__':
    main()
