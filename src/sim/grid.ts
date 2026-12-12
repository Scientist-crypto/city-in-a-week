import { CONFIG } from '../config';
import { Rng } from './rng';
import type { Tile } from './types';

export const W = CONFIG.grid.w;
export const H = CONFIG.grid.h;
export const TILE_COUNT = W * H;

export const idx = (x: number, y: number): number => y * W + x;
export const tx = (i: number): number => i % W;
export const ty = (i: number): number => Math.floor(i / W);
export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H;

/** The four orthogonal neighbours of a tile, inside the grid. */
export function neighbors4(i: number): number[] {
  const x = tx(i);
  const y = ty(i);
  const out: number[] = [];
  if (y > 0) out.push(i - W);
  if (x > 0) out.push(i - 1);
  if (x < W - 1) out.push(i + 1);
  if (y < H - 1) out.push(i + W);
  return out;
}

/** Chebyshev distance, used for all the aura radii. */
export function tileDist(a: number, b: number): number {
  return Math.max(Math.abs(tx(a) - tx(b)), Math.abs(ty(a) - ty(b)));
}

export function makeTile(terrain: Tile['terrain'], variant: number, lowLying = false): Tile {
  return { terrain, building: null, occupancy: 0, builtOnDay: 0, lowLying, variant, flooded: false };
}

/**
 * Build a map from a seed: one lake with a soft shoreline, a scatter of woodland,
 * and a few ruins that cost real money to clear.
 */
export function generateMap(seed: number): Tile[] {
  const rng = new Rng(seed);
  const tiles: Tile[] = [];
  for (let i = 0; i < TILE_COUNT; i++) tiles.push(makeTile('grass', rng.int(0, 3)));

  // Lake: a blob of overlapping circles, kept away from the middle of the map
  // so the player always has a buildable core.
  const corner = rng.int(0, 3);
  const cx = corner % 2 === 0 ? rng.int(3, 7) : rng.int(W - 8, W - 4);
  const cy = corner < 2 ? rng.int(3, 7) : rng.int(H - 8, H - 4);
  const blobs = rng.int(3, 4);
  for (let b = 0; b < blobs; b++) {
    const bx = cx + rng.int(-3, 3);
    const by = cy + rng.int(-3, 3);
    const r = rng.int(2, 4);
    for (let y = by - r; y <= by + r; y++) {
      for (let x = bx - r; x <= bx + r; x++) {
        if (!inBounds(x, y)) continue;
        const d = Math.hypot(x - bx, y - by);
        if (d <= r - 0.2) tiles[idx(x, y)].terrain = 'water';
      }
    }
  }

  // Low ground: anything within two tiles of water floods first.
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain === 'water') continue;
    for (const n of neighborsWithin(i, 2)) {
      if (tiles[n].terrain === 'water') {
        tiles[i].lowLying = true;
        break;
      }
    }
  }

  // Woodland clusters.
  const clusters = rng.int(5, 8);
  for (let c = 0; c < clusters; c++) {
    const ox = rng.int(1, W - 2);
    const oy = rng.int(1, H - 2);
    const n = rng.int(3, 9);
    for (let k = 0; k < n; k++) {
      const x = ox + rng.int(-2, 2);
      const y = oy + rng.int(-2, 2);
      if (!inBounds(x, y)) continue;
      const t = tiles[idx(x, y)];
      if (t.terrain === 'grass') t.terrain = 'tree';
    }
  }

  // Ruins: the expensive kind of clearing.
  let ruins = rng.int(5, 9);
  let guard = 0;
  while (ruins > 0 && guard++ < 500) {
    const i = rng.int(0, TILE_COUNT - 1);
    if (tiles[i].terrain === 'grass') {
      tiles[i].terrain = 'ruin';
      ruins--;
    }
  }

  return tiles;
}

/** Every tile within Chebyshev distance r (excluding the centre). */
export function neighborsWithin(i: number, r: number): number[] {
  const x0 = tx(i);
  const y0 = ty(i);
  const out: number[] = [];
  for (let y = y0 - r; y <= y0 + r; y++) {
    for (let x = x0 - r; x <= x0 + r; x++) {
      if (!inBounds(x, y) || (x === x0 && y === y0)) continue;
      out.push(idx(x, y));
    }
  }
  return out;
}

/** A short, pronounceable city name from the seed. No real places. */
const NAME_A = [
  'North', 'Silver', 'Green', 'Clear', 'Old', 'New', 'Fair', 'Long', 'Bright', 'Stone',
  'Amber', 'Quiet', 'High', 'West', 'Grand',
];
const NAME_B = [
  'haven', 'reach', 'bay', 'bridge', 'field', 'gate', 'water', 'market', 'hollow', 'ridge',
  'harbour', 'mill', 'cross', 'vale', 'point',
];

export function cityName(seed: number): string {
  const rng = new Rng(seed ^ 0x9e3779b9);
  return `${rng.pick(NAME_A)}${rng.pick(NAME_B)}`;
}
