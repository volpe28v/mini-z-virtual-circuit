// 画質の自動調整 (DOM 非依存)。フレームレートが落ちたら、見た目の変わりにくいものから順に下げる:
//   1. モーションブラー (全画面の複写) を切る
//   2. 描画解像度を ×0.85 ずつ下げる (最小 AUTO_MIN)
// 軽量表示 (地面・路面を単色にする) は、見た目が大きく変わるので、自動では入れない (設定の「軽量表示」で手動)。
// 状態は localStorage に保存して、次回も使う。設定のリセットで戻る。

export const AUTO_MIN = 0.4; // 描画解像度の自動調整の下限
export const TARGET_FPS = 50; // これを下回ったら 1 段下げる
export const STEP = 0.85; // 解像度を 1 回に下げる比率
export const HOLD_MS = 2500; // 1 段下げたあと、次の判定までの待ち

const SCALE_KEY = 'mzvc.autoScale.v1';
const FLAGS_KEY = 'mzvc.lite.v1'; // "0,<ブラーを自動で切ったか 0/1>" (最初の値は、以前の軽量表示の自動段階。いまは使わない)

// 30fps 付近でほぼ一定 (フレーム間隔 (ms) のばらつきが小さい) か。画面の更新が 30Hz に制限された端末 (低電力モードなど) の見分け。
// その場合は、解像度を下げても速くならないので、これ以上は下げない。dts は直近のフレーム間隔 (ms)。
export function isStable30(dts) {
  if (dts.length < 60) return false;
  const a = [...dts].sort((x, y) => x - y);
  const p10 = a[Math.floor(a.length * 0.1)];
  const p90 = a[Math.floor(a.length * 0.9)];
  return p10 > 29 && p10 < 38 && p90 / p10 < 1.25;
}

export class Quality {
  constructor(storage) {
    this.storage = storage;
    this.scale = 1; // 自動で決めた解像度の倍率 (設定の「描画解像度」に掛ける)
    this.noBlur = false; // 自動でモーションブラーを切った
    try {
      const v = Number(storage && storage.getItem(SCALE_KEY));
      if (v >= AUTO_MIN && v <= 1) this.scale = v;
      this.noBlur = String((storage && storage.getItem(FLAGS_KEY)) || '0,0').split(',')[1] === '1';
    } catch {
      /* 読めなくても既定で続ける */
    }
  }

  save() {
    try {
      if (this.storage) {
        this.storage.setItem(SCALE_KEY, String(this.scale));
        this.storage.setItem(FLAGS_KEY, `0,${this.noBlur ? 1 : 0}`);
      }
    } catch {
      /* 保存できなくても動作は続ける */
    }
  }

  reset() {
    this.scale = 1;
    this.noBlur = false;
    this.save();
  }

  // ブラーの値を自分で変えたら、自動で切った状態を解く
  releaseBlur() {
    if (!this.noBlur) return;
    this.noBlur = false;
    this.save();
  }

  // 約 1 秒ごとの判定。1 段下げたら { kind: 'noBlur' | 'scale', holdMs } を返す。何もしなければ null。
  // s: { fps, stable30, autoRes, playing, now, holdUntil, motionBlur }
  step(s) {
    if (!s.autoRes || !s.playing || s.now <= s.holdUntil || s.fps >= TARGET_FPS || s.stable30) return null;
    if (s.motionBlur > 0.01 && !this.noBlur) {
      this.noBlur = true;
      this.save();
      return { kind: 'noBlur', holdMs: HOLD_MS };
    }
    if (this.scale > AUTO_MIN) {
      this.scale = Math.max(AUTO_MIN, Math.round(this.scale * STEP * 100) / 100);
      this.save();
      return { kind: 'scale', holdMs: 0 }; // 解像度の変更は resize() が待ちを入れる
    }
    return null;
  }
}
