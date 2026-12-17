/**
 * The hand-drawn toolkit.
 *
 * Nothing in this game is a perfect rectangle. Every edge here is bowed a
 * little, every outline is drawn in warm ink rather than black, and every fill
 * sits a fraction off its line — the misregistration you get when someone
 * colours inside the lines by hand, which is the single strongest signal that a
 * picture was made by a person and not generated.
 *
 * All the wobble is deterministic: it comes from an integer seed, so a building
 * on tile 71 looks the same every frame and in every session. That also means
 * the expensive work can be baked into a sprite once and reused (see
 * `sprites.ts`), which is how the detail here stays affordable at 60 fps.
 */

/** Deterministic noise in [0,1) from an integer. */
export function nz(seed: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Signed jitter in [-amp, amp]. */
export const jit = (seed: number, amp: number): number => (nz(seed) * 2 - 1) * amp;

/** Pick one of a list, deterministically. */
export function pick<T>(seed: number, list: readonly T[]): T {
  return list[Math.floor(nz(seed) * list.length) % list.length];
}

export type Pt = [number, number];

// ----------------------------------------------------------------- the inks

/** Warm charcoal rather than black: black outlines look printed, not drawn. */
export const INK = '#33281f';
export const INK_SOFT = 'rgba(51,40,31,0.45)';

function parse(color: string): [number, number, number] {
  if (color[0] === '#') {
    const hex = color.length === 4
      ? color[1] + color[1] + color[2] + color[2] + color[3] + color[3]
      : color.slice(1);
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const parts = color.match(/-?\d+(\.\d+)?/g);
  if (!parts || parts.length < 3) return [128, 128, 128];
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

const cl = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));

/** Lighten (positive) or darken (negative) a colour. */
export function shade(color: string, amount: number): string {
  const [r, g, b] = parse(color);
  return `rgb(${cl(r + amount)},${cl(g + amount)},${cl(b + amount)})`;
}

/** Blend two colours; k = 0 gives the first. */
export function mix(a: string, b: string, k: number): string {
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return `rgb(${cl(r1 + (r2 - r1) * k)},${cl(g1 + (g2 - g1) * k)},${cl(b1 + (b2 - b1) * k)})`;
}

export function alpha(color: string, a: number): string {
  const [r, g, b] = parse(color);
  return `rgba(${r},${g},${b},${a})`;
}

/**
 * The ink for a given fill: its own colour pushed dark and warm, so a red roof
 * is outlined in a deep brick rather than in the same grey as everything else.
 */
export const inkOf = (color: string): string => mix(shade(color, -96), INK, 0.55);

// --------------------------------------------------------------- the strokes

/**
 * Trace a path through points, bowing every edge slightly to one side. The bow
 * is what sells it: a straight line between two points reads as machine-made
 * however much you jitter the ends.
 */
export function trace(
  ctx: CanvasRenderingContext2D,
  pts: readonly Pt[],
  seed: number,
  amp = 0.7,
  close = true,
): void {
  const n = pts.length;
  if (n < 2) return;
  ctx.beginPath();
  const p0 = pts[0];
  ctx.moveTo(p0[0] + jit(seed, amp * 0.5), p0[1] + jit(seed + 101, amp * 0.5));
  const last = close ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    // Push the midpoint out along the edge normal: a shallow, hand-held bow.
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const bow = jit(seed + i * 37, amp) * Math.min(1, len / 14);
    ctx.quadraticCurveTo(
      mx - (dy / len) * bow,
      my + (dx / len) * bow,
      b[0] + jit(seed + i * 53 + 7, amp * 0.5),
      b[1] + jit(seed + i * 59 + 11, amp * 0.5),
    );
  }
  if (close) ctx.closePath();
}

/** Corners of a box, as points. */
export const boxPts = (x: number, y: number, w: number, h: number): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** A wobbly ellipse: `n` points around the rim, each at its own radius. */
export function blobPts(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  n = 11,
  rough = 0.12,
): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + jit(seed + i * 29, rough);
    out.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return out;
}

export interface InkOpts {
  fill?: string;
  /** Outline colour; by default a dark version of the fill. */
  ink?: string | null;
  lw?: number;
  amp?: number;
  /** How far the colour sits off its line, in pixels. */
  off?: number;
  close?: boolean;
}

/**
 * The workhorse: fill a shape slightly off-register, then ink its outline.
 * Drawing the colour first and the line second means the line always wins at
 * the edge, exactly like pen over paint.
 */
export function ink(
  ctx: CanvasRenderingContext2D,
  pts: readonly Pt[],
  seed: number,
  o: InkOpts = {},
): void {
  const amp = o.amp ?? 0.7;
  const close = o.close !== false;
  if (o.fill) {
    const off = o.off ?? 0.55;
    ctx.save();
    ctx.translate(jit(seed + 313, off), jit(seed + 617, off) + off * 0.3);
    trace(ctx, pts, seed + 5, amp, close);
    ctx.fillStyle = o.fill;
    ctx.fill();
    ctx.restore();
  }
  const line = o.ink === undefined ? (o.fill ? inkOf(o.fill) : INK) : o.ink;
  if (line) {
    trace(ctx, pts, seed, amp, close);
    ctx.strokeStyle = line;
    ctx.lineWidth = o.lw ?? 1.1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

/** A box, inked. */
export function inkBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  o: InkOpts = {},
): void {
  ink(ctx, boxPts(x, y, w, h), seed, o);
}

/** A blob, inked. */
export function inkBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  o: InkOpts & { rough?: number; sides?: number } = {},
): void {
  ink(ctx, blobPts(cx, cy, rx, ry, seed, o.sides ?? 11, o.rough ?? 0.12), seed, o);
}

/** A single bowed line from a to b. */
export function inkLine(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  seed: number,
  color = INK,
  lw = 1,
  amp = 0.6,
): void {
  trace(ctx, [[ax, ay], [bx, by]], seed, amp, false);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.stroke();
}

// ---------------------------------------------------------------- the shading

/**
 * Parallel pen strokes inside the current clip: how a shaded side is drawn by
 * hand. Cheaper and far more characterful than a wash of black alpha.
 */
export function hatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  o: { gap?: number; angle?: number; color?: string; lw?: number } = {},
): void {
  const gap = o.gap ?? 3;
  const angle = o.angle ?? -0.7;
  ctx.save();
  ctx.strokeStyle = o.color ?? INK_SOFT;
  ctx.lineWidth = o.lw ?? 0.8;
  ctx.lineCap = 'round';
  const span = w + h;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  ctx.beginPath();
  for (let k = -span; k < span; k += gap) {
    const t = k + jit(seed + k * 13, gap * 0.22);
    ctx.moveTo(x + t, y - h);
    ctx.lineTo(x + t + dx * span * 1.6, y - h + dy * span * 1.6);
  }
  ctx.clip();
  ctx.stroke();
  ctx.restore();
}

/** Dots scattered in a box: grain, gravel, leaf litter, plaster. */
export function speckle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  count: number,
  color: string,
  seed: number,
  size = 0.85,
): void {
  ctx.fillStyle = color;
  for (let k = 0; k < count; k++) {
    const px = x + nz(seed + k * 7 + 1) * w;
    const py = y + nz(seed + k * 11 + 3) * h;
    const r = size * (0.5 + nz(seed + k * 13) * 0.9);
    ctx.fillRect(px, py, r, r);
  }
}

/** A few short curved marks: grass blades, fur, reeds, hair. */
export function tufts(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  count: number,
  spread: number,
  height: number,
  color: string,
  seed: number,
  lw = 0.9,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let k = 0; k < count; k++) {
    const bx = x + jit(seed + k * 17, spread);
    const by = y + jit(seed + k * 23, spread * 0.3);
    const hgt = height * (0.6 + nz(seed + k * 31) * 0.7);
    const bend = jit(seed + k * 41, hgt * 0.6);
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + bend * 0.4, by - hgt * 0.6, bx + bend, by - hgt);
  }
  ctx.stroke();
}

// ------------------------------------------------------------------- texture

let grainCache: HTMLCanvasElement | null = null;

/**
 * A tile of paper grain, multiplied over the ground once. Built at 128px and
 * repeated, so the whole map costs one pattern fill.
 */
export function grainTile(): HTMLCanvasElement | null {
  if (grainCache) return grainCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const v = nz(i * 3 + 1);
    const n = 128 + (v - 0.5) * 70;
    img.data[i * 4] = n;
    img.data[i * 4 + 1] = n;
    img.data[i * 4 + 2] = n * 0.97;
    img.data[i * 4 + 3] = 26;
  }
  g.putImageData(img, 0, 0);
  grainCache = c;
  return grainCache;
}

/** An offscreen canvas at a fixed scale, ready to be drawn into. */
export function sprite(w: number, h: number, scale: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * scale);
  c.height = Math.ceil(h * scale);
  const g = c.getContext('2d');
  if (!g) return null;
  g.scale(scale, scale);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  return { canvas: c, ctx: g };
}
