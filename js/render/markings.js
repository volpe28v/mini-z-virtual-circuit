// 路面の印: スタートライン、ジャンプ台。
// r は Renderer。

// ジャンプ台 (路面の段差): 踏み切りに、暗い帯と黄色い斜線の注意マーク
export function drawJumpMarks(r, ctx, W) {
  for (const j of r.track.jumps) {
    const c = r.track.at(j.s, r._tmp);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.theta);
    ctx.fillStyle = 'rgba(20,20,22,0.16)';
    ctx.fillRect(-14, -W / 2, 28, W);
    ctx.strokeStyle = 'rgba(244,238,226,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, -W / 2);
    ctx.lineTo(-14, W / 2);
    ctx.moveTo(14, -W / 2);
    ctx.lineTo(14, W / 2);
    ctx.stroke();
    // 注意の斜線 (道の両端)
    ctx.fillStyle = 'rgba(238,190,40,0.7)';
    const n = 3;
    const sw = W * 0.12;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const y0 = side * (W / 2 - sw * (i + 1));
        ctx.beginPath();
        ctx.moveTo(-8, y0);
        ctx.lineTo(8, y0 + side * sw * 0.5);
        ctx.lineTo(8, y0 + side * sw * 0.9);
        ctx.lineTo(-8, y0 + side * sw * 0.4);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

export function drawFinishLine(r, ctx, W) {
  const c = r.track.at(r.track.finishS, r._tmp);
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.theta);
  const cols = Math.max(4, Math.round(W / 10));
  const cw = W / cols;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (row + col) & 1 ? 'rgba(236,236,230,0.92)' : 'rgba(18,18,20,0.9)';
      ctx.fillRect(-15 + row * 10, -W / 2 + col * cw, 10, cw + 0.3);
    }
  }
  ctx.restore();
}
