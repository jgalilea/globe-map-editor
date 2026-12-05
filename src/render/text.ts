/**
 * Text drawn on the map: with a halo, with letter spacing, bent along an arc or following a
 * line. Plain canvas drawing, shared by the map and its title and legend.
 */
type Ctx = CanvasRenderingContext2D;

/** Text starting at (0,0), with a halo. */
export function haloLeft(ctx: Ctx, text: string, size: number, color: string, halo: string): void {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = Math.max(2, size * 0.22);
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
}

/**
 * Pieces text is drawn in: letter by letter with spacing; otherwise whole, which keeps its
 * kerning (and stays one text in the SVG export).
 */
function textPieces(text: string, spacing: number): string[] {
  return spacing ? [...text] : [text];
}

/** Width of text drawn with letter spacing. */
export function spacedWidth(ctx: Ctx, text: string, spacing: number): number {
  const pieces = textPieces(text, spacing);
  return pieces.reduce((a, c) => a + ctx.measureText(c).width, 0) + spacing * Math.max(0, pieces.length - 1);
}

/** Width of text drawn one letter at a time. */
export function lettersWidth(ctx: Ctx, text: string, spacing: number): number {
  const chars = [...text];
  return chars.reduce((a, c) => a + ctx.measureText(c).width, 0) + spacing * Math.max(0, chars.length - 1);
}

/** Draws text with letter spacing and a halo, centred on (0,0). Returns its width. */
export function haloText(ctx: Ctx, text: string, size: number, spacing: number, color: string, halo: string): number {
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const chars = textPieces(text, spacing);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  const draw = (fn: (c: string, x: number) => void) => {
    let x = -total / 2;
    chars.forEach((c, i) => {
      fn(c, x);
      x += widths[i] + spacing;
    });
  };
  ctx.textAlign = 'left';
  if (halo && halo !== 'transparent') {
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(2, size * 0.22);
    draw((c, x) => ctx.strokeText(c, x, 0));
  }
  ctx.fillStyle = color;
  draw((c, x) => ctx.fillText(c, x, 0));
  return total;
}

/**
 * Layout of text bent along a circular arc, centred on (0,0): where each letter's middle goes
 * and how it turns. `curve` -100…100 is the bend (100 = half a circle, arching up).
 */
export function arcLayout(widths: number[], spacing: number, curve: number): { x: number; y: number; angle: number }[] {
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, widths.length - 1);
  const theta = (Math.abs(curve) / 100) * Math.PI;
  const R = theta > 1e-4 ? total / theta : Infinity;
  const sign = curve >= 0 ? 1 : -1;
  let x = -total / 2;
  return widths.map((w) => {
    const mid = x + w / 2;
    x += w + spacing;
    if (!Number.isFinite(R)) return { x: mid, y: 0, angle: 0 };
    const phi = mid / R;
    return { x: R * Math.sin(phi), y: sign * R * (1 - Math.cos(phi)), angle: sign * phi };
  });
}

/** Box of arc text around (0,0): half its width, and how far it reaches up and down. */
export function arcBox(total: number, size: number, curve: number): { half: number; top: number; bottom: number } {
  const theta = (Math.abs(curve) / 100) * Math.PI;
  if (theta < 1e-4) return { half: total / 2, top: -size * 0.6, bottom: size * 0.6 };
  const R = total / theta;
  const sag = R * (1 - Math.cos(theta / 2));
  const half = R * Math.sin(Math.min(theta / 2, Math.PI / 2)) + size * 0.3;
  return curve > 0 ? { half, top: -size * 0.6, bottom: sag + size * 0.6 } : { half, top: -sag - size * 0.6, bottom: size * 0.6 };
}

/** Letters placed one by one (`at` gives each letter's middle and turn), halo first, then fill. */
export function placedText(ctx: Ctx, chars: string[], at: Array<{ x: number; y: number; angle: number }>, size: number, color: string, halo: string): void {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  const pass = (fn: (c: string) => void) =>
    chars.forEach((c, i) => {
      ctx.save();
      ctx.translate(at[i].x, at[i].y);
      ctx.rotate(at[i].angle);
      fn(c);
      ctx.restore();
    });
  if (halo && halo !== 'transparent') {
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(2, size * 0.22);
    pass((c) => ctx.strokeText(c, 0, 0));
  }
  ctx.fillStyle = color;
  pass((c) => ctx.fillText(c, 0, 0));
}

/**
 * Text that follows a line (map pixels), centred on its middle and `offset` pixels to its left
 * (above, going rightwards). It reads left to right: a line drawn the other way is turned round.
 */
export function pathTextLayout(pts: Array<{ x: number; y: number }>, widths: number[], offset: number): Array<{ x: number; y: number; angle: number }> | null {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1];
  if (!(L > 0)) return null;
  const at = (d: number) => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < d) i++;
    // Segments with no length don't give a direction: look for the next real one.
    let a = i - 1;
    while (a > 0 && cum[i] - cum[a] === 0) a--;
    const seg = cum[i] - cum[a] || 1;
    const t = (d - cum[a]) / seg;
    const x = pts[a].x + (pts[i].x - pts[a].x) * t;
    const y = pts[a].y + (pts[i].y - pts[a].y) * t;
    return { x, y, angle: Math.atan2(pts[i].y - pts[a].y, pts[i].x - pts[a].x) };
  };
  // Upright: if the line runs leftwards in the middle, lay the text along it backwards.
  const mid = at(L / 2);
  if (Math.cos(mid.angle) < 0) return pathTextLayout([...pts].reverse(), widths, offset);
  const total = widths.reduce((a, b) => a + b, 0);
  let d = L / 2 - total / 2;
  return widths.map((w) => {
    const p = at(d + w / 2);
    d += w;
    return { x: p.x + Math.sin(p.angle) * offset, y: p.y - Math.cos(p.angle) * offset, angle: p.angle };
  });
}
