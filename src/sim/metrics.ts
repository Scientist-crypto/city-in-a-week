import { BUILDINGS } from '../config';
import { TILE_COUNT, neighborsWithin, tileDist } from './grid';
import { assignJobs } from './pathfinding';
import { computeTraffic } from './traffic';
import type { CityMetrics, Tile } from './types';

/** Does any building of this kind cover tile i with its happiness aura? */
export function coveredBy(tiles: Tile[], i: number, kinds: readonly string[]): boolean {
  const widest = Math.max(...Object.values(BUILDINGS).map((d) => d.auraRadius ?? 0));
  for (const n of neighborsWithin(i, widest)) {
    const kind = tiles[n].building;
    if (!kind || !kinds.includes(kind)) continue;
    const def = BUILDINGS[kind];
    if (def.auraRadius && tileDist(i, n) <= def.auraRadius) return true;
  }
  return false;
}

/** Everything the UI, the economy and the happiness model need, in one pass. */
export function computeMetrics(tiles: Tile[], blocked?: Set<number>, tripsMult = 1): CityMetrics {
  const assign = assignJobs(tiles, blocked);
  const traffic = computeTraffic(tiles, assign.commutes, tripsMult);

  let population = 0;
  let capacity = 0;
  let jobs = 0;
  let homeCount = 0;
  let shopCovered = 0;
  let parkCovered = 0;
  let floodedInUse = 0;

  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = tiles[i].building;
    if (!kind) continue;
    const def = BUILDINGS[kind];
    if (def.residents) {
      homeCount++;
      capacity += def.residents;
      population += tiles[i].occupancy;
      if (coveredBy(tiles, i, ['shop'])) shopCovered++;
      if (coveredBy(tiles, i, ['park', 'waterworks'])) parkCovered++;
    }
    if (def.jobs) jobs += def.jobs;
    if (tiles[i].flooded) floodedInUse++;
  }

  return {
    population,
    capacity,
    jobs,
    employed: assign.employed,
    jobless: assign.jobless,
    stranded: assign.stranded,
    commutes: assign.commutes,
    avgCommute: assign.avgCommute,
    load: traffic.load,
    util: traffic.util,
    traffic: traffic.traffic,
    jammedTiles: traffic.jammedTiles,
    shopCovered,
    parkCovered,
    homeCount,
    floodedInUse,
  };
}
