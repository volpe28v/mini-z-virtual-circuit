// 峠のギャラリー (DOM 非依存): 観客の立つ場所、盛り上がり、フラッシュ、吹き出しの状態。描くのは js/render/manga-gallery.js。
import { mulberry32 } from './rng.js';

const DEG = Math.PI / 180;
export const NEAR_MM = 450; // この距離まで近づくと盛り上がり、声を上げる
const EVENT_MM = 500; // 出来事 (溝・着地・深いドリフト) を、この距離以内の観客が見る
const DEEP_MM = 150;
const DEEP_RATIO = 0.85; // 最大ドリフト角に対する比 (これ以上で深いドリフト)
const PASSED_MM = [250, 350]; // 通り過ぎた直後の声を出す範囲
const PASSED_PER_LAP = 2;
export const MAX_BUBBLES = 2;
export const BUBBLE_LIFE = { near: 1.6, event: 1.8, passed: 1.4 };
const RISE = 0.15; // 盛り上がるまで (秒)
const FALL = 1.5; // 収まるまで (秒)
export const FLASH_LIFE = 0.12;
const FLASH_COOL = 0.35;

// せりふ (改行は、縦書きの行の区切り)。shout: トゲトゲの吹き出し
export const LINES = {
  near: { shout: false, texts: ['来たぞ！', '音が\n違う！', 'このライン\nどけよ！', 'ライトが\n見えた！'] },
  narrow: { shout: false, texts: ['この幅で\n踏むのか！？', '塀ギリギリ\nだぞ！'] },
  gutter: { shout: true, texts: ['溝に\n落とした！？', 'ありえ\nねえ！', 'タイヤを\n引っかけた！'] },
  deep: { shout: true, texts: ['全開で\n横向き！', '速ぇ！', 'なんだ\nあの角度！'] },
  land: { shout: true, texts: ['飛んだぁ！', '浮いた\nぞ！？'] },
  passed: { shout: false, texts: ['……見えたか\n今の', 'もう\nいねえ……', '鳥肌\n立った……'] },
};

// 観客の場所: [区間, 区間内の位置 (0〜1), 側 (0 = 両側。'out' = コーナーの外), 人数]
const SPOTS = [
  ['start', 0.35, -1, 18],
  ['ess', 0.1, 'out', 12],
  ['jump', 0.85, 0, 20],
  ['hairpin1', 0.4, 'out', 30],
  ['hairpin2', 0.4, 'out', 30],
  ['hairpin3', 0.4, 'out', 30],
  ['narrow', 0.45, 0, 16],
];
const SPACING = 12; // 人の並ぶ間隔 (mm)。2 列に交互に立つ
const BANNERS = ['ファイト', '最速', '全開'];

function buildSpots(track) {
  const rnd = mulberry32(60606);
  const out = [];
  for (const [name, at, sideSpec, count] of SPOTS) {
    const zone = (track.zones || []).find((z) => z.name === name);
    if (!zone) continue;
    const s = zone.s0 + (zone.s1 - zone.s0) * at;
    // コーナーの外側: 曲がる向きの反対 (S 字は入口の弧で決める)
    const side = sideSpec === 'out' ? -Math.sign(track.kappaAt(s)) || 1 : sideSpec;
    const people = [];
    const rows = side === 0 ? count / 2 : count;
    for (let k = 0; k < count; k++) {
      const sd = side === 0 ? (k % 2 ? 1 : -1) : side;
      const n = side === 0 ? Math.floor(k / 2) : k;
      people.push({
        s: s + (n - (rows - 1) / 2) * SPACING + (rnd() - 0.5) * 6,
        side: sd,
        out: 6 + (n % 2) * 13 + rnd() * 4, // 路面の端から外への距離 (mm)。直線で画面に入るのは約 18mm まで
        look: Math.floor(rnd() * 3), // 服の塗り
        phase: rnd(),
      });
    }
    const banner = name.startsWith('hairpin') ? { s, side, text: BANNERS[Number(name.slice(-1)) - 1] } : null;
    out.push({ name, s, side, people, banner });
  }
  return out;
}

export class Gallery {
  constructor(track = null) {
    this.track = null;
    this.spots = [];
    this.reset();
    if (track) this.bind(track);
  }

  // コースが変わったら、観客を並べ直して状態を消す
  bind(track) {
    if (track === this.track) return;
    this.track = track;
    this.spots = buildSpots(track);
    this.reset();
  }

  reset() {
    this.excite = this.spots.map(() => 0);
    this.bubbles = []; // { spot, kind, text, shout, age, life }
    this.flashes = []; // { spot, person, age }
    this.time = 0;
    this._done = new Set();
    this._cool = this.spots.map(() => 0);
    this._next = {}; // せりふを順に変える
    this._passed = new Map(); // 周 → 通過後の声の数
    this._landings = null;
    this._rnd = mulberry32(91);
  }

  // 車から場所までの、コースに沿った距離 (前が +)。周回の継ぎ目をまたいで数える
  ahead(spot, progress) {
    const L = this.track.length;
    const d = (((spot.s - progress) % L) + L) % L;
    return d > L / 2 ? d - L : d;
  }

  _say(i, kind, lapKey) {
    const key = `${lapKey}:${i}:${kind}`;
    if (this._done.has(key)) return false;
    const type = kind === 'near' || kind === 'passed' ? kind : 'event';
    if (this.bubbles.length >= MAX_BUBBLES) {
      if (type !== 'event') return false;
      // 出来事は、古い接近・通過の声を消して出す
      const old = this.bubbles.findIndex((b) => b.type !== 'event');
      this.bubbles.splice(Math.max(0, old), 1);
    }
    this._done.add(key);
    const line = LINES[kind === 'near' && this.spots[i].name === 'narrow' ? 'narrow' : kind];
    const n = (this._next[kind] = (this._next[kind] ?? -1) + 1);
    this.bubbles.push({ spot: i, kind, type, text: line.texts[n % line.texts.length], shout: line.shout, age: 0, life: BUBBLE_LIFE[type] });
    return true;
  }

  update(dt, veh, st) {
    this.bind(veh.track);
    if (!st.mangaFx) {
      this.reset();
      return;
    }
    this.time += dt;
    for (const b of this.bubbles) b.age += dt;
    this.bubbles = this.bubbles.filter((b) => b.age < b.life);
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < FLASH_LIFE);

    const landings = veh.landings || 0;
    const landed = this._landings !== null && landings > this._landings;
    this._landings = landings;

    const events = []; // この更新で見えうる出来事: [kind, 範囲]
    if (veh.inGutter) events.push(['gutter', EVENT_MM]);
    if (landed) events.push(['land', EVENT_MM]);
    if (Math.abs(veh.driftAngle) >= Math.max(20, st.maxDrift * DEEP_RATIO) * DEG) events.push(['deep', DEEP_MM]);

    let closest = -1;
    let cd = Infinity;
    const info = this.spots.map((spot, i) => {
      const d = this.ahead(spot, veh.progress);
      // どの周の場所か (継ぎ目の手前では次の周)
      const lapKey = Math.round((veh.progress + d - spot.s) / this.track.length);
      const near = Math.abs(d) <= NEAR_MM;
      this.excite[i] = Math.min(1, Math.max(0, this.excite[i] + (near ? dt / RISE : -dt / FALL)));
      this._cool[i] = Math.max(0, this._cool[i] - dt);
      if (near && this.excite[i] > 0.5 && this._cool[i] === 0) {
        this.flashes.push({ spot: i, person: Math.floor(this._rnd() * spot.people.length), age: 0 });
        this._cool[i] = FLASH_COOL;
      }
      if (Math.abs(d) < cd) {
        cd = Math.abs(d);
        closest = i;
      }
      return { d, lapKey };
    });

    // 出来事は、いちばん近い場所の観客が叫ぶ
    for (const [kind, range] of events) {
      if (closest >= 0 && cd <= range) this._say(closest, kind, info[closest].lapKey);
    }
    info.forEach(({ d, lapKey }, i) => {
      if (d > 0 && d <= NEAR_MM) this._say(i, 'near', lapKey);
      if (-d >= PASSED_MM[0] && -d <= PASSED_MM[1]) {
        const count = this._passed.get(lapKey) || 0;
        if (count < PASSED_PER_LAP && this._say(i, 'passed', lapKey)) this._passed.set(lapKey, count + 1);
      }
    });
  }
}

// 吹き出しを置く位置 (左上、px)。観客の画面上の位置 p に寄せつつ、実物の車体が覆う中央を避けて、左右の帯に収める。
// car: { x: 車体の中心, half: 車体の半幅 (px) }。上はコマと操作ボタンを避ける
export function placeBubble(p, size, view, car) {
  const pad = 4;
  const left = p.x < car.x;
  let x = left ? Math.min(p.x - size.w / 2, car.x - car.half - size.w) : Math.max(p.x - size.w / 2, car.x + car.half);
  x = Math.min(view.w - size.w - pad, Math.max(pad, x));
  const y = Math.min(view.h * 0.96 - size.h, Math.max(view.h * 0.24, p.y - size.h / 2));
  return { x, y };
}

// 吹き出しの位置は、出た瞬間に決めて、消えるまで動かさない (観客を追うと、車の向きが変わるたびに左右へ飛び移って見える)。
// 画面の大きさが変わったときだけ決め直す。others: 同時に出ている吹き出し (重なるときは下か上へずらす)
export function pinBubble(bubble, others, p, size, view, car) {
  const pin = bubble.pin;
  if (pin && pin.viewW === view.w && pin.viewH === view.h) return pin;
  const pos = placeBubble(p, size, view, car);
  for (const other of others) {
    const q = other !== bubble && other.pin;
    if (!q || Math.abs(q.x - pos.x) >= size.w || pos.y >= q.y + q.h || pos.y + size.h <= q.y) continue;
    pos.y = q.y + q.h + 6 + size.h <= view.h ? q.y + q.h + 6 : Math.max(view.h * 0.24, q.y - size.h - 6);
  }
  bubble.pin = { x: pos.x, y: pos.y, h: size.h, viewW: view.w, viewH: view.h };
  return bubble.pin;
}
