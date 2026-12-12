import { BUILDINGS, CONFIG } from '../config';
import type { Tile, Commute } from './types';
import { TILE_COUNT, neighborsWithin, tileDist } from './grid';

/**
 * How much of a building's travel is lifted off the roads by nearby transit.
 * 1 means no relief at all; the best stop in range wins, and they do not stack
 * beyond the configured floor.
 */
export function reliefFactor(tiles: Tile[], i: number): number {
  let best = 1;
  const widest = Math.max(...Object.values(BUILDINGS).map((d) => d.reliefRadius ?? 0));
  for (const n of neighborsWithin(i, widest)) {
    const kind = tiles[n].building;
    if (!kind) continue;
    const def = BUILDINGS[kind];
    if (!def.reliefRadius || !def.reliefShare) continue;
    if (tileDist(i, n) <= def.reliefRadius) best = Math.min(best, 1 - def.reliefShare);
  }
  return Math.max(CONFIG.traffic.minReliefFactor, best);
}

export interface TrafficResult {
  load: Float64Array;
  util: Float64Array;
  traffic: number;
  jammedTiles: number[];
}

/**
 * Put every commute's trips on the road tiles it uses, then score congestion as
 * the trip-weighted average utilisation: it measures the jam people actually sit in,
 * not the jam on empty back lanes.
 */
export function computeTraffic(tiles: Tile[], commutes: Commute[], tripsMult = 1): TrafficResult {
  const load = new Float64Array(TILE_COUNT);
  const util = new Float64Array(TILE_COUNT);

  for (const c of commutes) {
    const relief = reliefFactor(tiles, c.home) * reliefFactor(tiles, c.job);
    c.trips =
      c.workers *
      CONFIG.traffic.tripsPerWorker *
      Math.max(CONFIG.traffic.minReliefFactor, relief) *
      tripsMult;
    for (const t of c.path) load[t] += c.trips;
  }

  const capacity = BUILDINGS.road.capacity ?? 55;
  let weighted = 0;
  let totalLoad = 0;
  const jammedTiles: number[] = [];

  for (let i = 0; i < TILE_COUNT; i++) {
    if (load[i] <= 0) continue;
    util[i] = load[i] / capacity;
    weighted += util[i] * load[i];
    totalLoad += load[i];
    if (util[i] >= CONFIG.traffic.jamAt) jammedTiles.push(i);
  }

  const traffic = totalLoad > 0 ? Math.min(100, (weighted / totalLoad) * 100) : 0;
  return { load, util, traffic, jammedTiles };
}

/** Colour band for a road tile. */
export function roadBand(util: number): 'clear' | 'busy' | 'jam' {
  if (util >= CONFIG.traffic.jamAt) return 'jam';
  if (util >= CONFIG.traffic.warnAt) return 'busy';
  return 'clear';
}
