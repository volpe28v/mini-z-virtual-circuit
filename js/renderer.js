// ワールド描画の進行役。パス (路面・縁石・ランオフ・白線・タイヤ痕・トンネル・橋・砂浜・ドリフトマット) は設定変更時にだけ組み立て (js/render/*)、
// 毎フレームは、描画の段階 (_stages) を順に塗るだけ。画面に入る図形の塊だけを処理する (js/chunks.js)。
import { cameraMatrix, viewRadiusMm } from './camera.js';
import { findCorners } from './render/geometry.js';
import { makeSmokeSprite, makeGlowSprite, patterns } from './render/patterns.js';
import { buildRoadSets, buildPuddles, buildLamps, buildMarks, skidPaths } from './render/road.js';
import { buildTunnels, drawTunnels, drawTunnelLights } from './render/tunnel.js';
import { buildBridges, drawBridgeWater, drawBridges } from './render/bridge.js';
import { buildBeaches, drawBeaches } from './render/beach.js';
import { buildPad, drawPadFloor } from './render/pad.js';
import { buildGarage, drawGarageFloor, drawPillars } from './render/garage.js';
import { drawJumpMarks, drawFinishLine } from './render/markings.js';
import { drawLighting, drawRain } from './render/lighting.js';
import { buildManga, drawMangaFinish, drawMangaFloor } from './render/manga.js';
import { buildMangaScenery, drawMangaUnder, drawMangaOver } from './render/manga-scenery.js';
import { drawGalleryBubbles, drawGalleryPeople } from './render/manga-gallery.js';
import { drawMangaFx } from './render/manga-fx.js';
import { drawSparks, drawSmoke } from './render/particles.js';
import { drawOverviewCar, drawDebugCar } from './render/debug.js';

// コースの見た目の種類ごとの違い (描画の段階が読む)。ground: 地面 (草・コンクリート・黒)、runoff: 砂利、kerb: 縁石の 2 色 (無ければ null)、
// road: 路面のパターン、floor: 路面の上の特別な床 (駐車場の枠・ドリフトマット)、edge: 路面端の白線、finish: スタートライン、jump: ジャンプ台の印、pillars: 柱
const THEMES = {
  circuit: { ground: 'grass', runoff: true, kerb: ['#c4272c', '#e9e6de'], road: 'asphalt', floor: null, edge: true, finish: true, jump: true, pillars: false },
  garage: { ground: 'concreteDark', runoff: false, kerb: ['#e0b01c', '#25272c'], road: 'concrete', floor: 'garage', edge: true, finish: true, jump: false, pillars: true },
  pad: { ground: 'black', runoff: false, kerb: null, road: 'asphalt', floor: 'pad', edge: false, finish: false, jump: false, pillars: false },
  // 白黒の漫画: 縁石や白線のかわりに、床の段階でペン線のガードレールなどを描く。skid: タイヤ痕の濃さ (3 段階)
  manga: { ground: 'mangaGround', runoff: false, kerb: null, road: 'mangaRoad', floor: 'manga', edge: false, finish: true, jump: false, pillars: false, skid: [0.35, 0.6, 0.85],
    // 手描きに見えるよう、灰色の帯 (黒ずみ) と残像 (ブラー) は出さない。タイヤ痕はかすれた筆の線
    rubber: false, blur: false, brushSkid: true },
};

export class Renderer {
  constructor(canvas, track, textures) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.scene = document.createElement('canvas');
    this.sctx = this.scene.getContext('2d', { alpha: false });
    this.tex = textures;
    this._stages = this._makeStages();
    this.pr = 1;
    this.cssW = 1;
    this.cssH = 1;
    this.patCache = new Map();
    this.world = null;
    this.marks = null;

    this.setTrack(track);
    this._tmp = {};
    this.smoke = null; // SmokeSystem (main.js が設定)
    this.skids = null; // SkidMarks (main.js が設定)
    this.fx = null; // MangaFx (main.js が設定。漫画風のコースだけで描く)
    this.gallery = null; // Gallery (同上)
    this._skidPath = null;
    this._skidVersion = -1;
    this.smokeSprite = makeSmokeSprite();
    this.spraySprite = makeSmokeSprite([214, 228, 244]); // 雨の水煙 (青みがかった白)
    this.glowSprite = makeGlowSprite();
    this.glowCoolSprite = makeGlowSprite([226, 242, 238]); // 蛍光灯 (青白)
    this._t0 = 0;
  }

  // コースを差し替える (法線・コーナーを計算し直し、ワールドは次の描画で作り直す)
  setTrack(track) {
    this.track = track;
    this.theme = track.course ? track.course.theme : 'circuit';
    const N = track.N;
    this.nx = new Float64Array(N);
    this.ny = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      this.nx[i] = -Math.sin(track.theta[i]);
      this.ny[i] = Math.cos(track.theta[i]);
    }
    this.corners = findCorners(this);
    this.world = null;
    this.marks = null;
    this._skidPath = null;
    this._skidVersion = -1;
  }

  resize(cssW, cssH, dpr, renderScale = 1) {
    this.cssW = cssW;
    this.cssH = cssH;
    this.pr = Math.min(dpr || 1, 2) * renderScale;
    const w = Math.max(1, Math.round(cssW * this.pr));
    const h = Math.max(1, Math.round(cssH * this.pr));
    for (const c of [this.canvas, this.scene]) {
      c.width = w;
      c.height = h;
    }
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.ctx.fillStyle = '#20301c';
    this.ctx.fillRect(0, 0, w, h);
  }

  // ---- ワールドの組み立て (設定が変わったときだけ。毎フレームは塗るだけ) ----
  buildWorld(st) {
    const W = st.trackWidth;
    const half = W / 2;
    const { roadSet, kerbSet } = buildRoadSets(this, st);
    const puddles = buildPuddles(this, half);
    const lamps = this.theme === 'pad' || this.theme === 'manga' ? [] : buildLamps(this, half);
    const garage = this.theme === 'garage' ? buildGarage(this, half, W) : null;
    const pad = this.theme === 'pad' ? buildPad(this) : null;
    const manga = this.theme === 'manga' ? buildManga(this, half) : null;
    if (manga) manga.scenery = buildMangaScenery(this, half);
    // 漫画風のコースは、トンネルと橋を実写風の部品でなく漫画の絵 (render/manga-scenery.js) で描く
    const tunnels = this.theme === 'manga' ? [] : buildTunnels(this, half);
    const bridges = this.theme === 'manga' ? [] : buildBridges(this, half);
    const beaches = buildBeaches(this, half);
    this.world = { tunnels, bridges, beaches, W, roadSet, kerbSet, puddles, lamps, garage, pad, manga };
    buildMarks(this, st);
  }

  // ---- フレーム描画 ----
  render(cam, st, vehicle, overview = false) {
    if (!this.world) this.buildWorld(st);
    this._overview = overview;
    this.stats = { vertices: 0 }; // 1 フレームで処理した、周回の図形の頂点の数 (画面に入る塊だけを数える)
    const off = this.off; // 診断 (?off=...): 効果を 1 つずつ切って、重さの原因を実機で切り分ける
    const blurOn = st.motionBlur > 0.01 && !overview && !(off && off.has('blur')) && !this.noBlur && (THEMES[this.theme] || THEMES.circuit).blur !== false;
    const ctx = blurOn ? this.sctx : this.ctx;
    this._drawWorld(ctx, cam, st);
    const tb = this.perf ? performance.now() : 0;
    if (blurOn) {
      const ratio = Math.min(1, Math.max(0.35, vehicle.speed / Math.max(1, st.speed * 0.8)));
      const m = this.ctx;
      m.setTransform(1, 0, 0, 1, 0, 0);
      m.globalAlpha = 1 - st.motionBlur * ratio;
      m.drawImage(this.scene, 0, 0);
      m.globalAlpha = 1;
    }
    if (this.perf) this.perf['ブラー複写'] = (this.perf['ブラー複写'] || 0) + performance.now() - tb;
    if (this.theme === 'manga' && this.fx && !overview && !(off && off.has('fx'))) drawMangaFx(this, this.ctx, cam, this.fx);
    if (this.theme === 'manga' && this.gallery && !overview && !(off && off.has('fx'))) drawGalleryBubbles(this, this.ctx, cam, st, this.gallery);
    if (st.showCar && !overview) drawDebugCar(this, this.ctx, cam, st, vehicle);
    if (overview) drawOverviewCar(this, this.ctx, cam, vehicle);
  }

  // 1 フレームの描画の前準備: 見える範囲、パターン (軽量表示なら単色)、見える図形の塊。段階 (_stages) がこれを共有する
  _beginFrame(ctx, cam, st) {
    const w = this.world;
    const P0 = patterns(this, ctx);
    // 軽量表示 (設定。1: 地面・路面・砂利を単色にする / 2: さらに夜の光を単純にする): パターンの全画面塗りは、画面が回転するので重い
    const lite = this.lite || 0;
    const P = lite >= 1 ? P0.lite : P0;
    const m = cameraMatrix(cam, this.pr);
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const r = viewRadiusMm(cam, this.cssW, this.cssH) * 1.04 + 20;
    const gx = cam.px - r;
    const gy = cam.py - r;
    // 見える範囲 (世界座標 mm)。周回の図形は、この範囲に入る塊だけを処理する
    this._view = [gx, gy, gx + 2 * r, gy + 2 * r];
    const [vx0, vy0, vx1, vy1] = this._view;
    const stats = this.stats;
    return {
      ctx, cam, st, w, P, m, r, gx, gy, vx0, vy0, vx1, vy1, stats, lite,
      theme: THEMES[this.theme] || THEMES.circuit,
      wet: Math.min(1, Math.max(0, st.wet || 0)),
      rv: w.roadSet.visible(vx0, vy0, vx1, vy1, stats), // 路面と縁線 (約 160mm ごとの塊)
      kv: w.kerbSet.visible(vx0, vy0, vx1, vy1, stats), // 縁石・ランオフ (コーナーごとの塊)
    };
  }

  // 描画の段階 (この順に描く)。name: 診断表示 (?perf) の名前、off: 診断 (?off=) で切る名前、when: 描くかどうか、run: 描く。
  // コースごとの違いは、THEMES の設定と when で表す (段階の中に if を散らさない)。
  _makeStages() {
    const full = (f) => f.ctx.fillRect(f.gx, f.gy, 2 * f.r, 2 * f.r);
    return [
      {
        name: '地面',
        run: (f) => {
          const { ctx, P, rv, theme } = f;
          if (theme.ground === 'black') {
            ctx.fillStyle = '#050506'; // ドリフトトラックは、マットの外を切って真っ黒にする (マットの縁がはっきり見える)
            full(f);
            return;
          }
          // 地面 (草・コンクリート) は、路面に隠れる所を塗らない (回転するパターンの全画面塗りは重く、路面が画面の 7 割を占めるため)
          ctx.fillStyle = P[theme.ground];
          if (rv) {
            const ground = new Path2D();
            ground.rect(f.gx, f.gy, 2 * f.r, 2 * f.r);
            ground.addPath(rv.hole);
            ctx.fill(ground, 'evenodd');
          } else {
            full(f);
          }
        },
      },
      {
        name: 'ランオフ', // 砂利
        when: (f) => f.theme.runoff && f.kv,
        run: ({ ctx, P, kv }) => {
          ctx.fillStyle = P.gravel;
          ctx.fill(kv.runoff);
          ctx.strokeStyle = 'rgba(30,24,16,0.35)';
          ctx.lineWidth = 1.2;
          ctx.stroke(kv.runoff);
        },
      },
      { name: '砂浜', off: 'beach', when: (f) => f.w.beaches.length, run: ({ ctx }) => drawBeaches(this, ctx) },
      { name: '川', off: 'bridge', when: (f) => f.w.bridges.length, run: ({ ctx }) => drawBridgeWater(this, ctx) },
      {
        name: '縁石', // 赤白 + 立体感の線
        when: (f) => f.theme.kerb && f.kv,
        run: ({ ctx, kv, theme }) => {
          ctx.fillStyle = theme.kerb[0];
          ctx.fill(kv.red);
          ctx.fillStyle = theme.kerb[1];
          ctx.fill(kv.white);
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(0,0,0,0.38)';
          ctx.lineWidth = 2.6;
          ctx.stroke(kv.kerbOuter);
          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 1.1;
          ctx.stroke(kv.kerbInner);
        },
      },
      {
        name: '雨の暗さ', // 雨: 芝・砂利・縁石をまとめて少し暗く
        off: 'wet',
        when: (f) => f.wet > 0.01,
        run: (f) => {
          f.ctx.fillStyle = `rgba(4,12,22,${(0.2 * f.wet).toFixed(3)})`;
          full(f);
        },
      },
      { name: '景色', when: (f) => f.w.manga, run: (f) => drawMangaUnder(this, f.ctx, f.w.manga.scenery, f) },
      {
        name: '路面',
        run: (f) => {
          const { ctx, P, rv, theme, w } = f;
          ctx.fillStyle = P[theme.road];
          if (theme.floor === 'pad') drawPadFloor(this, ctx, w.pad, P);
          else if (rv) ctx.fill(rv.road);
          if (theme.floor === 'garage') drawGarageFloor(this, ctx, w.garage);
          if (theme.floor === 'manga') drawMangaFloor(this, ctx, w.manga, f);
        },
      },
      {
        name: '濡れ', // 濡れたアスファルトは暗く青みがかり、水たまりが光る
        off: 'wet',
        when: (f) => f.wet > 0.01,
        run: ({ ctx, rv, w, wet, vx0, vy0, vx1, vy1, stats }) => {
          ctx.fillStyle = `rgba(8,16,30,${(0.45 * wet).toFixed(3)})`;
          if (rv) ctx.fill(rv.road);
          const pu = Math.min(1, Math.max(0, (wet - 0.2) / 0.5));
          const pv = pu > 0 ? w.puddles.visible(vx0, vy0, vx1, vy1, stats) : null;
          if (pv) {
            ctx.globalAlpha = pu;
            ctx.fillStyle = 'rgba(70,92,120,0.38)';
            ctx.fill(pv.body);
            ctx.fillStyle = 'rgba(210,225,245,0.26)';
            ctx.fill(pv.shine);
            ctx.globalAlpha = 1;
          }
        },
      },
      {
        name: '黒ずみ', // ラバーライン (走行ラインの黒ずみ)
        off: 'rubber',
        when: (f) => f.theme.rubber !== false,
        run: ({ ctx, w, wet, vx0, vy0, vx1, vy1, stats }) => {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(0,0,0,0.055)';
          const mv = this.marks.rubber.visible(vx0, vy0, vx1, vy1, stats);
          if (!mv) return;
          ctx.lineWidth = Math.min(60, w.W * 0.6);
          ctx.stroke(mv.rubber);
          ctx.lineWidth = Math.min(26, w.W * 0.28);
          ctx.stroke(mv.rubber);
          if (wet > 0.01) {
            // 濡れた走行ラインは、ゴムが水を弾いてうっすら光る
            ctx.strokeStyle = `rgba(170,190,215,${(0.06 * wet).toFixed(3)})`;
            ctx.lineWidth = Math.min(18, w.W * 0.18);
            ctx.stroke(mv.rubber);
          }
        },
      },
      {
        name: 'タイヤ痕',
        off: 'skid',
        when: () => this.skids && !this._overview,
        run: ({ ctx, wet, vx0, vy0, vx1, vy1, theme }) => {
          const f = 1 - 0.6 * wet; // 濡れた路面では痕が薄い
          const alphas = (theme.skid || [0.09, 0.15, 0.24]).map((a) => a * f);
          const done = skidPaths(this, vx0, vy0, vx1, vy1);
          ctx.lineWidth = 4.5;
          for (let b = 0; b < 3; b++) {
            ctx.strokeStyle = `rgba(8,8,8,${alphas[b]})`;
            ctx.stroke(done[b]);
            // 記録中 (まだ区切っていない) の痕
            for (const cur of this.skids.open) {
              if (!cur || cur.b !== b || cur.pts.length < 4) continue;
              ctx.beginPath();
              ctx.moveTo(cur.pts[0], cur.pts[1]);
              for (let i = 2; i < cur.pts.length; i += 2) ctx.lineTo(cur.pts[i], cur.pts[i + 1]);
              ctx.stroke();
            }
          }
          // 筆のかすれ: 痕の中央に紙の白い筋を入れて、2 本の毛筋に分ける
          if (theme.brushSkid) {
            ctx.strokeStyle = 'rgba(236,234,227,0.7)';
            ctx.lineWidth = 1.1;
            for (const p of done) ctx.stroke(p);
            for (const cur of this.skids.open) {
              if (!cur || cur.pts.length < 4) continue;
              ctx.beginPath();
              ctx.moveTo(cur.pts[0], cur.pts[1]);
              for (let i = 2; i < cur.pts.length; i += 2) ctx.lineTo(cur.pts[i], cur.pts[i + 1]);
              ctx.stroke();
            }
          }
        },
      },
      {
        name: '縁線', // 路面端の白線 (ドリフトトラックの白い破線は、路面と一緒に描く)
        run: ({ ctx, rv, theme }) => {
          ctx.lineCap = 'butt';
          if (!theme.edge || !rv) return;
          ctx.strokeStyle = 'rgba(232,232,226,0.88)';
          ctx.lineWidth = 3;
          ctx.stroke(rv.left);
          ctx.stroke(rv.right);
        },
      },
      { name: '漫画の上物', when: (f) => f.w.manga, run: (f) => drawMangaOver(this, f.ctx, f.w.manga.scenery, f) },
      { name: 'ギャラリー', when: (f) => f.w.manga && this.gallery, run: (f) => drawGalleryPeople(this, f.ctx, this.gallery, { ...f, overview: this._overview }) },
      { name: 'トンネル', off: 'tunnel', when: (f) => f.w.tunnels.length, run: ({ ctx, P }) => drawTunnels(this, ctx, P) },
      { name: '橋', off: 'bridge', when: (f) => f.w.bridges.length, run: ({ ctx }) => drawBridges(this, ctx) },
      {
        name: 'マーク', // スタートライン、ジャンプ台、駐車場の柱
        run: ({ ctx, w, st, theme }) => {
          if (theme.finish) (theme.floor === 'manga' ? drawMangaFinish : drawFinishLine)(this, ctx, w.W);
          if (theme.jump && st.jump > 0) drawJumpMarks(this, ctx, w.W);
          if (theme.pillars) drawPillars(this, ctx, w.garage);
        },
      },
      { name: '煙', off: 'smoke', when: (f) => !this._overview && this.smoke && f.st.smoke > 0, run: ({ ctx, cam, r, wet }) => drawSmoke(this, ctx, cam, r, wet) },
      { name: '光', off: 'light', when: () => !this._overview, run: ({ ctx, cam, st, w, r, m, wet, lite }) => drawLighting(this, ctx, cam, st, w, r, m, wet, lite >= 2) },
      {
        name: '雨',
        off: 'rain',
        when: (f) => !this._overview && Math.min(1, Math.max(0, f.st.rain ?? f.st.wet ?? 0)) > 0.2,
        run: ({ ctx, cam, r, st }) => drawRain(this, ctx, cam, r, Math.min(1, Math.max(0, st.rain ?? st.wet ?? 0))),
      },
      { name: 'トンネル光', off: 'tunnel', when: (f) => f.w.tunnels.length, run: ({ ctx, m }) => drawTunnelLights(this, ctx, m) },
      { name: '火花', off: 'spark', when: () => !this._overview && this.smoke, run: ({ ctx, m }) => drawSparks(this, ctx, m) },
    ];
  }

  // 1 フレームのワールドの描画: 段階を順に描く。診断 (?perf、?off=) もここだけで扱う
  _drawWorld(ctx, cam, st) {
    const f = this._beginFrame(ctx, cam, st);
    const off = this.off; // 診断 (?off=...): 効果を 1 つずつ切って、重さの原因を実機で切り分ける
    // 診断 (?perf): 段階ごとの所要時間 (ms) を this.perf に足していく。Safari の canvas は命令を CPU で処理するので、時間は塗りの重さも含む
    const pf = this.perf;
    let tp = pf ? performance.now() : 0;
    for (const s of this._stages) {
      if (off && s.off && off.has(s.off)) continue;
      if (s.when && !s.when(f)) continue;
      s.run(f);
      if (pf) {
        if (this.perfSync) ctx.getImageData(0, 0, 1, 1); // 診断 (?perf=sync): 段階ごとに、ここまでの描画を最後までやらせて測る
        const t = performance.now();
        pf[s.name] = (pf[s.name] || 0) + (t - tp);
        tp = t;
      }
    }
  }

}
