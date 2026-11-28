// 決まった乱数 (mulberry32)。同じ seed なら、いつでも同じ並びを返す (描画のむら・天候の変化・煙の揺れなどを、毎回同じにするため)。
// 以前は、smoke・textures・weather・padart・renderer に、同じ実装が 8 つあった。ここに 1 本にまとめた。
// 戻り値は 0 以上 1 未満の数を返す関数。

export function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
