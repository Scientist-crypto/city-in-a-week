/**
 * Routes between any two buildings, over roads. The job assignment in
 * `pathfinding.ts` answers "where do these people work?"; this answers "how do
 * they get from here to there?", which is what the people on screen need when
 * they go to a shop or a park after work.
 */

import { TILE_COUNT, neighbors4, tileDist } from './grid';
import { accessRoads, isRoad } from './pathfinding';
import type { Tile } from './types';

/**
 * The road tiles from one building to another, nearest route first.
 * Returns null when there is no way through. Both ends are buildings, not roads.
 */
export function roadRouteBetween(
  tiles: Tile[],
  from: number,
  to: number,
  blocked?: Set<number>,
): number[] | null {
  if (from === to) return [];
  const starts = accessRoads(tiles, from, blocked);
  const ends = new Set(accessRoads(tiles, to, blocked));
  if (starts.length === 0 || ends.size === 0) return null;

  const prev = new Int32Array(TILE_COUNT).fill(-1);
  const seen = new Uint8Array(TILE_COUNT);
  let frontier: number[] = [];
  for (const s of [...starts].sort((a, b) => a - b)) {
    if (seen[s]) continue;
    seen[s] = 1;
    frontier.push(s);
    if (ends.has(s)) return [s];
  }

  while (frontier.length > 0) {
    const next: number[] = [];
    for (const r of frontier) {
      for (const n of neighbors4(r)) {
        if (seen[n] || !isRoad(tiles, n) || blocked?.has(n)) continue;
        seen[n] = 1;
        prev[n] = r;
        if (ends.has(n)) {
          const path: number[] = [];
          for (let p = n; p !== -1; p = prev[p]) path.push(p);
          return path.reverse();
        }
        next.push(n);
      }
    }
    next.sort((a, b) => a - b);
    frontier = next;
  }
  return null;
}

/**
 * The closest building of one of these kinds that can actually be walked or
 * driven to. Candidates are tried nearest-first so the answer feels local.
 */
export function nearestReachable(
  tiles: Tile[],
  from: number,
  wanted: Set<string>,
  limit = 6,
): { tile: number; route: number[] } | null {
  const candidates: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) {
    const k = tiles[i].building;
    if (k && wanted.has(k) && i !== from) candidates.push(i);
  }
  candidates.sort((a, b) => tileDist(from, a) - tileDist(from, b) || a - b);
  for (const c of candidates.slice(0, limit)) {
    const route = roadRouteBetween(tiles, from, c);
    if (route) return { tile: c, route };
  }
  return null;
}
