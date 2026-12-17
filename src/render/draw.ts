/**
 * Everything you see on the map.
 *
 * The style is a drawn one: warm ink outlines, colour laid down a hair off its
 * line, hatching instead of washes, and not a single truly straight edge. The
 * heavy work — buildings, trees, the ground, the roads — is baked once into
 * offscreen canvases (see `ink.ts` and `sprites.ts`) and blitted thereafter.
 * What stays live is only what has to move: the hour's light, lit windows,
 * shadows swinging with the sun, water, congestion, smoke.
 *
 * Order: board, ground (grass, water, roads baked in), wild tiles, people
 * (drawn by `citizens.ts`), buildings, birds, cursor, then the light.
 */

import { drawSmoke, sway } from './ambience';
import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { TILE_COUNT, idx, inBounds, neighbors4, tileDist, tx, ty } from '../sim/grid';
import {
  INK,
  alpha,
  blobPts,
  boxPts,
  grainTile,
  ink,
  inkBlob,
  inkBox,
  inkLine,
  jit,
  mix,
  nz,
  shade,
  speckle,
  tufts,
} from './ink';
import {
  SPRITE_H_OUT,
  SPRITE_OX,
  SPRITE_OY,
  SPRITE_W_OUT,
  buildingSprite,
  terrainSprite,
} from './sprites';
import type { Game } from '../sim/game';

const TS = CONFIG.tileSize;
const C = CONFIG.colors;
const MAP_W = CONFIG.grid.w * TS;
const MAP_H = CONFIG.grid.h * TS;

/**
 * Buildings are drawn a tenth over their tile, pivoting on the pavement in
 * front of them. Drawn exactly to the tile they read as stamps dropped on a
 * lawn; a little over, they crowd their neighbours the way real streets do.
 */
const GROW = 1.1;

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Deterministic noise from a tile index: the same map always looks the same. */
const rand = (i: number, salt: number): number => nz(i * 7919 + salt * 131 + 17);

export interface DrawState {
  timeMs: number;
  /** The in-game wall clock, in hours. */
  hour: number;
  /** 0 = daylight, 1 = deep night. */
  nightK: number;
  hover: number | null;
  /** Tile index to build time, for the pop-in animation. */
  built: Map<number, number>;
  selected: BuildingKind | null;
  showAura: boolean;
  erasing: boolean;
}

/** The board: a sheet of paper with a torn-looking edge, laid on the table. */
export function drawBoard(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 16;
  ink(ctx, blobPts(MAP_W / 2, MAP_H / 2, MAP_W / 2 + 8, MAP_H / 2 + 8, 991, 29, 0.006), 991, {
    fill: C.grassDeep,
    ink: alpha('#2a3d1f', 0.8),
    lw: 3,
    amp: 1.4,
  });
  ctx.restore();
}

// --------------------------------------------------------------------- ground

/**
 * The ground never animates, so grass, water, shoreline, roads and lamp posts
 * are all painted once into an offscreen canvas and blitted each frame. That is
 * most of the map's pixels — and nearly all of its detail — for almost none of
 * the per-frame cost.
 */
class Ground {
  private canvas: HTMLCanvasElement | null = null;
  private version = -1;

  get(game: Game): HTMLCanvasElement | null {
    if (this.canvas && this.version === game.version) return this.canvas;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = MAP_W;
      this.canvas.height = MAP_H;
    }
    const g = this.canvas.getContext('2d');
    if (!g) return null;
    this.version = game.version;
    g.clearRect(0, 0, MAP_W, MAP_H);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    paintGround(g, game);
    paintRoadBase(g, game);
    paintGrain(g);
    return this.canvas;
  }
}

const ground = new Ground();

/** How far this water tile is from the nearest land, in tiles (capped). */
function waterDepth(tiles: Game['tiles'], i: number): number {
  let depth = 3;
  for (let ring = 1; ring <= 3; ring++) {
    const x = tx(i);
    const y = ty(i);
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        if (!inBounds(x + dx, y + dy)) return Math.min(depth, ring);
        if (tiles[idx(x + dx, y + dy)].terrain !== 'water') return Math.min(depth, ring);
      }
    }
  }
  return depth;
}

function paintGround(ctx: CanvasRenderingContext2D, game: Game): void {
  const tiles = game.tiles;

  // A field of grass, then soft patches painted over it. The blobs cross tile
  // edges, which is what stops the ground looking like a quilt of squares.
  ctx.fillStyle = C.grass[0];
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  for (let k = 0; k < 300; k++) {
    const px = rand(k, 1) * MAP_W;
    const py = rand(k, 2) * MAP_H;
    const r = 18 + rand(k, 3) * 46;
    const pick = rand(k, 4);
    ctx.fillStyle =
      pick > 0.68 ? alpha(C.grassLight, 0.24)
      : pick > 0.42 ? alpha(C.grass[2], 0.3)
      : pick > 0.16 ? alpha(C.grassDeep, 0.2)
      : alpha(C.grassDry, 0.16);
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * (0.55 + rand(k, 5) * 0.55), rand(k, 6) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Desire lines: tracks worn across the open grass, going roughly nowhere.
  for (let k = 0; k < 7; k++) {
    const x0 = rand(k, 11) * MAP_W;
    const y0 = rand(k, 12) * MAP_H;
    const x1 = x0 + (rand(k, 13) - 0.5) * 420;
    const y1 = y0 + (rand(k, 14) - 0.5) * 420;
    ctx.strokeStyle = alpha(C.sand, 0.3);
    ctx.lineWidth = 4 + rand(k, 15) * 3;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2 + jit(k * 7, 60), (y0 + y1) / 2 + jit(k * 11, 60), x1, y1);
    ctx.stroke();
  }

  // Water: deep in the middle, shallower towards the shore, with a drawn edge.
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain !== 'water') continue;
    const d = waterDepth(tiles, i);
    ctx.fillStyle = d >= 3 ? C.waterDeep : d === 2 ? C.water[1] : C.water[0];
    ctx.fillRect(tx(i) * TS, ty(i) * TS, TS, TS);
  }
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain !== 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    // Hand-drawn ripple marks: short flat arcs, a few to a tile.
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const rx = x + 6 + rand(i, 20 + k) * (TS - 14);
      const ry = y + 6 + rand(i, 30 + k) * (TS - 12);
      const rw = 4 + rand(i, 40 + k) * 7;
      ctx.moveTo(rx, ry);
      ctx.quadraticCurveTo(rx + rw / 2, ry - 1.8, rx + rw, ry);
    }
    ctx.stroke();
  }

  // The shoreline: a wobbly band of wet sand with pebbles and reeds on it.
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain === 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    for (const n of neighbors4(i)) {
      if (tiles[n].terrain !== 'water') continue;
      const dx = tx(n) - tx(i);
      const dy = ty(n) - ty(i);
      const horiz = dy !== 0;
      const bx = dx === 1 ? x + TS - 7 : x;
      const by = dy === 1 ? y + TS - 7 : y;
      const bw = horiz ? TS : 7;
      const bh = horiz ? 7 : TS;
      ink(ctx, boxPts(bx, by, bw, bh), i * 13 + n, {
        fill: C.sand, ink: alpha('#9c8a5e', 0.4), lw: 0.9, amp: 1.5,
      });
      speckle(ctx, bx, by, bw, bh, 16, alpha('#8d7c52', 0.4), i + n, 1);
      tufts(
        ctx, bx + bw / 2, by + bh / 2, 4, Math.max(bw, bh) * 0.35, 4.5,
        alpha(C.treeDark, 0.5), i * 7 + n, 0.7,
      );
    }
  }

  // Tufts of grass, bare patches, stones and little clusters of flowers.
  for (let i = 0; i < TILE_COUNT; i++) {
    const t = tiles[i];
    if (t.terrain === 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const open = t.building === null && t.terrain === 'grass';
    // Two or three clumps of blades on every tile: without them the grass is a
    // flat field of colour, and a flat field is what makes a map look printed.
    const clumps = 2 + (rand(i, 50) > 0.45 ? 1 : 0);
    for (let k = 0; k < clumps; k++) {
      tufts(
        ctx, x + TS * (0.12 + rand(i, 51 + k * 3) * 0.76), y + TS * (0.12 + rand(i, 52 + k * 3) * 0.76),
        3 + Math.floor(rand(i, 53 + k) * 4), 6, 3.8,
        alpha(rand(i, 54 + k) > 0.5 ? C.grassDeep : C.treeDark, 0.42), i * 3 + k * 97 + 1, 0.75,
      );
    }
    if (!open) continue;
    if (rand(i, 60) > 0.9) {
      inkBlob(ctx, x + TS * 0.5, y + TS * 0.5, TS * 0.24, TS * 0.17, i * 11, {
        fill: alpha(C.sand, 0.4), ink: null, sides: 11, rough: 0.2,
      });
      speckle(ctx, x + 8, y + 10, TS - 16, TS - 20, 12, alpha('#9b8a5c', 0.4), i, 1);
    }
    if (rand(i, 70) > 0.84) {
      // A clutch of wildflowers.
      const fx = x + TS * (0.25 + rand(i, 71) * 0.5);
      const fy = y + TS * (0.25 + rand(i, 72) * 0.5);
      tufts(ctx, fx, fy + 2, 5, 5, 4, alpha(C.treeDark, 0.55), i * 17, 0.7);
      for (let k = 0; k < 6; k++) {
        ctx.fillStyle = ['#efe6d4', '#f0cf6a', '#e8859b', '#cf9ae0', '#f3f0e2'][k % 5];
        ctx.beginPath();
        ctx.arc(fx + jit(i * 19 + k, 5), fy + jit(i * 23 + k, 4) - 2, 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (rand(i, 80) > 0.88) {
      for (let k = 0; k < 3; k++) {
        inkBlob(
          ctx, x + TS * 0.3 + k * 5 + jit(i + k, 4), y + TS * 0.7 + jit(i * 3 + k, 5),
          1.9, 1.3, i * 29 + k,
          { fill: '#b6b2a4', ink: alpha(INK, 0.35), lw: 0.5, sides: 7, rough: 0.22 },
        );
      }
    }
  }

  // A soft vignette on the grass, so the board has a middle.
  const g = ctx.createRadialGradient(
    MAP_W / 2, MAP_H / 2, MAP_W * 0.22, MAP_W / 2, MAP_H / 2, MAP_W * 0.74,
  );
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(32,46,22,0.11)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
}

/** Paper grain over the whole board: the thing that stops it looking printed. */
function paintGrain(ctx: CanvasRenderingContext2D): void {
  const tile = grainTile();
  if (!tile) return;
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  ctx.restore();
}

/** Ground, water, wild tiles and ruins. */
export function drawTerrain(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const base = ground.get(game);
  if (base) ctx.drawImage(base, 0, 0);

  const tiles = game.tiles;
  for (let i = 0; i < TILE_COUNT; i++) {
    const t = tiles[i];
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    if (t.terrain === 'water') drawWaterLife(ctx, x, y, i, st.timeMs, tiles);
    else if (t.building === null && t.terrain === 'tree') {
      // The wood is baked; the breeze is a shear around the foot of the tile.
      const img = terrainSprite('tree', t.variant + i);
      if (img) {
        const lean = sway(st.timeMs, i * 0.21) * 0.012;
        ctx.save();
        ctx.translate(x + TS / 2, y + TS);
        ctx.transform(1, 0, lean, 1, 0, 0);
        ctx.drawImage(img, -TS / 2 - SPRITE_OX, -TS - SPRITE_OY, SPRITE_W_OUT, SPRITE_H_OUT);
        ctx.restore();
      }
    } else if (t.building === null && t.terrain === 'ruin') {
      const img = terrainSprite('ruin', t.variant + i);
      if (img) ctx.drawImage(img, x - SPRITE_OX, y - SPRITE_OY, SPRITE_W_OUT, SPRITE_H_OUT);
    }
    if (t.flooded) {
      ctx.fillStyle = `rgba(74,150,190,${0.32 + Math.sin(st.timeMs / 700 + i) * 0.06})`;
      ctx.fillRect(x, y, TS, TS);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + TS * 0.4 + Math.sin(st.timeMs / 600 + i) * 2);
      ctx.quadraticCurveTo(x + TS / 2, y + TS * 0.34, x + TS - 6, y + TS * 0.44);
      ctx.stroke();
    }
  }
}

/** The part of the water that moves: sliding light, winks, and foam. */
function drawWaterLife(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  i: number,
  time: number,
  tiles: Game['tiles'],
): void {
  const phase = (((time / 3400 + i * 0.37) % 1) + 1) % 1;
  const by = y + 3 + phase * (TS - 9);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x + 5, by);
  ctx.quadraticCurveTo(x + TS / 2, by - 2, x + TS - 5, by);
  ctx.stroke();

  for (let k = 0; k < 2; k++) {
    const a = 0.08 + Math.sin(time / 800 + i * 2.3 + k * 2) * 0.09;
    if (a <= 0.02) continue;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.fillRect(x + TS * (0.2 + 0.45 * rand(i, k)), y + TS * (0.25 + 0.5 * rand(i, k + 5)), 5, 1.5);
  }

  for (const n of neighbors4(i)) {
    if (tiles[n].terrain === 'water') continue;
    const dx = tx(n) - tx(i);
    const dy = ty(n) - ty(i);
    const wob = Math.sin(time / 900 + i) * 0.8;
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (dx === 1) {
      ctx.moveTo(x + TS - 2 + wob, y + 2);
      ctx.quadraticCurveTo(x + TS - 4 + wob, y + TS / 2, x + TS - 2 + wob, y + TS - 2);
    } else if (dx === -1) {
      ctx.moveTo(x + 2 - wob, y + 2);
      ctx.quadraticCurveTo(x + 4 - wob, y + TS / 2, x + 2 - wob, y + TS - 2);
    } else if (dy === 1) {
      ctx.moveTo(x + 2, y + TS - 2 + wob);
      ctx.quadraticCurveTo(x + TS / 2, y + TS - 4 + wob, x + TS - 2, y + TS - 2 + wob);
    } else {
      ctx.moveTo(x + 2, y + 2 - wob);
      ctx.quadraticCurveTo(x + TS / 2, y + 4 - wob, x + TS - 2, y + 2 - wob);
    }
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------- roads

/**
 * Congestion the player can watch arrive. The sim's numbers jump the moment a
 * road is laid; these chase them, so a jam spreads across the colour of the
 * street over a few seconds rather than appearing complete.
 */
class RoadFeel {
  private util = new Float64Array(TILE_COUNT);
  private last = 0;

  update(game: Game, timeMs: number): Float64Array {
    const dt = Math.min(0.1, (timeMs - this.last) / 1000);
    this.last = timeMs;
    const k = 1 - Math.exp(-dt * 0.8);
    const live = game.metrics.util;
    for (let i = 0; i < TILE_COUNT; i++) {
      this.util[i] += ((live[i] ?? 0) - this.util[i]) * k;
    }
    return this.util;
  }
}

const roadFeel = new RoadFeel();

const isRoadTile = (game: Game, i: number): boolean => game.tiles[i].building === 'road';

/** True for each of the four neighbours that is also road. */
function roadLinks(game: Game, i: number): [boolean, boolean, boolean, boolean] {
  const x = tx(i);
  const y = ty(i);
  return [
    inBounds(x, y - 1) && isRoadTile(game, idx(x, y - 1)),
    inBounds(x + 1, y) && isRoadTile(game, idx(x + 1, y)),
    inBounds(x, y + 1) && isRoadTile(game, idx(x, y + 1)),
    inBounds(x - 1, y) && isRoadTile(game, idx(x - 1, y)),
  ];
}

/**
 * A tile's worth of road surface: a rounded pad plus a bridge to each
 * neighbouring road. Overlapping pads merge into one network with rounded
 * outside corners and solid junctions.
 */
function paintRoadTile(
  ctx: CanvasRenderingContext2D,
  game: Game,
  i: number,
  inset: number,
  radius: number,
): void {
  const x = tx(i) * TS;
  const y = ty(i) * TS;
  const [up, right, down, left] = roadLinks(game, i);
  const w = TS - inset * 2;
  roundRect(ctx, x + inset, y + inset, w, w, radius);
  ctx.fill();
  if (up) ctx.fillRect(x + inset, y - 1, w, inset + 2);
  if (down) ctx.fillRect(x + inset, y + TS - inset - 1, w, inset + 2);
  if (left) ctx.fillRect(x - 1, y + inset, inset + 2, w);
  if (right) ctx.fillRect(x + TS - inset - 1, y + inset, inset + 2, w);
}

/**
 * The road itself, baked: kerbs, paving slabs, worn asphalt with patches and
 * cracks, hand-painted markings, crossings, drains, and the lamp posts. Only
 * the colour of congestion and the glow of the lamps are left for the frame.
 */
function paintRoadBase(ctx: CanvasRenderingContext2D, game: Game): void {
  const roads: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) if (isRoadTile(game, i)) roads.push(i);
  if (roads.length === 0) return;

  // Kerb casing, pavement, then the kerb line that separates them.
  ctx.fillStyle = C.roadEdge;
  for (const i of roads) paintRoadTile(ctx, game, i, 1.2, 9);
  ctx.fillStyle = C.sidewalk;
  for (const i of roads) paintRoadTile(ctx, game, i, 2.8, 8);
  for (const i of roads) {
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    speckle(ctx, x + 2, y + 2, TS - 4, TS - 4, 26, alpha(INK, 0.1), i * 3, 0.8);
    // Paving joints across the footway.
    for (let k = 0; k < 4; k++) {
      inkLine(
        ctx, x + 3 + k * 10, y + 3, x + 3 + k * 10, y + TS - 3,
        i * 7 + k, alpha(INK, 0.1), 0.6, 0.5,
      );
    }
  }
  ctx.fillStyle = alpha(INK, 0.5);
  for (const i of roads) paintRoadTile(ctx, game, i, 7.2, 6);

  // Asphalt, with patches of a slightly different mix and a crack or two.
  ctx.fillStyle = C.road;
  for (const i of roads) paintRoadTile(ctx, game, i, 8, 6);
  for (const i of roads) {
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    if (rand(i, 90) > 0.6) {
      inkBlob(
        ctx, x + TS * (0.3 + rand(i, 91) * 0.4), y + TS * (0.3 + rand(i, 92) * 0.4),
        TS * 0.2, TS * 0.14, i * 31,
        { fill: alpha(shade(C.road, rand(i, 93) > 0.5 ? 14 : -16), 0.7), ink: null, sides: 9, rough: 0.25 },
      );
    }
    speckle(ctx, x + 8, y + 8, TS - 16, TS - 16, 14, alpha('#ffffff', 0.05), i * 5, 0.9);
    if (rand(i, 95) > 0.82) {
      inkLine(
        ctx, x + 10 + rand(i, 96) * 10, y + 10, x + 14 + rand(i, 97) * 14, y + TS - 10,
        i * 41, alpha(INK, 0.2), 0.6, 1.8,
      );
    }
  }

  // Markings, painted by hand: the dashes wander and vary in length.
  for (const i of roads) {
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const [up, right, down, left] = roadLinks(game, i);
    const ends = Number(up) + Number(right) + Number(down) + Number(left);
    if (ends > 2) {
      // A junction gets a painted box and a drain in the corner.
      inkBlob(ctx, x + TS / 2, y + TS / 2, 3.6, 3.6, i * 13, {
        fill: alpha(C.roadLine, 0.2), ink: null, sides: 9, rough: 0.2,
      });
      inkBox(ctx, x + 10, y + TS - 15, 4.4, 3, i * 17, {
        fill: alpha('#2c2c30', 0.7), ink: alpha(INK, 0.4), lw: 0.6,
      });
      continue;
    }
    const vertical = up && down && !left && !right;
    const horizontal = left && right && !up && !down;
    if (vertical || horizontal) {
      ctx.strokeStyle = alpha(C.roadLine, 0.8);
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const t0 = 0.08 + k * 0.33;
        const len = 0.17 + rand(i, 100 + k) * 0.07;
        if (vertical) {
          inkLine(
            ctx, x + TS / 2 + jit(i + k, 0.8), y + t0 * TS,
            x + TS / 2 + jit(i + k + 1, 0.8), y + (t0 + len) * TS,
            i * 53 + k, alpha(C.roadLine, 0.78), 2.1, 0.5,
          );
        } else {
          inkLine(
            ctx, x + t0 * TS, y + TS / 2 + jit(i + k, 0.8),
            x + (t0 + len) * TS, y + TS / 2 + jit(i + k + 1, 0.8),
            i * 59 + k, alpha(C.roadLine, 0.78), 2.1, 0.5,
          );
        }
      }
    }
    // A zebra crossing where the street comes to an end.
    if (ends === 1) {
      const dir = up ? 2 : down ? 0 : left ? 1 : 3;
      const horiz = dir === 0 || dir === 2;
      for (let k = 0; k < 4; k++) {
        const bx = horiz ? x + 11 + k * 6 : x + 11;
        const by = horiz ? y + 11 : y + 11 + k * 6;
        inkBox(ctx, bx, by, horiz ? 4 : TS - 22, horiz ? TS - 22 : 4, i * 61 + k, {
          fill: alpha(C.roadLine, 0.72), ink: null, amp: 0.5,
        });
      }
    }
  }

  // Lamp posts: the post and bracket are baked, the glow is drawn live.
  for (const i of roads) {
    if ((tx(i) + ty(i) * 2) % 3 !== 0) continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const [, , , left] = roadLinks(game, i);
    const lx = left ? x + 5.5 : x + TS - 5.5;
    const ly = y + 7;
    inkLine(ctx, lx, ly + 7, lx + jit(i, 0.4), ly - 5, i * 67, '#43434a', 1.8, 0.3);
    inkLine(ctx, lx, ly - 5, lx + (left ? 3 : -3), ly - 6.4, i * 71, '#43434a', 1.5, 0.3);
    inkBlob(ctx, lx + (left ? 3.4 : -3.4), ly - 6, 2.4, 1.6, i * 73, {
      fill: '#d8d2c0', ink: alpha(INK, 0.55), lw: 0.7, sides: 7,
    });
    inkBlob(ctx, lx, ly + 7.4, 2.6, 1.2, i * 79, { fill: '#4e4e55', ink: alpha(INK, 0.4), lw: 0.5, sides: 7 });
  }
}

/** What is left live on the roads: congestion, jams and lamplight. */
export function drawRoads(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const util = roadFeel.update(game, st.timeMs);
  const roads: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) if (isRoadTile(game, i)) roads.push(i);
  if (roads.length === 0) return;

  // The asphalt takes on the colour of how full it is.
  for (const i of roads) {
    const u = util[i];
    const closed = game.blocked.has(i);
    let colour: string | null = null;
    if (closed) colour = alpha('#6b5a3a', 0.85);
    else if (u >= CONFIG.traffic.jamAt) colour = alpha(C.roadJam, 0.78);
    else if (u > CONFIG.traffic.warnAt) {
      const k = (u - CONFIG.traffic.warnAt) / (CONFIG.traffic.jamAt - CONFIG.traffic.warnAt);
      colour = alpha(mix(C.roadWarn, C.roadJam, Math.min(1, k)), 0.42 + k * 0.3);
    } else if (u > 0.3) {
      colour = alpha(C.roadWarn, (u - 0.3) * 0.5);
    }
    if (!colour) continue;
    ctx.fillStyle = colour;
    paintRoadTile(ctx, game, i, 8, 6);
  }

  // Jams breathe, so a bad corner catches the eye from across the map.
  for (const i of roads) {
    if (util[i] < CONFIG.traffic.jamAt) continue;
    const pulse = 0.16 + Math.sin(st.timeMs / 420 + i) * 0.1;
    ctx.fillStyle = `rgba(255,96,74,${pulse})`;
    paintRoadTile(ctx, game, i, 4, 8);
  }

}

/** The pool of light under a lamp, painted once and reused. */
let lampSprite: HTMLCanvasElement | null = null;
function lampGlow(): HTMLCanvasElement | null {
  if (lampSprite) return lampSprite;
  const c = document.createElement('canvas');
  c.width = 76;
  c.height = 76;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(38, 38, 1, 38, 38, 38);
  grad.addColorStop(0, 'rgba(255,226,154,0.34)');
  grad.addColorStop(0.45, 'rgba(255,214,132,0.13)');
  grad.addColorStop(1, 'rgba(255,214,132,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 76, 76);
  lampSprite = c;
  return lampSprite;
}

// ------------------------------------------------------------------ buildings

/**
 * Where the sun is, as a shadow offset. Long and to the west first thing, short
 * at noon, long and to the east by evening — the clearest sign on the board
 * that time is passing.
 */
function sunShadow(hour: number): { dx: number; dy: number; len: number; a: number } {
  const k = Math.max(-1, Math.min(1, (hour - 12.5) / 6.5));
  const up = Math.max(0, 1 - Math.abs(k) * 0.9);
  return { dx: k * 15, dy: 2 + (1 - Math.abs(k)) * 2.5, len: 1 + Math.abs(k) * 1.5, a: 0.16 + up * 0.14 };
}

/** All non-road buildings: shadow, sprite, lit windows and signs of life. */
export function drawBuildings(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const sun = sunShadow(st.hour);
  const daylight = 1 - st.nightK;

  for (let i = 0; i < TILE_COUNT; i++) {
    const tile = game.tiles[i];
    const kind = tile.building;
    if (!kind || kind === 'road') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;

    const bornAt = st.built.get(i);
    let scale = 1;
    if (bornAt !== undefined) {
      const k = Math.min(1, (st.timeMs - bornAt) / 380);
      // Overshoot then settle: the small bounce that makes placing feel solid.
      scale = k >= 1 ? 1 : 0.4 + 0.74 * k + Math.sin(k * Math.PI) * 0.18;
    }

    const art = buildingSprite(kind, tile.variant + i);
    if (!art) continue;

    ctx.save();
    ctx.translate(x + TS / 2, y + TS * 0.66);
    ctx.scale(scale * GROW, scale * GROW);
    ctx.translate(-TS / 2, -TS * 0.66);

    // The shadow the building throws, swinging with the hour.
    if (kind !== 'park' && daylight > 0.08) {
      const f = art.foot;
      ctx.fillStyle = alpha('#24331c', sun.a * daylight);
      ctx.beginPath();
      ctx.ellipse(
        f.x + f.w / 2 + sun.dx * 0.5, TS - 4 + sun.dy,
        (f.w / 2) * (1 + (sun.len - 1) * 0.5), f.h * sun.len * 0.6,
        0, 0, Math.PI * 2,
      );
      ctx.fill();
    }

    ctx.drawImage(art.canvas, -SPRITE_OX, -SPRITE_OY, SPRITE_W_OUT, SPRITE_H_OUT);

    ctx.restore();

    const residents = BUILDINGS[kind].residents ?? 0;
    const occ = tile.occupancy;

    // Smoke from the chimney, strongest in the cold hours.
    if (art.chimney && residents > 0 && occ > 0) {
      const heat = st.hour > 17 ? Math.min(1, (st.hour - 17) / 2) : st.hour < 9 ? 0.7 : 0.1;
      drawSmoke(ctx, x + art.chimney[0], y + art.chimney[1], st.timeMs, (i % 11) / 11, heat * scale);
    }
    if (residents > 0 && occ > 0) {
      const jobless = game.joblessAt(i);
      if (jobless > 0) drawUnsettled(ctx, x, y, st.timeMs, jobless);
    }
    if (!game.hasRoadAccess(i)) drawWarning(ctx, x, y, st.timeMs);
  }
}

/**
 * The light pass: everything that glows, drawn over the night wash rather than
 * under it. Painted under the wash, a lit window just comes out muddy — a lamp
 * has to be brighter than the dark laid on top of it, which means it has to be
 * painted after. This runs in world space, with the camera still applied.
 */
export function drawLights(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const dusk = Math.max(0, Math.min(1, (st.nightK - 0.1) / 0.45));
  if (dusk <= 0.02) return;
  const evening = st.hour > 16 || st.hour < 8;

  // Street lamps first: the pool of light, then the bulb.
  const glow = lampGlow();
  if (glow) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = dusk;
    for (let i = 0; i < TILE_COUNT; i++) {
      if (!isRoadTile(game, i)) continue;
      if ((tx(i) + ty(i) * 2) % 3 !== 0) continue;
      const [, , , left] = roadLinks(game, i);
      const lx = tx(i) * TS + (left ? 5.5 : TS - 5.5) + (left ? 3.4 : -3.4);
      ctx.drawImage(glow, lx - 38, ty(i) * TS + 1 - 32);
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = dusk;
    ctx.fillStyle = '#fff0bc';
    for (let i = 0; i < TILE_COUNT; i++) {
      if (!isRoadTile(game, i)) continue;
      if ((tx(i) + ty(i) * 2) % 3 !== 0) continue;
      const [, , , left] = roadLinks(game, i);
      const lx = tx(i) * TS + (left ? 5.5 : TS - 5.5) + (left ? 3.4 : -3.4);
      ctx.beginPath();
      ctx.ellipse(lx, ty(i) * TS + 1, 2.6, 1.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Then the windows, building by building.
  const bloom = windowBloom();
  for (let i = 0; i < TILE_COUNT; i++) {
    const tile = game.tiles[i];
    const kind = tile.building;
    if (!kind || kind === 'road') continue;
    const art = buildingSprite(kind, tile.variant + i);
    if (!art || art.lights.length === 0) continue;

    const residents = BUILDINGS[kind].residents ?? 0;
    const filled = residents > 0 ? tile.occupancy / residents : kind === 'park' ? 0.6 : 1;
    const onCount = Math.round(
      art.lights.length * Math.min(1, filled * 1.2) * (evening ? 1 : 0.5),
    );
    if (onCount <= 0) continue;

    const bornAt = st.built.get(i);
    let scale = 1;
    if (bornAt !== undefined) {
      const k = Math.min(1, (st.timeMs - bornAt) / 380);
      scale = k >= 1 ? 1 : 0.4 + 0.74 * k + Math.sin(k * Math.PI) * 0.18;
    }

    ctx.save();
    ctx.translate(tx(i) * TS + TS / 2, ty(i) * TS + TS * 0.66);
    ctx.scale(scale * GROW, scale * GROW);
    ctx.translate(-TS / 2, -TS * 0.66);

    for (let k = 0; k < onCount; k++) {
      const L = art.lights[k];
      // Each window comes on at its own moment in the dusk, at its own warmth.
      const own = nz(i * 31 + k * 7);
      const lit = Math.min(1, Math.max(0, (dusk - own * 0.3) * 2.4)) * L.warm;
      if (lit <= 0.04) continue;
      if (bloom) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = Math.min(0.75, lit * 0.6);
        const bw = L.w + 11;
        const bh = L.h + 11;
        ctx.drawImage(bloom, L.x + L.w / 2 - bw / 2, L.y + L.h / 2 - bh / 2, bw, bh);
        ctx.restore();
      }
      ctx.fillStyle = `rgba(255,226,158,${Math.min(0.96, lit)})`;
      ctx.fillRect(L.x, L.y, L.w, L.h);
    }
    ctx.restore();
  }
}

/** A soft warm halo, painted once: the spill a lit window throws on its wall. */
let bloomSprite: HTMLCanvasElement | null = null;
function windowBloom(): HTMLCanvasElement | null {
  if (bloomSprite) return bloomSprite;
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(24, 24, 1, 24, 24, 24);
  grad.addColorStop(0, 'rgba(255,214,132,0.75)');
  grad.addColorStop(0.5, 'rgba(255,198,112,0.22)');
  grad.addColorStop(1, 'rgba(255,198,112,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 48, 48);
  bloomSprite = c;
  return bloomSprite;
}

/** A small, quiet sign that a household is thinking about leaving. */
function drawUnsettled(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  n: number,
): void {
  const k = 0.45 + Math.sin(time / 900) * 0.12;
  ctx.save();
  ctx.globalAlpha = Math.min(0.9, k + n * 0.08);
  // A packing crate by the door, and a card in the window.
  inkBox(ctx, x + 5, y + TS - 13, 8.4, 7, 701, { fill: '#b9884f', lw: 0.8 });
  inkLine(ctx, x + 5, y + TS - 9.4, x + 13.4, y + TS - 9.4, 703, alpha(INK, 0.55), 0.8, 0.3);
  inkBox(ctx, x + TS - 14, y + 9, 7, 5, 707, { fill: '#f1e7d0', lw: 0.7 });
  inkLine(ctx, x + TS - 12.6, y + 11.4, x + TS - 8.4, y + 11.4, 709, alpha(INK, 0.5), 0.6, 0.2);
  ctx.restore();
}

function drawWarning(ctx: CanvasRenderingContext2D, x: number, y: number, time: number): void {
  const bob = Math.sin(time / 420) * 1.5;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 6;
  // A hand-lettered sign on a stake: no road here yet.
  inkBlob(ctx, x + TS - 9, y + 8 + bob, 7, 6, 911, {
    fill: '#e0564a', ink: alpha('#5a1f18', 0.9), lw: 1.2, sides: 9, rough: 0.1,
  });
  ctx.restore();
  ctx.fillStyle = '#fff6e4';
  ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', x + TS - 9, y + 8.6 + bob);
}

interface BuildingArt {
  occupancy?: number;
  capacity?: number;
  night?: number;
  time?: number;
  /** The tile's own variant, so a row of houses is not a row of clones. */
  variant?: number;
  /** Skip the ground shadow, for menu icons. */
  flat?: boolean;
  /** Draw it over its tile, as the map does; the menu icons do not. */
  grow?: boolean;
}

/**
 * One building, drawn into a size × size box at the origin. The map and the
 * build menu both come through here, so the icons are always the real thing at
 * a smaller size rather than a second drawing that can drift out of step.
 */
export function drawBuilding(
  ctx: CanvasRenderingContext2D,
  kind: BuildingKind,
  size: number,
  art: BuildingArt = {},
): void {
  if (kind === 'road') {
    drawRoadIcon(ctx, size);
    return;
  }
  const s = buildingSprite(kind, art.variant ?? 1);
  if (!s) return;
  const k = size / TS;
  ctx.save();
  ctx.scale(k, k);
  if (art.grow) {
    ctx.translate(TS / 2, TS * 0.66);
    ctx.scale(GROW, GROW);
    ctx.translate(-TS / 2, -TS * 0.66);
  }
  if (!art.flat) {
    ctx.fillStyle = 'rgba(36,51,28,0.2)';
    ctx.beginPath();
    ctx.ellipse(TS / 2, TS - 4, TS * 0.36, TS * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.drawImage(s.canvas, -SPRITE_OX, -SPRITE_OY, SPRITE_W_OUT, SPRITE_H_OUT);
  // Icons show a lived-in building: a couple of windows lit.
  const night = art.night ?? 0;
  if (night > 0.3 && s.lights.length) {
    for (let n = 0; n < Math.ceil(s.lights.length * 0.6); n++) {
      const L = s.lights[n];
      ctx.fillStyle = `rgba(255,222,150,${0.8 * L.warm})`;
      ctx.fillRect(L.x, L.y, L.w, L.h);
    }
  }
  ctx.restore();
}

/** The road's menu icon: a scrap of street, drawn the same way as the real one. */
function drawRoadIcon(ctx: CanvasRenderingContext2D, size: number): void {
  const u = size / 44;
  ctx.save();
  ctx.scale(u, u);
  inkBox(ctx, 3, 2, 38, 40, 331, { fill: C.sidewalk, ink: alpha(INK, 0.5), lw: 1.2 });
  speckle(ctx, 4, 3, 36, 38, 40, alpha(INK, 0.12), 333, 0.8);
  inkBox(ctx, 9, 1, 26, 42, 337, { fill: C.road, ink: alpha(INK, 0.4), lw: 1 });
  for (let k = 0; k < 3; k++) {
    inkLine(ctx, 22 + jit(k, 0.8), 5 + k * 13, 22 + jit(k + 1, 0.8), 13 + k * 13, 341 + k,
      alpha(C.roadLine, 0.6), 2, 0.5);
  }
  inkBox(ctx, 12, 32, 4, 3, 347, { fill: alpha('#2c2c30', 0.7), ink: alpha(INK, 0.4), lw: 0.6 });
  ctx.restore();
}

// ----------------------------------------------------------------------- cursor

/** Hover ghost, validity tint, aura ring, and which homes an aura would reach. */
export function drawCursor(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  if (st.hover === null) return;
  const i = st.hover;
  const x = tx(i) * TS;
  const y = ty(i) * TS;
  const breathe = 0.75 + Math.sin(st.timeMs / 340) * 0.25;

  if (st.erasing) {
    const ok = game.canRemove(i);
    ctx.save();
    ctx.globalAlpha = ok ? breathe : 0.4;
    if (ok) {
      ink(ctx, boxPts(x + 2.5, y + 2.5, TS - 5, TS - 5), 503, {
        fill: 'rgba(226,96,80,0.2)', ink: '#e0564a', lw: 2.6, amp: 1.2,
      });
    } else {
      ink(ctx, boxPts(x + 2.5, y + 2.5, TS - 5, TS - 5), 503, {
        ink: 'rgba(255,255,255,0.45)', lw: 2, amp: 1.2,
      });
    }
    ctx.restore();
    return;
  }

  const kind = st.selected;
  if (!kind) {
    ink(ctx, boxPts(x + 2.5, y + 2.5, TS - 5, TS - 5), 509, {
      ink: 'rgba(255,252,240,0.5)', lw: 2, amp: 1.2,
    });
    return;
  }

  const check = game.canPlace(i, kind);
  const def = BUILDINGS[kind];
  const radius = def.auraRadius ?? def.reliefRadius;

  // Everything the new building would reach, so the choice is visible before
  // it is paid for.
  if (radius && st.showAura && check.ok) {
    ctx.save();
    const x0 = (tx(i) - radius) * TS;
    const y0 = (ty(i) - radius) * TS;
    const side = (radius * 2 + 1) * TS;
    ink(ctx, boxPts(x0, y0, side, side), 521, {
      fill: 'rgba(255,252,240,0.09)', ink: 'rgba(255,252,240,0.45)', lw: 2, amp: 2.4,
    });
    ctx.restore();

    for (let j = 0; j < TILE_COUNT; j++) {
      const other = game.tiles[j].building;
      if (!other || !BUILDINGS[other].residents) continue;
      if (tileDist(i, j) > radius) continue;
      ink(ctx, blobPts(tx(j) * TS + TS / 2, ty(j) * TS + TS / 2, TS * 0.34, TS * 0.34, j, 11, 0.06), j, {
        ink: 'rgba(255,252,240,0.7)', lw: 1.8, amp: 0.9,
      });
    }
  }

  if (check.ok) {
    ctx.save();
    ctx.globalAlpha = 0.74;
    ctx.translate(x, y);
    drawBuilding(ctx, kind, TS, {
      occupancy: 1, capacity: 5, night: st.nightK, time: st.timeMs, variant: i, grow: true,
    });
    ctx.restore();
  } else {
    ink(ctx, boxPts(x + 2.5, y + 2.5, TS - 5, TS - 5), 541, {
      fill: 'rgba(224,86,74,0.26)', ink: null, amp: 1.2,
    });
  }

  ctx.save();
  ctx.globalAlpha = check.ok ? breathe : 1;
  ink(ctx, boxPts(x + 2.5, y + 2.5, TS - 5, TS - 5), 547, {
    ink: check.ok ? '#fffaef' : '#ff6a5e', lw: 2.6, amp: 1.2,
  });
  ctx.restore();
}

/** Warm evening into cool night, washed over the whole view. */
export function drawDayNight(
  ctx: CanvasRenderingContext2D,
  nightK: number,
  w: number,
  h: number,
): void {
  if (nightK <= 0.01) return;
  // A touch of gold as the light goes, then blue once it has gone.
  const dusk = Math.max(0, 1 - Math.abs(nightK - 0.45) / 0.45);
  if (dusk > 0) {
    ctx.fillStyle = `rgba(255,164,86,${0.15 * dusk})`;
    ctx.fillRect(0, 0, w, h);
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, `rgba(14,26,60,${0.5 * nightK})`);
  g.addColorStop(1, `rgba(34,20,58,${0.38 * nightK})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const v = ctx.createRadialGradient(
    w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75,
  );
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(6,10,20,${0.32 + 0.26 * nightK})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

export { idx };
