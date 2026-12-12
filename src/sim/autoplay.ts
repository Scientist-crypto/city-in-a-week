import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { Game } from './game';
import { TILE_COUNT, idx, neighbors4, tileDist, tx, ty } from './grid';
import { Rng } from './rng';

/**
 * A simple planner that plays the game on its own. It exists for balancing:
 * running several strategies over several seeds says far more about the numbers
 * in config.ts than guessing does.
 */
export interface Policy {
  name: string;
  /** Share of homes that should sit near a park before it stops building them. */
  parkTarget: number;
  /** Build transit once traffic passes this. */
  transitAt: number;
  /** Keep this much money back each day. */
  reserve: number;
  /** Use apartments once they unlock. */
  dense: boolean;
  /** Ignore roads and sanity: the careless player. */
  reckless?: boolean;
}

export const POLICIES: Policy[] = [
  { name: 'careful', parkTarget: 0.7, transitAt: 45, reserve: 1200, dense: true },
  { name: 'office-rush', parkTarget: 0.2, transitAt: 70, reserve: 300, dense: true },
  { name: 'garden', parkTarget: 1, transitAt: 40, reserve: 1500, dense: false },
  { name: 'sprawl', parkTarget: 0.4, transitAt: 95, reserve: 400, dense: false },
  { name: 'careless', parkTarget: 0.1, transitAt: 100, reserve: 0, dense: true, reckless: true },
];

const CENTRE = idx(Math.floor(CONFIG.grid.w / 2), Math.floor(CONFIG.grid.h / 2));

/** Spend the day's money following the policy. */
export function playBuildPhase(game: Game, policy: Policy, rng: Rng): void {
  for (let step = 0; step < 40; step++) {
    if (game.money <= policy.reserve) return;
    const kind = chooseKind(game, policy);
    if (!kind) return;
    if (BUILDINGS[kind].cost + policy.reserve > game.money) return;

    // Keep a little room to build in: a planner that boxes itself in stops playing.
    if (!policy.reckless && kind !== 'road' && freeSpots(game) < 2) {
      if (!extendRoad(game)) return;
      continue;
    }

    const spot = policy.reckless ? recklessSpot(game, kind, rng) : bestSpot(game, kind);
    if (spot === null) {
      if (!extendRoad(game)) return;
      continue;
    }
    if (!game.place(spot, kind)) return;
    game.refreshMetrics();
  }
}

function chooseKind(game: Game, policy: Policy): BuildingKind | null {
  const m = game.metrics;
  if (countKind(game, 'road') === 0) return 'road';

  // Congestion first: a jammed city stops earning.
  if (m.traffic > policy.transitAt) {
    if (game.day >= BUILDINGS.metro.unlockDay && game.money > BUILDINGS.metro.cost * 2) return 'metro';
    if (game.day >= BUILDINGS.bus.unlockDay) return 'bus';
  }
  // Then work for the people who are already here.
  const spareJobs = m.jobs - m.employed;
  if (spareJobs < 5 && game.day >= BUILDINGS.office.unlockDay && game.money > BUILDINGS.office.cost * 1.4) {
    return 'office';
  }
  if (spareJobs < 3) return 'shop';
  // Then the things that keep people happy.
  if (m.homeCount > 0 && m.shopCovered / m.homeCount < 0.7) return 'shop';
  if (m.homeCount > 0 && m.parkCovered / m.homeCount < policy.parkTarget) return 'park';
  // Then more people.
  if (policy.dense && game.day >= BUILDINGS.apartment.unlockDay && game.money > BUILDINGS.apartment.cost * 1.5) {
    return 'apartment';
  }
  return 'house';
}

function countKind(game: Game, kind: BuildingKind): number {
  let n = 0;
  for (const t of game.tiles) if (t.building === kind) n++;
  return n;
}

/**
 * The planner lays a loose lattice of streets and fills the blocks between them,
 * which is roughly what a person does and keeps the network connected.
 */
const onStreetLine = (i: number): boolean => ty(i) % 3 === 0 || tx(i) % 4 === 0;

/** The buildable plot next to a road that sits closest to the built-up middle. */
function bestSpot(game: Game, kind: BuildingKind): number | null {
  let best: number | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < TILE_COUNT; i++) {
    if (onStreetLine(i) || !game.canPlace(i, kind).ok) continue;
    if (!neighbors4(i).some((n) => game.tiles[n].building === 'road')) continue;
    const score = tileDist(i, CENTRE) + (game.tiles[i].terrain === 'grass' ? 0 : 3);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/** How many plots are ready to build on right now. */
function freeSpots(game: Game): number {
  let n = 0;
  for (let i = 0; i < TILE_COUNT; i++) {
    if (onStreetLine(i) || game.tiles[i].building || game.tiles[i].terrain === 'water') continue;
    if (neighbors4(i).some((m) => game.tiles[m].building === 'road')) n++;
  }
  return n;
}

/** The careless player drops things anywhere at all. */
function recklessSpot(game: Game, kind: BuildingKind, rng: Rng): number | null {
  for (let k = 0; k < 60; k++) {
    const i = rng.int(0, TILE_COUNT - 1);
    if (game.canPlace(i, kind).ok) return i;
  }
  return null;
}

/** Carry the street lattice one tile further out from the middle. */
function extendRoad(game: Game): boolean {
  const hasRoad = game.tiles.some((t) => t.building === 'road');
  let best: number | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < TILE_COUNT; i++) {
    if (!onStreetLine(i) || !game.canPlace(i, 'road').ok) continue;
    const touching = neighbors4(i).some((n) => game.tiles[n].building === 'road');
    if (hasRoad && !touching) continue;
    const score = tileDist(i, CENTRE) + (game.tiles[i].terrain === 'grass' ? 0 : 2);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best !== null && game.place(best, 'road');
}

export interface RunResult {
  policy: string;
  seed: number;
  day: number;
  endReason: string;
  score: number;
  money: number;
  happiness: number;
  traffic: number;
  population: number;
}

/** Play a whole run headlessly and report how it went. */
export function playRun(seed: number, policy: Policy): RunResult {
  const game = new Game({ seed, pace: 'quick' });
  const rng = new Rng(seed ^ 0x1234567);

  let days = 0;
  while (!game.isOver() && days++ < CONFIG.days + 2) {
    game.advance(); // leave the morning card
    playBuildPhase(game, policy, rng);
    let guard = 0;
    while (game.isPlaying() && guard++ < 200000) game.tick();
    game.advance(); // leave the night report
  }

  return {
    policy: policy.name,
    seed,
    day: game.day,
    endReason: game.endReason ?? 'unknown',
    score: game.score,
    money: Math.round(game.money),
    happiness: Math.round(game.happiness),
    traffic: Math.round(game.traffic),
    population: game.metrics.population,
  };
}

/** Average a policy's results over several seeds. */
export function summarise(results: RunResult[]): {
  policy: string;
  score: number;
  happiness: number;
  traffic: number;
  population: number;
  money: number;
  survived: number;
} {
  const n = results.length;
  const avg = (f: (r: RunResult) => number) => Math.round(results.reduce((s, r) => s + f(r), 0) / n);
  return {
    policy: results[0]?.policy ?? '-',
    score: avg((r) => r.score),
    happiness: avg((r) => r.happiness),
    traffic: avg((r) => r.traffic),
    population: avg((r) => r.population),
    money: avg((r) => r.money),
    survived: results.filter((r) => r.endReason === 'finished').length,
  };
}

export { tx, ty };
