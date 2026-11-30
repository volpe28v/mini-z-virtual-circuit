// 漫画の演出の状態 (DOM 非依存): いつ、何を出すか。描くのは js/render/manga-fx.js。
// 擬音の文字は路面に出て車を追いながら遅れていき、スピード線・集中線とコマは画面に固定する。

const DEG = Math.PI / 180;
const SCREAM_ANGLE = 20 * DEG; // このドリフト角を超えて
const SCREAM_HOLD = 0.3; // この秒数続いたら「ギャアア」
const SCREAM_COOL = 1.5;
export const WORD_LIFE = { scream: 1.2, clunk: 0.8 };
export const MAX_WORDS = 3;
const WORD_DRAG = 0.8; // 路面に対して遅くなる割合 (1/s)
const SPEED_RATIO = 0.85; // 最高速に対してこれより速く
const SPEED_ANGLE = 8 * DEG; // ほぼまっすぐなら、スピード線
const SPEED_FADE = 0.15;
export const FOCUS_TIME = 0.5;
export const PANEL_TIME = 1.2;
export const PANEL_COOL = 8;
export const PANEL_TYPES = ['tacho', 'shift', 'gutter'];

export class MangaFx {
  constructor() {
    this.reset();
  }

  reset() {
    this.words = []; // { kind, x, y, vx, vy, angle, age, life }
    this.speed = 0; // スピード線の濃さ 0〜1
    this.focus = 0; // 集中線の残り時間 (秒)
    this.panel = null; // { type, age }
    this.time = 0;
    this._hold = 0;
    this._screamCool = 0;
    this._panelCool = 0;
    this._panels = 0;
    this._gutterKey = -1;
    this._side = 1;
  }

  // dt 秒進める。veh は Vehicle、st は設定
  update(dt, veh, st) {
    if (!st.mangaFx) {
      this.reset();
      return;
    }
    this.time += dt;
    this._screamCool = Math.max(0, this._screamCool - dt);
    this._panelCool = Math.max(0, this._panelCool - dt);
    this.focus = Math.max(0, this.focus - dt);
    if (this.panel) {
      this.panel.age += dt;
      if (this.panel.age >= PANEL_TIME) this.panel = null;
    }
    const drag = Math.exp(-WORD_DRAG * dt);
    for (const w of this.words) {
      w.age += dt;
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      w.vx *= drag;
      w.vy *= drag;
    }
    this.words = this.words.filter((w) => w.age < w.life);

    const beta = Math.abs(veh.driftAngle);
    this._hold = beta > SCREAM_ANGLE ? this._hold + dt : 0;
    if (this._hold >= SCREAM_HOLD && this._screamCool === 0) {
      this._word('scream', veh, st);
      this._screamCool = SCREAM_COOL;
    }

    // 側溝に入った瞬間 (区間ごとに 1 回)
    if (veh.inGutter && veh.gutterKey !== this._gutterKey) {
      this._gutterKey = veh.gutterKey;
      this._word('clunk', veh, st);
      this.focus = FOCUS_TIME;
      if (this._panelCool === 0) {
        this.panel = { type: PANEL_TYPES[this._panels++ % PANEL_TYPES.length], age: 0 };
        this._panelCool = PANEL_COOL;
      }
    }

    const fast = veh.speed > SPEED_RATIO * st.speed && beta < SPEED_ANGLE && this.focus === 0;
    this.speed = Math.min(1, Math.max(0, this.speed + ((fast ? 1 : -1) * dt) / SPEED_FADE));
  }

  // 車体の横 (左右交互) に擬音を出す。実物の車体に隠れないよう、車体の幅の外に置く
  _word(kind, veh, st) {
    const fx = Math.cos(veh.heading);
    const fy = Math.sin(veh.heading);
    // 「ガコッ」は溝の側、叫び声は左右交互
    const side = kind === 'clunk' ? veh.gutterSide : (this._side = -this._side);
    const lat = st.carWidth / 2 + 15;
    if (this.words.length >= MAX_WORDS) this.words.shift();
    this.words.push({
      kind,
      x: veh.position.x - fy * side * lat,
      y: veh.position.y + fx * side * lat,
      vx: veh.velocity.x,
      vy: veh.velocity.y,
      angle: veh.heading + Math.PI / 2, // 出た瞬間は画面の上を向く
      age: 0,
      life: WORD_LIFE[kind],
    });
  }
}
