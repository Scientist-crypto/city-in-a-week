import { BUILDINGS } from '../config';
import type { Tile, Commute } from './types';
import { TILE_COUNT, neighbors4 } from './grid';

export const isRoad = (tiles: Tile[], i: number): boolean => tiles[i].building === 'road';

/** Road tiles touching a building tile: how it joins the network. */
export function accessRoads(tiles: Tile[], i: number, blocked?: Set<number>): number[] {
  return neighbors4(i).filter((n) => isRoad(tiles, n) && !blocked?.has(n));
}

export interface JobSite {
  tile: number;
  slots: number;
}

/** Every workplace with its remaining job slots, in a fixed order. */
export function jobSites(tiles: Tile[]): JobSite[] {
  const out: JobSite[] = [];
  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = tiles[i].building;
    if (!kind) continue;
    const jobs = BUILDINGS[kind].jobs;
    if (jobs) out.push({ tile: i, slots: jobs });
  }
  return out;
}

/** Homes that actually hold people, lowest tile index first (keeps runs deterministic). */
export function homeTiles(tiles: Tile[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = tiles[i].building;
    if (kind && BUILDINGS[kind].residents && tiles[i].occupancy > 0) out.push(i);
  }
  return out;
}

export interface AssignResult {
  commutes: Commute[];
  employed: number;
  jobless: number;
  stranded: number[];
  avgCommute: number;
}

/**
 * Send every resident to the nearest workplace that still has a slot, by road.
 *
 * One breadth-first sweep per home over road tiles only. Buildings are reached
 * through a road tile next to them, so a workplace with no road is unreachable.
 * Ties go to the lowest tile index so the same seed and the same actions always
 * produce the same city.
 */
export function assignJobs(tiles: Tile[], blocked?: Set<number>): AssignResult {
  const sites = jobSites(tiles);
  const slots = new Map<number, number>();
  for (const s of sites) slots.set(s.tile, s.slots);

  const commutes: Commute[] = [];
  const stranded: number[] = [];
  let employed = 0;
  let jobless = 0;
  let commuteTotal = 0;

  for (const home of homeTiles(tiles)) {
    let unplaced = tiles[home].occupancy;
    const starts = accessRoads(tiles, home, blocked);
    if (starts.length === 0) {
      stranded.push(home);
      jobless += unplaced;
      continue;
    }

    // A home's workers may need two or three nearby workplaces to all find a desk.
    for (let attempt = 0; attempt < 3 && unplaced > 0; attempt++) {
      const found = nearestJob(tiles, starts, slots, blocked);
      if (!found) break;
      const take = Math.min(unplaced, slots.get(found.job) ?? 0);
      if (take <= 0) break;
      slots.set(found.job, (slots.get(found.job) ?? 0) - take);
      unplaced -= take;
      employed += take;
      commuteTotal += found.path.length * take;
      commutes.push({
        home,
        job: found.job,
        workers: take,
        path: found.path,
        dist: found.path.length,
        trips: 0, // filled in by the traffic pass
      });
    }
    jobless += unplaced;
  }

  return {
    commutes,
    employed,
    jobless,
    stranded,
    avgCommute: employed > 0 ? commuteTotal / employed : 0,
  };
}

/** BFS over roads from a home's access tiles to the closest workplace with a free slot. */
function nearestJob(
  tiles: Tile[],
  starts: number[],
  slots: Map<number, number>,
  blocked?: Set<number>,
): { job: number; path: number[] } | null {
  const prev = new Int32Array(TILE_COUNT).fill(-1);
  const seen = new Uint8Array(TILE_COUNT);
  let frontier: number[] = [];

  for (const s of [...starts].sort((a, b) => a - b)) {
    if (seen[s]) continue;
    seen[s] = 1;
    frontier.push(s);
  }

  while (frontier.length > 0) {
    // Check the whole layer before stepping out, so the nearest job wins.
    let bestJob = -1;
    let bestVia = -1;
    for (const r of frontier) {
      for (const n of neighbors4(r)) {
        const slot = slots.get(n);
        if (slot !== undefined && slot > 0) {
          if (bestJob === -1 || n < bestJob) {
            bestJob = n;
            bestVia = r;
          }
        }
      }
    }
    if (bestJob !== -1) {
      const path: number[] = [];
      for (let p = bestVia; p !== -1; p = prev[p]) path.push(p);
      path.reverse();
      return { job: bestJob, path };
    }

    const next: number[] = [];
    for (const r of frontier) {
      for (const n of neighbors4(r)) {
        if (seen[n] || !isRoad(tiles, n) || blocked?.has(n)) continue;
        seen[n] = 1;
        prev[n] = r;
        next.push(n);
      }
    }
    next.sort((a, b) => a - b);
    frontier = next;
  }

  return null;
}
