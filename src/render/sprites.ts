/**
 * Every building and tree, drawn once into its own little canvas.
 *
 * The art here is far too heavy to run every frame — inked outlines, brick
 * courses, roof tiles, window frames, wear streaks, props on the pavement. So
 * each (kind, variant) pair is drawn once at 3× and blitted thereafter, which
 * is what buys the detail. The only thing left live is the light: a sprite is
 * painted in flat daylight, and `draw.ts` lays the windows, the lamps and the
 * hour's shadow over the top.
 *
 * Variants are not cosmetic noise. A variant changes the roof's shape, how many
 * floors there are, whether the walls are brick or render or boards, what is in
 * the front garden and what is leaning against the wall — so a street of eight
 * houses is eight houses, not one house eight times.
 */

import { CONFIG, type BuildingKind } from '../config';
import {
  INK,
  INK_SOFT,
  alpha,
  blobPts,
  boxPts,
  hatch,
  ink,
  inkBlob,
  inkBox,
  inkLine,
  inkOf,
  jit,
  mix,
  nz,
  shade,
  speckle,
  sprite,
  trace,
  tufts,
  type Pt,
} from './ink';

const C = CONFIG.colors;

/** The art is drawn in a 44-unit box; the sprite leaves room around it. */
const S = 44;
const PAD_X = 9;
const PAD_T = 15;
const PAD_B = 8;
const SPRITE_W = S + PAD_X * 2;
const SPRITE_H = S + PAD_T + PAD_B;
const SCALE = 3;

/** Where a lit window sits, in the 44-unit box. */
export interface Light {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Lower lights come on first as a building fills up. */
  order: number;
  /** Shop signs and office floors glow rather than just brighten. */
  warm: number;
}

export interface BuiltSprite {
  canvas: HTMLCanvasElement;
  /** Subtract these to line the sprite up with the tile's top-left corner. */
  ox: number;
  oy: number;
  lights: Light[];
  /** Where smoke should come from, if anywhere. */
  chimney: [number, number] | null;
  /** The footprint the ground shadow is cast from. */
  foot: { x: number; w: number; h: number };
}

// ------------------------------------------------------------------- pieces

type WallTex = 'plaster' | 'brick' | 'timber' | 'render' | 'stone';

/**
 * A wall: colour, then whatever the material does to it, then the ink. Brick
 * gets courses, boards get seams, plaster gets grit and a stain under the sill.
 */
function wall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  seed: number,
  tex: WallTex,
): void {
  const pts = boxPts(x, y, w, h);
  ink(ctx, pts, seed, { fill: color, lw: 1.2 });
  ctx.save();
  trace(ctx, pts, seed, 0.7, true);
  ctx.clip();

  if (tex === 'brick') {
    const course = 2.9;
    for (let row = 0, r = 0; y + row < y + h; row += course, r++) {
      inkLine(ctx, x - 1, y + row, x + w + 1, y + row, seed + r * 7, alpha(shade(color, -70), 0.5), 0.6, 0.35);
      for (let bx = (r % 2 ? 0 : 2.6); bx < w; bx += 5.2) {
        inkLine(
          ctx, x + bx, y + row, x + bx, y + row + course,
          seed + r * 13 + bx, alpha(shade(color, -70), 0.33), 0.5, 0.2,
        );
      }
    }
  } else if (tex === 'timber') {
    for (let bx = 2.4; bx < w; bx += 3.4) {
      inkLine(ctx, x + bx, y, x + bx, y + h, seed + bx * 11, alpha(shade(color, -60), 0.42), 0.6, 0.3);
    }
  } else if (tex === 'stone') {
    for (let k = 0; k < 14; k++) {
      const sx = x + nz(seed + k * 5) * (w - 4) + 1;
      const sy = y + nz(seed + k * 9) * (h - 4) + 1;
      inkBlob(ctx, sx, sy, 2 + nz(seed + k) * 1.4, 1.4 + nz(seed + k * 3), seed + k * 17, {
        fill: alpha(shade(color, k % 2 ? 12 : -14), 0.55),
        ink: alpha(shade(color, -60), 0.35),
        lw: 0.5,
        sides: 7,
        rough: 0.2,
      });
    }
  } else {
    // Render and plaster: grit, and the damp that collects at the foot.
    speckle(ctx, x, y, w, h, Math.round(w * h * 0.055), alpha(shade(color, -46), 0.2), seed + 3, 0.7);
    ctx.fillStyle = alpha(shade(color, -40), 0.14);
    ctx.fillRect(x, y + h - 3.2, w, 3.2);
  }

  // The shaded right-hand third, hatched rather than washed.
  hatch(ctx, x + w * 0.62, y, w * 0.38, h, seed + 29, {
    gap: 2.4,
    angle: -1.05,
    color: alpha(shade(color, -80), 0.2),
    lw: 0.7,
  });
  // A wash of sun down the left edge.
  ctx.fillStyle = 'rgba(255,248,226,0.16)';
  ctx.fillRect(x, y, Math.min(3, w * 0.22), h);
  ctx.restore();
}

/** A window, with a frame, bars, a sill and sometimes something behind it. */
function windowPane(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  o: { order?: number; bars?: boolean; sill?: boolean; arch?: boolean; warm?: number } = {},
  lights?: Light[],
): void {
  const frame = '#f3ead6';
  const pts: Pt[] = o.arch
    ? [
        [x, y + h], [x, y + h * 0.42], [x + w * 0.5, y - h * 0.08], [x + w, y + h * 0.42], [x + w, y + h],
      ]
    : boxPts(x, y, w, h);
  ink(ctx, pts, seed, { fill: frame, ink: alpha(INK, 0.7), lw: 0.9, off: 0.3 });
  const gx = x + 0.8;
  const gy = y + 0.8;
  const gw = w - 1.6;
  const gh = h - 1.6;
  ink(ctx, boxPts(gx, gy, gw, gh), seed + 7, { fill: '#9fc3d6', ink: null, off: 0.25 });
  // Daylight caught in the glass.
  ctx.save();
  trace(ctx, boxPts(gx, gy, gw, gh), seed + 7, 0.5, true);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.moveTo(gx, gy + gh);
  ctx.lineTo(gx + gw * 0.75, gy);
  ctx.lineTo(gx + gw, gy);
  ctx.lineTo(gx + gw * 0.3, gy + gh);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (o.bars !== false && gw > 3.4) {
    inkLine(ctx, gx + gw / 2, gy, gx + gw / 2, gy + gh, seed + 11, alpha(INK, 0.5), 0.6, 0.25);
  }
  if (o.bars !== false && gh > 3.4) {
    inkLine(ctx, gx, gy + gh / 2, gx + gw, gy + gh / 2, seed + 13, alpha(INK, 0.45), 0.6, 0.25);
  }
  if (o.sill !== false) {
    inkBox(ctx, x - 0.9, y + h, w + 1.8, 1.2, seed + 17, { fill: '#e3d9c0', lw: 0.7, off: 0.25 });
  }
  if (lights) lights.push({ x: gx, y: gy, w: gw, h: gh, order: o.order ?? 0, warm: o.warm ?? 1 });
}

/** A front door: panels, a knob and a step worn pale. */
function door(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  color: string,
): void {
  inkBox(ctx, x - 0.8, y - 0.8, w + 1.6, h + 0.8, seed + 2, { fill: '#efe5cd', lw: 0.8, off: 0.25 });
  inkBox(ctx, x, y, w, h, seed, { fill: color, lw: 1 });
  inkBox(ctx, x + 0.9, y + 1, w - 1.8, h * 0.38, seed + 5, {
    fill: alpha(shade(color, -26), 0.8), ink: alpha(INK, 0.3), lw: 0.5, off: 0.2,
  });
  inkBox(ctx, x + 0.9, y + h * 0.5, w - 1.8, h * 0.36, seed + 9, {
    fill: alpha(shade(color, -26), 0.8), ink: alpha(INK, 0.3), lw: 0.5, off: 0.2,
  });
  ctx.fillStyle = '#e8c86a';
  ctx.beginPath();
  ctx.arc(x + w - 1.3, y + h * 0.55, 0.65, 0, Math.PI * 2);
  ctx.fill();
  inkBox(ctx, x - 1.4, y + h, w + 2.8, 1.6, seed + 21, { fill: '#cfc4a8', lw: 0.7, off: 0.25 });
}

/** Clay tiles in scalloped rows, or slate in long courses. */
function roofSkin(
  ctx: CanvasRenderingContext2D,
  pts: readonly Pt[],
  color: string,
  seed: number,
  slate: boolean,
  top: number,
  bottom: number,
  left: number,
  right: number,
): void {
  ink(ctx, pts, seed, { fill: color, lw: 1.3 });
  ctx.save();
  trace(ctx, pts, seed, 0.7, true);
  ctx.clip();
  const step = slate ? 3.2 : 2.6;
  for (let y = top + step, r = 0; y < bottom; y += step, r++) {
    inkLine(ctx, left - 2, y, right + 2, y, seed + r * 19, alpha(shade(color, -72), 0.45), 0.7, 0.45);
    if (!slate) {
      for (let x = left + (r % 2 ? 1.6 : 0); x < right; x += 3.2) {
        inkLine(ctx, x, y, x, y + step, seed + r * 23 + x, alpha(shade(color, -72), 0.26), 0.5, 0.2);
      }
    }
  }
  // Sun on the left slope, shade on the right.
  ctx.fillStyle = 'rgba(255,246,214,0.2)';
  ctx.fillRect(left - 2, top - 2, (right - left) * 0.45, bottom - top + 4);
  hatch(ctx, left + (right - left) * 0.6, top, (right - left) * 0.45, bottom - top, seed + 41, {
    gap: 2.6, angle: -1.1, color: alpha(shade(color, -90), 0.22), lw: 0.7,
  });
  ctx.restore();
}

/** A brick chimney with a pot and a little soot. */
function chimney(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
): [number, number] {
  wall(ctx, x, y, w, h, C.brick, seed, 'brick');
  inkBox(ctx, x - 0.7, y - 1.4, w + 1.4, 1.6, seed + 3, { fill: shade(C.brick, -18), lw: 0.8, off: 0.3 });
  inkBox(ctx, x + w * 0.22, y - 3.6, w * 0.56, 2.4, seed + 7, { fill: '#9a7a60', lw: 0.7, off: 0.25 });
  return [x + w / 2, y - 3.6];
}

/** A picket fence, a clipped hedge or a low garden wall. */
function frontage(
  ctx: CanvasRenderingContext2D,
  y: number,
  seed: number,
  style: 'picket' | 'hedge' | 'wall' | 'none',
): void {
  if (style === 'none') return;
  if (style === 'hedge') {
    for (let x = 2; x < S - 2; x += 5.4) {
      inkBlob(ctx, x + 2.4, y, 3.1, 2.2, seed + x * 7, {
        fill: nz(seed + x) > 0.5 ? C.treeDark : C.tree,
        lw: 0.8,
        sides: 9,
        rough: 0.22,
      });
    }
    tufts(ctx, S / 2, y - 1.6, 6, S * 0.4, 2.2, alpha(C.treeLight, 0.8), seed + 9, 0.6);
    return;
  }
  if (style === 'wall') {
    wall(ctx, 2.5, y - 2, S - 5, 3.6, '#c9bda2', seed, 'stone');
    return;
  }
  inkLine(ctx, 2.5, y - 0.4, S - 2.5, y - 0.4, seed + 1, '#e7dcc2', 1.3, 0.5);
  for (let x = 3; x < S - 3; x += 2.9) {
    inkLine(ctx, x, y - 2.6, x, y + 1.4, seed + x * 5, '#efe5cd', 1.2, 0.4);
  }
  inkLine(ctx, 2.5, y - 2.1, S - 2.5, y - 2.1, seed + 2, alpha(INK, 0.35), 0.7, 0.5);
}

/** The strip of pavement every building sits on, with its slab joints. */
function forecourt(ctx: CanvasRenderingContext2D, y: number, seed: number): void {
  // The plot reaches the edges of the tile: a building with a margin of lawn
  // all round looks like a stamp, not like somewhere on a street.
  inkBox(ctx, 0.4, y, S - 0.8, S - y + 0.6, seed, {
    fill: '#cec5ae', ink: alpha(INK, 0.3), lw: 0.7, off: 0.3,
  });
  speckle(ctx, 0.4, y, S - 0.8, S - y, 56, alpha(INK, 0.12), seed + 5, 0.7);
  for (let x = 6; x < S - 3; x += 7) {
    inkLine(ctx, x, y + 0.5, x, S - 1, seed + x * 3, alpha(INK, 0.2), 0.55, 0.3);
  }
}

/** A bicycle, a bin, a crate, a pot: the clutter that makes a street a street. */
function prop(
  ctx: CanvasRenderingContext2D,
  kind: 'bike' | 'bin' | 'crate' | 'pot' | 'bench' | 'post',
  x: number,
  y: number,
  seed: number,
): void {
  switch (kind) {
    case 'bike':
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.75;
      for (const wx of [x - 2.2, x + 2.2]) {
        ctx.beginPath();
        ctx.arc(wx, y, 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      inkLine(ctx, x - 2.2, y, x + 0.4, y - 2.6, seed, '#b2443c', 0.9, 0.3);
      inkLine(ctx, x + 0.4, y - 2.6, x + 2.2, y, seed + 1, '#b2443c', 0.9, 0.3);
      inkLine(ctx, x - 1.6, y - 2.9, x + 0.6, y - 2.9, seed + 2, INK, 0.7, 0.3);
      break;
    case 'bin':
      inkBox(ctx, x - 1.9, y - 4.4, 3.8, 4.6, seed, { fill: '#5f6b62', lw: 0.8 });
      inkBox(ctx, x - 2.4, y - 5.3, 4.8, 1.2, seed + 3, { fill: '#48544c', lw: 0.7, off: 0.25 });
      break;
    case 'crate':
      inkBox(ctx, x - 2.6, y - 3.4, 5.2, 3.6, seed, { fill: '#b78a56', lw: 0.8 });
      inkLine(ctx, x - 2.6, y - 1.7, x + 2.6, y - 1.7, seed + 2, alpha(INK, 0.4), 0.6, 0.3);
      break;
    case 'pot':
      ink(ctx, [[x - 1.8, y], [x + 1.8, y], [x + 1.3, y - 2.6], [x - 1.3, y - 2.6]], seed, {
        fill: '#b9714c', lw: 0.8,
      });
      inkBlob(ctx, x, y - 3.4, 2.1, 1.6, seed + 5, { fill: C.tree, lw: 0.7, sides: 8, rough: 0.25 });
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = ['#e8768f', '#f0cf6a', '#efe6d4'][k % 3];
        ctx.beginPath();
        ctx.arc(x + jit(seed + k * 9, 1.7), y - 3.8 + jit(seed + k * 13, 1), 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'bench':
      inkBox(ctx, x - 4.6, y - 2.4, 9.2, 1.5, seed, { fill: '#9a7149', lw: 0.8 });
      inkBox(ctx, x - 4.6, y - 4.4, 9.2, 1.4, seed + 1, { fill: '#a87c50', lw: 0.8 });
      inkLine(ctx, x - 3.8, y - 1, x - 3.8, y + 1.2, seed + 2, '#6f5234', 1.1, 0.3);
      inkLine(ctx, x + 3.8, y - 1, x + 3.8, y + 1.2, seed + 3, '#6f5234', 1.1, 0.3);
      break;
    case 'post':
      inkLine(ctx, x, y, x, y - 6.5, seed, '#4b4a4e', 1.3, 0.3);
      inkBlob(ctx, x, y - 7.2, 1.3, 1.1, seed + 3, { fill: '#6c6a6f', lw: 0.6, sides: 7 });
      break;
  }
}

// ---------------------------------------------------------------- the houses

function drawHouse(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const roofKind = ['gable', 'hip', 'mansard', 'gable'][v % 4];
  const tall = nz(v * 7 + 1) > 0.45;
  const tex: WallTex = (['plaster', 'brick', 'timber', 'render', 'brick'] as WallTex[])[v % 5];
  const body = tex === 'brick' ? C.brick : tex === 'timber' ? C.timber : mix(C.plaster, C.house, nz(v * 3) * 0.5);
  const roofCol = [C.roofWarm, C.roofTile, C.roofSlate, C.roofGreen][Math.floor(nz(v * 11) * 4) % 4];
  const slate = roofCol === C.roofSlate;
  const fence = (['picket', 'hedge', 'wall', 'none', 'picket', 'hedge'] as const)[v % 6];
  const ground = 41;
  const bodyTop = tall ? 17 : 22;
  const bodyBottom = ground - 1;
  const left = 6.5;
  const right = S - 6.5;
  const w = right - left;

  forecourt(ctx, 30, v);
  // A path from the gate to the door, worn pale where feet go.
  ink(ctx, [[S / 2 - 2.6, ground], [S / 2 + 2.6, ground], [S / 2 + 3.4, S - 1], [S / 2 - 3.4, S - 1]], v + 61, {
    fill: '#d8ceb2', ink: alpha(INK, 0.25), lw: 0.7,
  });
  frontage(ctx, 38.5, v + 5, fence);

  // Body, then roof over it.
  wall(ctx, left, bodyTop, w, bodyBottom - bodyTop, body, v * 17 + 3, tex);

  let chim: BuiltSprite['chimney'] = null;
  const ridge = tall ? 5.5 : 7.5;
  if (roofKind === 'gable') {
    const eaves = bodyTop + 1.5;
    roofSkin(
      ctx,
      [[left - 3, eaves], [S / 2, ridge], [right + 3, eaves], [right + 1.4, eaves + 2.2], [left - 1.4, eaves + 2.2]],
      roofCol, v * 13, slate, ridge, eaves + 2.2, left - 3, right + 3,
    );
    inkLine(ctx, S / 2, ridge, S / 2, eaves, v + 31, alpha(INK, 0.3), 0.8, 0.4);
    // A small dormer on some of them.
    if (nz(v * 19) > 0.62) {
      const dx = S / 2 - 3.4;
      ink(ctx, [[dx - 1, eaves - 2], [dx + 3.4, eaves - 6.5], [dx + 7.8, eaves - 2]], v + 44, {
        fill: shade(roofCol, -12), lw: 0.9,
      });
      windowPane(ctx, dx + 1.6, eaves - 3.4, 3.6, 3, v + 47, { order: 4, bars: false, sill: false }, lights);
    }
    chim = chimney(ctx, nz(v * 23) > 0.5 ? right - 7 : left + 3, ridge + 2.5, 4.4, bodyTop - ridge - 0.5, v + 71);
  } else if (roofKind === 'hip') {
    const eaves = bodyTop + 1.5;
    roofSkin(
      ctx,
      [[left - 3, eaves], [S / 2 - 6, ridge + 1], [S / 2 + 6, ridge + 1], [right + 3, eaves],
        [right + 1.4, eaves + 2.2], [left - 1.4, eaves + 2.2]],
      roofCol, v * 13, slate, ridge, eaves + 2.2, left - 3, right + 3,
    );
    inkLine(ctx, S / 2 - 6, ridge + 1, S / 2 + 6, ridge + 1, v + 33, alpha(INK, 0.35), 0.9, 0.4);
    chim = chimney(ctx, right - 9, ridge + 2, 4.2, bodyTop - ridge - 0.5, v + 73);
  } else {
    // Mansard: a steep lower slope, a shallow cap, and a band between them.
    const eaves = bodyTop + 1.5;
    const brk = eaves - 5.5;
    roofSkin(
      ctx, [[left - 3, eaves], [left + 1.5, brk], [right - 1.5, brk], [right + 3, eaves]],
      roofCol, v * 13, slate, brk, eaves, left - 3, right + 3,
    );
    roofSkin(
      ctx, [[left + 1, brk], [S / 2 - 3, ridge + 2], [S / 2 + 3, ridge + 2], [right - 1, brk]],
      shade(roofCol, -14), v * 29, true, ridge + 2, brk, left, right,
    );
    chim = chimney(ctx, left + 2.5, ridge + 3, 4, bodyTop - ridge - 2, v + 79);
  }

  // Windows and the door. Two or three across, one or two floors.
  const cols = w > 28 ? 3 : 2;
  const winW = 6.2;
  const gap = (w - cols * winW) / (cols + 1);
  const doorW = 6.4;
  const doorX = S / 2 - doorW / 2;
  const doorTop = bodyBottom - 9.6;
  for (let c = 0; c < cols; c++) {
    const wx = left + gap + c * (winW + gap);
    if (tall) {
      windowPane(ctx, wx, bodyTop + 3.2, winW, 5.6, v * 31 + c, { order: c + 3, arch: nz(v * 5) > 0.8 }, lights);
    }
    const lowY = doorTop + 1.4;
    if (Math.abs(wx + winW / 2 - S / 2) > doorW / 2 + 1.5) {
      windowPane(ctx, wx, lowY, winW, 5.4, v * 37 + c, { order: c }, lights);
      // A window box under one of them.
      if (c === 0 && nz(v * 41) > 0.5) {
        inkBox(ctx, wx - 0.6, lowY + 5.8, winW + 1.2, 1.8, v + 83, { fill: '#a9693f', lw: 0.7, off: 0.25 });
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = ['#e8768f', '#f0cf6a', '#efe6d4', '#d06a86'][k];
          ctx.beginPath();
          ctx.arc(wx + 0.9 + k * 1.5, lowY + 5.6, 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (!tall) {
      windowPane(ctx, wx, bodyTop + 2.4, winW, 4.4, v * 43 + c, { order: c + 2 }, lights);
    }
  }
  door(ctx, doorX, doorTop, doorW, 9.6, v * 47, pick3(v, ['#4e6f52', '#8a4038', '#3e5570', '#7b5b32']));
  // A porch light beside the door; it is the first thing to come on at dusk.
  lights.push({ x: doorX + doorW + 1, y: doorTop + 1.6, w: 1.6, h: 2, order: -1, warm: 1.4 });
  inkBox(ctx, doorX + doorW + 1, doorTop + 1.6, 1.6, 2, v + 91, { fill: '#f0e2b8', lw: 0.6, off: 0.2 });

  // Something in the garden, and a downpipe at the corner.
  inkLine(ctx, right - 0.8, bodyTop + 2, right - 0.8, bodyBottom, v + 97, alpha(INK, 0.4), 0.8, 0.25);
  const clutter = (['pot', 'bike', 'bin', 'crate'] as const)[Math.floor(nz(v * 53) * 4) % 4];
  prop(ctx, clutter, nz(v * 59) > 0.5 ? 10 : S - 10, ground + 2.4, v + 101);
  tufts(ctx, S / 2 - 12, ground + 1, 5, 4, 2.4, alpha(C.treeDark, 0.6), v + 103, 0.6);
  tufts(ctx, S / 2 + 12, ground + 1.6, 4, 3.4, 2, alpha(C.treeDark, 0.5), v + 107, 0.6);
  return chim;
}

function pick3<T>(seed: number, list: readonly T[]): T {
  return list[Math.floor(nz(seed * 7919 + 13) * list.length) % list.length];
}

// ------------------------------------------------------------- the apartments

function drawApartment(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const floors = 4 + (v % 3);
  const tex: WallTex = (['brick', 'render', 'brick', 'plaster'] as WallTex[])[v % 4];
  const body = tex === 'brick' ? shade(C.brick, nz(v * 3) * 20 - 10) : mix(C.plaster, C.apartment, 0.35);
  const left = 5.5;
  const right = S - 5.5;
  const w = right - left;
  const ground = 41;
  const top = 10 - (floors - 4) * 1.2;
  const shopfront = nz(v * 13) > 0.5;

  forecourt(ctx, 33, v);
  wall(ctx, left, top, w, ground - top - 1, body, v * 19, tex);

  // Parapet, water tank, aerial, and the lines people hang washing from.
  inkBox(ctx, left - 1.6, top - 2.4, w + 3.2, 2.8, v + 3, { fill: shade(body, 24), lw: 1 });
  inkBox(ctx, right - 11, top - 6.4, 6.4, 4.2, v + 7, { fill: '#8e939b', lw: 0.9 });
  inkLine(ctx, right - 8, top - 6.4, right - 8, top - 9.6, v + 9, INK, 0.8, 0.3);
  inkLine(ctx, left + 4, top - 2.6, left + 4, top - 8.2, v + 11, '#555a62', 0.9, 0.3);
  for (let k = 0; k < 3; k++) {
    inkLine(ctx, left + 2.4, top - 7.4 + k * 0.9, left + 6.2, top - 8 + k * 0.9, v + 13 + k, alpha(INK, 0.5), 0.5, 0.2);
  }

  // Floors of windows with balcony rails; the ground floor is a shop or a lobby.
  const rows = floors;
  const cols = 3;
  const fh = (ground - top - (shopfront ? 11 : 9)) / rows;
  const winW = (w - 6) / cols - 2;
  for (let r = 0; r < rows; r++) {
    const wy = top + 3 + r * fh;
    for (let c = 0; c < cols; c++) {
      const wx = left + 3 + c * (winW + 2);
      windowPane(ctx, wx, wy, winW, Math.min(4.6, fh - 2.4), v * 23 + r * 7 + c, {
        order: (rows - r) * 3 + c,
        bars: false,
      }, lights);
      // Half the flats get a balcony rail across the window.
      if ((r + c + v) % 2 === 0) {
        const by = wy + Math.min(4.6, fh - 2.4) + 1.1;
        inkLine(ctx, wx - 0.8, by, wx + winW + 0.8, by, v + r * 31 + c, alpha(INK, 0.55), 0.9, 0.3);
        for (let b = 0; b <= 3; b++) {
          inkLine(ctx, wx + (winW / 3) * b, by - 1.4, wx + (winW / 3) * b, by, v + b, alpha(INK, 0.4), 0.5, 0.2);
        }
      }
    }
  }

  if (shopfront) {
    inkBox(ctx, left + 1, ground - 11, w - 2, 10, v + 41, { fill: shade(body, -26), lw: 1 });
    windowPane(ctx, left + 3, ground - 9, w * 0.5, 6.4, v + 43, { order: 0, bars: false, warm: 1.5 }, lights);
    door(ctx, right - 9, ground - 9.4, 6, 8.4, v + 47, '#3e5570');
    // An awning over the shop, striped.
    const aw = w - 4;
    for (let k = 0; k * 3.4 < aw; k++) {
      ctx.fillStyle = k % 2 === 0 ? '#f1e7d2' : pick3(v, ['#b2443c', '#3f6e5e', '#2f5578']);
      ctx.fillRect(left + 2 + k * 3.4, ground - 12.6, Math.min(3.4, aw - k * 3.4), 3);
    }
    ink(ctx, boxPts(left + 2, ground - 12.6, aw, 3), v + 51, { ink: alpha(INK, 0.6), lw: 0.9 });
  } else {
    door(ctx, S / 2 - 4, ground - 9.4, 8, 8.4, v + 53, '#3e5570');
    inkBox(ctx, S / 2 - 7, ground - 12.4, 14, 3, v + 57, { fill: shade(body, 30), lw: 0.9 });
    windowPane(ctx, left + 2.5, ground - 8.4, 5.6, 6, v + 59, { order: 1, bars: false }, lights);
    windowPane(ctx, right - 8.1, ground - 8.4, 5.6, 6, v + 61, { order: 2, bars: false }, lights);
  }

  prop(ctx, 'bin', left + 4, ground + 2.2, v + 67);
  prop(ctx, 'bike', right - 7, ground + 2.4, v + 71);
  return null;
}

// ---------------------------------------------------------------- the office

function drawOffice(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const left = 5;
  const right = S - 5;
  const w = right - left;
  const ground = 41;
  const top = 8;
  const setback = nz(v * 7) > 0.45;
  const skin = mix(C.office, '#eef4f8', 0.45);

  forecourt(ctx, 32, v);
  // Plaza: paving, a planter and a flagpole.
  inkBlob(ctx, S / 2, 37.5, 11, 3.4, v + 3, { fill: '#cdc4ae', ink: alpha(INK, 0.25), lw: 0.7, sides: 13 });

  wall(ctx, left, top, w, ground - top - 1, skin, v * 13, 'render');
  if (setback) {
    wall(ctx, left + 6, top - 7, w - 12, 7.4, shade(skin, -8), v * 17, 'render');
    inkBox(ctx, left + 4.6, top - 8.6, w - 9.2, 1.8, v + 7, { fill: shade(skin, 20), lw: 0.9 });
  }
  inkBox(ctx, left - 1.4, top - 1.8, w + 2.8, 2.4, v + 11, { fill: shade(skin, 22), lw: 1 });

  // Bands of glazing: dark spandrel, then the glass, floor after floor.
  const rows = setback ? 5 : 6;
  const fh = (ground - top - 10) / rows;
  const cols = 4;
  const winW = (w - 5) / cols - 1.2;
  for (let r = 0; r < rows; r++) {
    const wy = top + 2.6 + r * fh;
    ctx.fillStyle = alpha('#2c4a60', 0.38);
    ctx.fillRect(left + 1.4, wy - 1.1, w - 2.8, fh - 0.6);
    for (let c = 0; c < cols; c++) {
      const wx = left + 2.5 + c * (winW + 1.2);
      windowPane(ctx, wx, wy, winW, Math.min(3.8, fh - 2), v * 19 + r * 11 + c, {
        order: (rows - r) * 4 + c, bars: false, sill: false, warm: 0.85,
      }, lights);
    }
  }
  if (setback) {
    for (let c = 0; c < 3; c++) {
      windowPane(ctx, left + 8 + c * 6.4, top - 5.4, 5, 3.6, v * 23 + c, {
        order: 40 + c, bars: false, sill: false, warm: 0.85,
      }, lights);
    }
  }

  // A sheen right across the glass: the one thing that says "tower".
  ctx.save();
  trace(ctx, boxPts(left, top, w, ground - top - 1), v * 13, 0.7, true);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.moveTo(left - 2, ground);
  ctx.lineTo(right + 4, top - 2);
  ctx.lineTo(right + 4, top + 3.4);
  ctx.lineTo(left - 2, ground + 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Entrance canopy and revolving door.
  inkBox(ctx, S / 2 - 9, ground - 10.4, 18, 1.8, v + 31, { fill: shade(skin, -24), lw: 1 });
  inkBox(ctx, S / 2 - 7, ground - 8.6, 14, 7.6, v + 33, { fill: alpha('#2c4a60', 0.5), ink: alpha(INK, 0.6), lw: 0.9 });
  lights.push({ x: S / 2 - 6, y: ground - 7.8, w: 12, h: 6.4, order: -2, warm: 1.2 });
  inkLine(ctx, S / 2, ground - 8.6, S / 2, ground - 1, v + 37, alpha(INK, 0.5), 0.8, 0.25);
  // Plant and flagpole.
  inkLine(ctx, left + 2.2, ground - 1, left + 2.2, ground - 13, v + 41, '#8b9099', 0.9, 0.25);
  ink(ctx, [[left + 2.6, ground - 13], [left + 8, ground - 11.8], [left + 2.6, ground - 10.6]], v + 43, {
    fill: pick3(v, ['#c05046', '#3f6e9e', '#d7a63c']), lw: 0.7,
  });
  inkBox(ctx, right - 9, top - (setback ? 1 : 3.4), 4, 2.6, v + 47, { fill: '#8b9099', lw: 0.8 });
  prop(ctx, 'pot', S / 2 + 13, ground + 1.4, v + 51);
  prop(ctx, 'pot', S / 2 - 13, ground + 1.4, v + 53);
  return null;
}

// ------------------------------------------------------------------ the shop

function drawShop(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const left = 4.5;
  const right = S - 4.5;
  const w = right - left;
  const ground = 41;
  const top = 13;
  const trade = v % 5;
  const accent = pick3(v, ['#b2443c', '#3f6e5e', '#2f5578', '#9a5b8e', '#c08a2e']);
  const body = mix(C.plaster, C.shop, 0.3);

  forecourt(ctx, 31, v);
  wall(ctx, left, top, w, ground - top - 1, body, v * 23, v % 2 ? 'brick' : 'plaster');
  // Parapet with a moulded edge.
  inkBox(ctx, left - 1.8, top - 2.6, w + 3.6, 3, v + 3, { fill: shade(body, 26), lw: 1 });
  inkLine(ctx, left - 1.8, top - 0.3, right + 1.8, top - 0.3, v + 5, alpha(INK, 0.4), 0.7, 0.4);

  // The sign board: hand-painted letters suggested by bars, not typed.
  inkBox(ctx, left + 1.5, top + 0.8, w - 3, 5.6, v + 7, { fill: accent, lw: 1 });
  for (let k = 0; k < 7; k++) {
    const bw = 1.2 + nz(v * 7 + k) * 1.9;
    ctx.fillStyle = 'rgba(247,240,222,0.9)';
    ctx.fillRect(left + 4 + k * 3.5, top + 2.4 + jit(v + k, 0.3), bw, 2.4);
  }
  lights.push({ x: left + 1.5, y: top + 0.8, w: w - 3, h: 5.6, order: -3, warm: 0.7 });

  // Striped awning, scalloped along its bottom edge.
  const ay = top + 7;
  const aw = w - 1;
  for (let k = 0; k * 3.6 < aw; k++) {
    ctx.fillStyle = k % 2 === 0 ? '#f3ead3' : accent;
    ctx.fillRect(left + 0.5 + k * 3.6, ay, Math.min(3.6, aw - k * 3.6), 4.6);
  }
  ctx.fillStyle = alpha(INK, 0.18);
  ctx.fillRect(left + 0.5, ay + 3.6, aw, 1);
  // The scalloped bottom edge, one lobe per stripe.
  for (let k = 0; k * 3.6 < aw; k++) {
    ctx.fillStyle = k % 2 === 0 ? '#f3ead3' : accent;
    ctx.beginPath();
    ctx.arc(left + 0.5 + k * 3.6 + 1.8, ay + 4.6, Math.min(1.8, (aw - k * 3.6) / 2), 0, Math.PI);
    ctx.fill();
  }
  ink(ctx, boxPts(left + 0.5, ay, aw, 4.6), v + 11, { ink: alpha(INK, 0.6), lw: 1 });

  // Display window, door, and whatever this shop sells out front.
  const winTop = ay + 7;
  windowPane(ctx, left + 2, winTop, w * 0.56, ground - winTop - 2, v + 13, {
    order: 0, bars: false, warm: 1.3,
  }, lights);
  door(ctx, right - 9.5, winTop + 0.6, 7, ground - winTop - 2.6, v + 17, accent);
  // Goods: fruit boxes, flower buckets, a chalkboard, a bike rack.
  if (trade === 0) {
    for (let k = 0; k < 3; k++) {
      prop(ctx, 'crate', left + 5 + k * 6, ground + 2.6, v + 19 + k);
      for (let f = 0; f < 4; f++) {
        ctx.fillStyle = ['#d9663f', '#d8ae3a', '#8bb04a'][k % 3];
        ctx.beginPath();
        ctx.arc(left + 3.2 + k * 6 + f * 1.3, ground - 0.8, 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (trade === 1) {
    for (let k = 0; k < 3; k++) prop(ctx, 'pot', left + 5 + k * 5.5, ground + 2.8, v + 23 + k);
  } else if (trade === 2) {
    ink(ctx, [[left + 4, ground + 3], [left + 11, ground + 3], [left + 10, ground - 4], [left + 5, ground - 4]], v + 29, {
      fill: '#3c3a36', lw: 0.9,
    });
    for (let k = 0; k < 3; k++) {
      inkLine(ctx, left + 6, ground - 2.4 + k * 1.6, left + 9, ground - 2.4 + k * 1.6, v + k, 'rgba(240,236,220,0.75)', 0.6, 0.3);
    }
    prop(ctx, 'bench', right - 10, ground + 3, v + 31);
  } else if (trade === 3) {
    prop(ctx, 'bike', left + 7, ground + 2.6, v + 37);
    prop(ctx, 'bike', left + 13, ground + 2.6, v + 41);
  } else {
    prop(ctx, 'crate', left + 6, ground + 2.6, v + 43);
    prop(ctx, 'bin', right - 6, ground + 2.4, v + 47);
  }
  // A hanging sign on a bracket, off to one side.
  inkLine(ctx, right - 2, top + 9, right + 2.6, top + 9, v + 53, '#4b4a4e', 0.9, 0.3);
  inkBox(ctx, right - 0.6, top + 9.4, 4.4, 4, v + 57, { fill: shade(accent, -14), lw: 0.9 });
  return null;
}

// ------------------------------------------------------------------ the park

function drawPark(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const feature = v % 3;
  // Lawn with a soft, uneven edge rather than a rounded rectangle.
  inkBlob(ctx, S / 2, S / 2 + 1, S / 2 - 1.5, S / 2 - 3, v * 7, {
    fill: C.park, ink: alpha(inkOf(C.park), 0.8), lw: 1.2, sides: 17, rough: 0.055,
  });
  ctx.save();
  trace(ctx, blobPts(S / 2, S / 2 + 1, S / 2 - 1.5, S / 2 - 3, v * 7, 17, 0.055), v * 7, 0.7, true);
  ctx.clip();
  speckle(ctx, 0, 0, S, S, 150, alpha(C.treeDark, 0.18), v + 3, 0.8);
  // A path curving through.
  ctx.strokeStyle = '#d9cfae';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-2, 27 + jit(v, 3));
  ctx.quadraticCurveTo(S / 2, 18 + jit(v + 1, 5), S + 2, 29 + jit(v + 2, 3));
  ctx.stroke();
  ctx.strokeStyle = alpha(INK, 0.16);
  ctx.lineWidth = 0.7;
  ctx.stroke();

  if (feature === 0) {
    // A pond with reeds and a duck or two.
    inkBlob(ctx, 13, 14, 8, 5.2, v + 7, { fill: C.water[0], lw: 1, sides: 13, rough: 0.14 });
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillRect(9, 12.4, 5, 0.9);
    ctx.fillRect(12, 15.6, 3.6, 0.7);
    tufts(ctx, 7, 18, 7, 3, 4.4, C.treeDark, v + 11, 0.7);
    tufts(ctx, 20, 17, 5, 2.4, 3.6, C.conifer, v + 13, 0.7);
    for (let k = 0; k < 2; k++) {
      inkBlob(ctx, 12 + k * 4, 13 + k, 1.5, 1, v + 17 + k, { fill: '#f3ecd8', lw: 0.5, sides: 7 });
    }
  } else if (feature === 1) {
    // A bandstand: hexagonal roof on posts.
    const bx = 14;
    const by = 15;
    inkBlob(ctx, bx, by + 4, 8, 3, v + 7, { fill: '#cfc4a4', lw: 0.8, sides: 11 });
    for (const px of [bx - 6, bx - 2, bx + 2, bx + 6]) {
      inkLine(ctx, px, by + 4, px, by - 2, v + px, '#efe5cd', 1.1, 0.25);
    }
    ink(ctx, [[bx - 8, by - 2], [bx, by - 8], [bx + 8, by - 2]], v + 13, { fill: C.roofGreen, lw: 1.1 });
    inkLine(ctx, bx, by - 8, bx, by - 10, v + 17, INK, 0.8, 0.2);
  } else {
    // A playground: swings and a sandpit.
    inkBlob(ctx, 13, 16, 7, 4.4, v + 7, { fill: C.sand, lw: 0.8, sides: 11, rough: 0.15 });
    speckle(ctx, 7, 12, 12, 8, 30, alpha('#b39a62', 0.5), v + 9, 0.7);
    inkLine(ctx, 8, 20, 11, 11, v + 11, '#7d8690', 1, 0.25);
    inkLine(ctx, 18, 20, 15, 11, v + 13, '#7d8690', 1, 0.25);
    inkLine(ctx, 11, 11, 15, 11, v + 17, '#7d8690', 1, 0.25);
    for (const sx of [12, 14.6]) {
      inkLine(ctx, sx, 11.4, sx, 16.4, v + sx, alpha(INK, 0.6), 0.5, 0.2);
      inkBox(ctx, sx - 1, 16.4, 2, 0.9, v + sx + 1, { fill: '#c0503f', lw: 0.5, off: 0.2 });
    }
  }

  // Trees, beds and benches around the edge.
  for (const [px, py, r] of [[31, 13, 6.4], [35, 30, 5.2], [10, 33, 4.6]] as const) {
    const sp = Math.floor(nz(v * 13 + px) * 3);
    paintTree(ctx, px, py, r, sp, v + px * 7);
  }
  for (let k = 0; k < 3; k++) {
    const fx = 20 + k * 6;
    inkBlob(ctx, fx, 37, 2.8, 1.8, v + k * 19, { fill: C.treeDark, lw: 0.7, sides: 9, rough: 0.2 });
    for (let f = 0; f < 4; f++) {
      ctx.fillStyle = ['#e8768f', '#f0cf6a', '#efe6d4', '#c47fd0'][(k + f) % 4];
      ctx.beginPath();
      ctx.arc(fx + jit(v + k * 7 + f, 2.2), 36.6 + jit(v + f, 1.2), 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  prop(ctx, 'bench', 24, 25, v + 23);
  prop(ctx, 'bench', 13, 30, v + 29);
  prop(ctx, 'post', 34, 22, v + 31);
  lights.push({ x: 33.2, y: 13.6, w: 1.6, h: 1.6, order: -4, warm: 1.6 });
  return null;
}

// ------------------------------------------------------ transit and utilities

function drawBus(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const ground = 40;
  forecourt(ctx, 26, v);
  // A kerb strip in front, with a yellow line painted along it.
  inkLine(ctx, 3, ground + 2.6, S - 3, ground + 2.6, v + 1, alpha('#d8b23c', 0.75), 1.3, 0.5);
  // Shelter: glass back and sides under a flat roof.
  const left = 7;
  const w = S - 14;
  const top = 18;
  inkBox(ctx, left, top, w, ground - top, v + 3, {
    fill: 'rgba(186,216,222,0.5)', ink: alpha(INK, 0.55), lw: 1,
  });
  for (let k = 1; k < 3; k++) {
    inkLine(ctx, left + (w / 3) * k, top, left + (w / 3) * k, ground, v + k * 7, alpha(INK, 0.35), 0.7, 0.25);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(left + 1, ground - 1);
  ctx.lineTo(left + w * 0.6, top + 1);
  ctx.lineTo(left + w * 0.85, top + 1);
  ctx.lineTo(left + w * 0.3, ground - 1);
  ctx.closePath();
  ctx.fill();
  inkBox(ctx, left - 2.4, top - 3.4, w + 4.8, 3.6, v + 11, { fill: C.bus, lw: 1.1 });
  inkLine(ctx, left - 2.4, top - 1.2, left + w + 2.4, top - 1.2, v + 13, alpha(INK, 0.35), 0.7, 0.4);
  prop(ctx, 'bench', S / 2, ground - 2, v + 17);
  // The flag on its pole, with the timetable under it.
  inkLine(ctx, S - 8, ground, S - 8, 11, v + 19, '#4b5059', 1.4, 0.25);
  inkBox(ctx, S - 12.5, 8, 9, 5.4, v + 23, { fill: '#f1e8d2', lw: 1 });
  inkBlob(ctx, S - 8, 10.7, 2.2, 2.2, v + 29, { fill: C.bus, ink: alpha(INK, 0.6), lw: 0.8, sides: 9 });
  lights.push({ x: S - 12.5, y: 8, w: 9, h: 5.4, order: -3, warm: 1.2 });
  lights.push({ x: left + 2, y: top + 1.6, w: w - 4, h: 3, order: -2, warm: 0.8 });
  return null;
}

function drawMetro(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const ground = 40;
  forecourt(ctx, 24, v);
  // The stair well: a dark mouth with steps going down into it.
  inkBox(ctx, 10, 22, S - 20, ground - 22, v + 3, { fill: '#2b3140', lw: 1.2 });
  for (let k = 0; k < 5; k++) {
    inkLine(ctx, 11, 24 + k * 2.9, S - 11, 24 + k * 2.9, v + k * 7, alpha('#8d97a8', 0.75 - k * 0.1), 1, 0.3);
  }
  // Railings down both sides.
  for (const rx of [10, S - 10]) {
    inkLine(ctx, rx, 22, rx, ground, v + rx, '#9aa3b2', 1.1, 0.25);
    inkLine(ctx, rx - 1.4, 21.4, rx + 1.4, 21.4, v + rx + 1, '#9aa3b2', 1, 0.25);
  }
  // A canopy on two posts, and the M on a totem.
  inkBox(ctx, 6, 15, S - 12, 5.4, v + 11, { fill: C.metro, lw: 1.2 });
  inkLine(ctx, 6, 17.4, S - 6, 17.4, v + 13, alpha(INK, 0.3), 0.7, 0.4);
  inkLine(ctx, 8.5, 20.4, 8.5, 24, v + 17, '#565c6b', 1.1, 0.25);
  inkLine(ctx, S - 8.5, 20.4, S - 8.5, 24, v + 19, '#565c6b', 1.1, 0.25);
  inkBlob(ctx, S / 2, 9.5, 6.4, 5.4, v + 23, { fill: '#f2e9d4', lw: 1.1, sides: 11, rough: 0.07 });
  ctx.fillStyle = C.metro;
  ctx.font = 'bold 9px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M', S / 2 + jit(v, 0.4), 10 + jit(v + 1, 0.4));
  lights.push({ x: S / 2 - 6, y: 4.4, w: 12, h: 10, order: -4, warm: 1.5 });
  lights.push({ x: 11, y: 23, w: S - 22, h: 4, order: -2, warm: 0.9 });
  prop(ctx, 'bin', 6, ground + 1.6, v + 29);
  return null;
}

function drawWaterworks(ctx: CanvasRenderingContext2D, v: number, lights: Light[]): BuiltSprite['chimney'] {
  const ground = 41;
  forecourt(ctx, 20, v);
  // A riveted tank on legs, a pump house, and the pipe between them.
  const tx0 = 15;
  const ty0 = 22;
  inkBlob(ctx, tx0, ty0, 10.5, 10, v + 3, { fill: shade(C.waterworks, -18), lw: 1.3, sides: 15, rough: 0.05 });
  inkBlob(ctx, tx0 - 1, ty0 - 1.5, 7, 6.4, v + 7, {
    fill: shade(C.waterworks, 18), ink: alpha(INK, 0.4), lw: 0.8, sides: 13, rough: 0.07,
  });
  ctx.save();
  trace(ctx, blobPts(tx0, ty0, 10.5, 10, v + 3, 15, 0.05), v + 3, 0.7, true);
  ctx.clip();
  for (let k = 0; k < 18; k++) {
    ctx.fillStyle = alpha(INK, 0.3);
    ctx.beginPath();
    ctx.arc(tx0 - 9 + (k % 6) * 3.6, ty0 - 8 + Math.floor(k / 6) * 6.2, 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  inkLine(ctx, tx0 - 11, ty0 + 3, tx0 + 11, ty0 + 3, v + 11, alpha(INK, 0.35), 0.8, 0.5);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  ctx.ellipse(tx0 - 4, ty0 - 4.4, 3.4, 2.2, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  inkLine(ctx, tx0 - 5, ty0 + 9, tx0 - 6, ground, v + 13, '#7e8590', 1.4, 0.25);
  inkLine(ctx, tx0 + 5, ty0 + 9, tx0 + 6, ground, v + 17, '#7e8590', 1.4, 0.25);
  inkBox(ctx, tx0 + 9, 23, 11, 2.6, v + 19, { fill: '#99a0ab', lw: 0.9 });
  wall(ctx, 27, 26, 13, ground - 27, '#b9ad93', v + 23, 'stone');
  ink(ctx, [[25.6, 26.4], [33.5, 21.4], [41.4, 26.4]], v + 29, { fill: C.roofSlate, lw: 1.1 });
  windowPane(ctx, 30, 29, 6.4, 5, v + 31, { order: 0 }, lights);
  prop(ctx, 'crate', 24, ground + 2, v + 37);
  // A puddle, because something always leaks.
  inkBlob(ctx, 10, ground + 1.5, 4.6, 1.8, v + 41, {
    fill: alpha(C.water[0], 0.55), ink: alpha(INK, 0.2), lw: 0.5, sides: 11, rough: 0.2,
  });
  return null;
}

// ----------------------------------------------------------------- the trees

/**
 * One tree, drawn at a point. Four species, each a stack of inked lobes with
 * the light always coming from the top-left, a trunk that forks, and leaf
 * speckle around the rim so the canopy has an edge rather than a silhouette.
 */
export function paintTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  species: number,
  seed: number,
): void {
  // The shadow the tree sits in.
  inkBlob(ctx, x + r * 0.3, y + r * 0.42, r * 1.05, r * 0.42, seed + 1, {
    fill: alpha('#2a4423', 0.26), ink: null, sides: 11, rough: 0.18,
  });

  if (species === 1) {
    // Conifer: skirts of needles, widest at the bottom.
    const h = r * 3.1;
    inkLine(ctx, x, y + r * 0.3, x, y - h * 0.4, seed + 2, shade(C.trunk, -18), r * 0.26, 0.3);
    for (let k = 3; k >= 0; k--) {
      const ky = y + r * 0.2 - (k * h) / 4.6;
      const kw = r * (1.15 - k * 0.2);
      const pts: Pt[] = [];
      pts.push([x, ky - h * 0.3]);
      for (let s = 3; s >= 0; s--) {
        pts.push([x + kw * (0.3 + s * 0.24), ky - (s * h) / 22]);
      }
      pts.push([x + kw * 0.2, ky + 0.6]);
      pts.push([x - kw * 0.2, ky + 0.6]);
      for (let s = 0; s < 4; s++) {
        pts.push([x - kw * (0.3 + (3 - s) * 0.24), ky - ((3 - s) * h) / 22]);
      }
      ink(ctx, pts, seed + k * 13, {
        fill: shade(C.conifer, k * 7 - 6),
        ink: alpha(inkOf(C.conifer), 0.85),
        lw: 0.9,
        amp: 0.5,
      });
    }
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(x - r * 0.2, y - h * 0.62);
    ctx.lineTo(x - r * 0.75, y);
    ctx.lineTo(x - r * 0.25, y);
    ctx.closePath();
    ctx.fill();
    return;
  }

  if (species === 3) {
    // A bush: three low lobes, nothing above knee height.
    for (const [ox, oy, k] of [[-r * 0.4, 0, 0.85], [r * 0.42, r * 0.05, 0.78], [0, -r * 0.35, 0.9]] as const) {
      inkBlob(ctx, x + ox, y + oy, r * k, r * k * 0.72, seed + ox * 31 + 7, {
        fill: shade(C.tree, ox < 0 ? 14 : -10),
        ink: alpha(inkOf(C.tree), 0.8),
        lw: 0.9,
        sides: 11,
        rough: 0.19,
      });
    }
    tufts(ctx, x, y + r * 0.3, 5, r * 0.8, r * 0.5, alpha(C.treeDark, 0.6), seed + 21, 0.6);
    return;
  }

  // Broadleaf and birch: a forked trunk under a stack of lobes.
  const birch = species === 2;
  const trunkCol = birch ? '#e7e2d2' : C.trunk;
  const leafCol = birch ? C.birch : C.tree;
  const th = r * (birch ? 2.1 : 1.5);
  inkLine(ctx, x, y + r * 0.3, x + jit(seed, r * 0.1), y - th, seed + 3, trunkCol, r * (birch ? 0.2 : 0.3), 0.3);
  inkLine(ctx, x, y - th * 0.55, x - r * 0.42, y - th * 0.95, seed + 5, trunkCol, r * 0.16, 0.3);
  inkLine(ctx, x, y - th * 0.7, x + r * 0.4, y - th, seed + 7, trunkCol, r * 0.15, 0.3);
  if (birch) {
    for (let k = 0; k < 4; k++) {
      inkLine(ctx, x - r * 0.2, y - k * r * 0.45, x + r * 0.2, y - k * r * 0.45 - 0.2, seed + k * 11, alpha(INK, 0.45), 0.6, 0.1);
    }
  }
  const lobes: readonly (readonly [number, number, number])[] = [
    [-r * 0.55, -th * 0.35, 0.78],
    [r * 0.55, -th * 0.3, 0.72],
    [0, -th * 0.75, 0.9],
    [-r * 0.2, -th * 0.15, 0.62],
    [r * 0.28, -th * 0.68, 0.6],
  ];
  for (const [ox, oy, k] of lobes) {
    inkBlob(ctx, x + ox, y + oy - r * 0.3, r * k, r * k * 0.88, seed + ox * 29 + oy * 7 + 11, {
      fill: shade(leafCol, ox < 0 && oy < -th * 0.3 ? 20 : ox > 0 ? -14 : 2),
      ink: alpha(inkOf(leafCol), 0.75),
      lw: 0.9,
      sides: 11,
      rough: 0.2,
    });
  }
  // The sunlit crown, then loose leaves around the edge.
  inkBlob(ctx, x - r * 0.4, y - th * 0.85 - r * 0.2, r * 0.42, r * 0.34, seed + 31, {
    fill: alpha(shade(leafCol, 46), 0.85), ink: null, sides: 9, rough: 0.25,
  });
  ctx.fillStyle = alpha(shade(leafCol, -30), 0.8);
  for (let k = 0; k < 7; k++) {
    const a = nz(seed + k * 17) * Math.PI * 2;
    const rad = r * (0.95 + nz(seed + k * 23) * 0.3);
    ctx.beginPath();
    ctx.ellipse(
      x + Math.cos(a) * rad, y - th * 0.45 + Math.sin(a) * rad * 0.8,
      0.85, 0.55, a, 0, Math.PI * 2,
    );
    ctx.fill();
  }
}

/** A tile of wild ground: two or three trees of the same wood. */
function drawWildTile(ctx: CanvasRenderingContext2D, v: number): void {
  const spots: readonly (readonly [number, number, number])[] = [
    [0.3, 0.4, 1],
    [0.66, 0.56, 0.84],
    [0.42, 0.76, 0.66],
  ];
  // Undergrowth under the trees.
  speckle(ctx, 2, 2, S - 4, S - 4, 60, alpha(C.treeDark, 0.16), v + 3, 0.9);
  for (let k = 0; k < spots.length; k++) {
    const [fx, fy] = spots[(k + v) % spots.length];
    tufts(ctx, fx * S, fy * S + 4, 5, 5, 3, alpha(C.treeDark, 0.5), v + k * 13, 0.7);
  }
  for (let k = 0; k < spots.length; k++) {
    const [fx, fy, scale] = spots[(k + v) % spots.length];
    const species = Math.floor(nz(v * 31 + k * 7) * 4);
    paintTree(ctx, fx * S, fy * S, 7 * scale, species, v * 17 + k * 101);
  }
}

function drawRuinTile(ctx: CanvasRenderingContext2D, v: number): void {
  const ground = 38;
  // A roofless shell: three standing walls, rubble, and weeds in the cracks.
  wall(ctx, 8, 14, S - 17, ground - 14, C.ruin, v * 13, 'stone');
  // Notches knocked out of the top of the wall.
  for (const [nx, nw] of [[2, 6], [13, 5], [22, 4]] as const) {
    if ((nx + v) % 3 === 0) continue;
    inkBox(ctx, 8 + nx, 13.4, nw, 3.4, v + nx, { fill: C.grass[1], ink: null, off: 0 });
  }
  inkBox(ctx, 14, ground - 9, 7, 9, v + 7, { fill: '#4b4238', ink: alpha(INK, 0.5), lw: 0.9 });
  windowPane(ctx, 24, 20, 5.4, 5, v + 11, { bars: true, sill: false });
  for (let k = 0; k < 7; k++) {
    inkBlob(ctx, 6 + nz(v + k * 5) * (S - 12), ground + nz(v + k * 9) * 4, 1.8, 1.1, v + k * 17, {
      fill: shade(C.ruin, -12), ink: alpha(INK, 0.35), lw: 0.5, sides: 7, rough: 0.25,
    });
  }
  tufts(ctx, 11, ground + 2, 6, 6, 3.4, C.treeDark, v + 23, 0.7);
  tufts(ctx, 30, 17, 4, 3, 2.6, C.treeDark, v + 29, 0.6);
}

// ----------------------------------------------------------------- the cache

const cache = new Map<string, BuiltSprite | null>();

/**
 * The sprite for a building, built on first sight and kept. The key is kind
 * plus variant, so a city of forty buildings holds forty little canvases.
 */
export function buildingSprite(kind: BuildingKind, variant: number): BuiltSprite | null {
  const v = ((variant % 8) + 8) % 8;
  const key = `${kind}:${v}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const made = sprite(SPRITE_W, SPRITE_H, SCALE);
  if (!made) {
    cache.set(key, null);
    return null;
  }
  const { canvas, ctx } = made;
  ctx.translate(PAD_X, PAD_T);
  const lights: Light[] = [];
  let chim: BuiltSprite['chimney'] = null;
  const seed = v * 977 + 13;

  switch (kind) {
    case 'house': chim = drawHouse(ctx, seed, lights); break;
    case 'apartment': chim = drawApartment(ctx, seed, lights); break;
    case 'office': chim = drawOffice(ctx, seed, lights); break;
    case 'shop': chim = drawShop(ctx, seed, lights); break;
    case 'park': chim = drawPark(ctx, seed, lights); break;
    case 'bus': chim = drawBus(ctx, seed, lights); break;
    case 'metro': chim = drawMetro(ctx, seed, lights); break;
    case 'waterworks': chim = drawWaterworks(ctx, seed, lights); break;
    case 'road': break;
  }

  // Lights come on from the ground up, so order them low to high.
  lights.sort((a, b) => a.order - b.order);
  const out: BuiltSprite = {
    canvas,
    ox: PAD_X,
    oy: PAD_T,
    lights,
    chimney: chim,
    foot: kind === 'park' ? { x: 2, w: S - 4, h: 3 } : { x: 6, w: S - 12, h: 5 },
  };
  cache.set(key, out);
  return out;
}

const terrainCache = new Map<string, HTMLCanvasElement | null>();

/** Wild ground and ruins, baked the same way. */
export function terrainSprite(kind: 'tree' | 'ruin', variant: number): HTMLCanvasElement | null {
  const v = ((variant % 6) + 6) % 6;
  const key = `${kind}:${v}`;
  const hit = terrainCache.get(key);
  if (hit !== undefined) return hit;
  const made = sprite(SPRITE_W, SPRITE_H, SCALE);
  if (!made) {
    terrainCache.set(key, null);
    return null;
  }
  made.ctx.translate(PAD_X, PAD_T);
  if (kind === 'tree') drawWildTile(made.ctx, v * 311 + 7);
  else drawRuinTile(made.ctx, v * 457 + 3);
  terrainCache.set(key, made.canvas);
  return made.canvas;
}

export const SPRITE_OX = PAD_X;
export const SPRITE_OY = PAD_T;
/**
 * The size to blit a sprite at. The canvas behind it is three times this, so
 * every draw has to say how big it goes — left to itself the browser would use
 * the pixel size and every building would come out three tiles wide.
 */
export const SPRITE_W_OUT = SPRITE_W;
export const SPRITE_H_OUT = SPRITE_H;
