#!/usr/bin/env python3
"""build.py が作ったスクリプトの実行結果 (Playwright MCP が保存したファイル、または結果の文字列) を読み、表と判定を出す。

使い方: python3 scripts/regress/summarize.py <結果のファイル> [--max-mean 1.5] [--max-over24 1.5]
  mean: 全画素の平均差 (0〜255)。over24: 差が 24 を超えた画素の割合 (%)。
  どちらかが上限を超えたケース、エラー、missing があれば exit 1。
"""
import argparse, json, sys


def load(path):
    s = open(path, encoding='utf-8').read()
    # Playwright MCP の結果は、JSON 文字列 ("REGRESS_RESULT={...}" の引用符つき) として 1 行で出る
    for line in s.split('\n'):
        t = line.strip()
        if t.startswith('"REGRESS_RESULT='):
            return json.loads(json.loads(t)[len('REGRESS_RESULT='):])
        if t.startswith('REGRESS_RESULT='):
            return json.loads(t[len('REGRESS_RESULT='):])
    sys.exit('結果が見つかりません (REGRESS_RESULT=)')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('path')
    ap.add_argument('--max-mean', type=float, default=0.5)
    ap.add_argument('--max-over24', type=float, default=0.5)
    a = ap.parse_args()
    d = load(a.path)
    bad = 0
    print('case'.ljust(20), 'mean'.rjust(7), 'max'.rjust(4), 'over24%'.rjust(8), 'verts 変更前→後'.rjust(18))
    for k, v in d['summary'].items():
        if v == 'missing':
            print(k.ljust(20), 'missing  ← NG')
            bad += 1
            continue
        pct = 100.0 * v['over24'] / v['pixels']
        ng = v['mean'] > a.max_mean or pct > a.max_over24
        bad += ng
        verts = f"{v['vertsOld']}→{v['vertsNew']}"
        fx = v.get('fx')
        fxs = f"  煙{fx[0]} 火花{fx[1]} 痕{fx[2]}" if fx and k.startswith('dyn_') else ''
        print(k.ljust(20), str(v['mean']).rjust(7), str(v['maxDiff']).rjust(4), f'{pct:.2f}'.rjust(8), verts.rjust(18), '← NG' if ng else '', fxs)
    if d['errors']:
        print('ページのエラー:', d['errors'])
        bad += 1
    print('判定:', 'OK (デグレなし)' if not bad else f'NG ({bad} 件)')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
