import { BUILDINGS } from '../config';
import { EVENTS, type EventDef } from '../data/events';
import { TILE_COUNT, neighborsWithin, tileDist } from './grid';
import type { Rng } from './rng';
import type { Tile } from './types';
import type { EconomyMods } from './economy';

/** Everything an event can change about a single day. */
export interface DayEffects {
  mods: EconomyMods;
  /** Road tiles closed today. */
  blocked: Set<number>;
  /** Multiplier on every road trip. */
  tripsMult: number;
  /** Added to the happiness target tonight. */
  happinessDelta: number;
  /** Extra people who move in tonight, per home that is doing well. */
  extraMoveIn: number;
}

export function emptyEffects(): DayEffects {
  return { mods: {}, blocked: new Set(), tripsMult: 1, happinessDelta: 0, extraMoveIn: 0 };
}

/** One card a day, never the same twice in a run. */
export function pickEvent(rng: Rng, day: number, used: Set<string>): EventDef {
  const pool = EVENTS.filter((e) => !used.has(e.id) && (e.minDay ?? 1) <= day);
  const choices = pool.length > 0 ? pool : EVENTS.filter((e) => !used.has(e.id));
  if (choices.length === 0) return EVENTS[EVENTS.length - 1];
  // Sorted first, so the seeded pick is reproducible whatever order the pool came in.
  const sorted = [...choices].sort((a, b) => (a.id < b.id ? -1 : 1));
  return sorted[rng.int(0, sorted.length - 1)];
}

/** Turn an event's data into the day's effects. */
export function applyEvent(def: EventDef, tiles: Tile[], rng: Rng): DayEffects {
  const out = emptyEffects();

  for (const effect of def.effects) {
    switch (effect.kind) {
      case 'incomeMult':
        out.mods.incomeMult = { ...out.mods.incomeMult, [effect.target]: effect.value };
        break;
      case 'upkeepMult':
        out.mods.upkeepMult = { ...out.mods.upkeepMult, [effect.target]: effect.value };
        break;
      case 'cashBonus':
        out.mods.cashBonus = (out.mods.cashBonus ?? 0) + effect.value;
        break;
      case 'tripsMult':
        out.tripsMult *= effect.value;
        break;
      case 'happinessDelta':
        out.happinessDelta += effect.value;
        break;
      case 'extraMoveIn':
        out.extraMoveIn += effect.value;
        break;
      case 'closeRoads':
        for (const i of pickRoads(tiles, rng, effect.value)) out.blocked.add(i);
        break;
      case 'flood':
        for (const i of floodTiles(tiles, effect.value)) tiles[i].flooded = true;
        break;
    }
  }
  return out;
}

/** Random road tiles, chosen with the run's seeded RNG. */
function pickRoads(tiles: Tile[], rng: Rng, count: number): number[] {
  const roads: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) if (tiles[i].building === 'road') roads.push(i);
  const out: number[] = [];
  for (let k = 0; k < count && roads.length > 0; k++) {
    out.push(roads.splice(rng.int(0, roads.length - 1), 1)[0]);
  }
  return out;
}

/**
 * Low ground floods first, unless a park or the waterworks drains it.
 * Only tiles in use are worth flooding: an empty field nobody minds.
 */
function floodTiles(tiles: Tile[], limit: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < TILE_COUNT && out.length < limit; i++) {
    const t = tiles[i];
    if (!t.lowLying || !t.building || t.terrain === 'water') continue;
    if (isDrained(tiles, i)) continue;
    out.push(i);
  }
  return out;
}

export function isDrained(tiles: Tile[], i: number): boolean {
  const widest = Math.max(...Object.values(BUILDINGS).map((d) => d.drainRadius ?? 0));
  for (const n of neighborsWithin(i, widest)) {
    const kind = tiles[n].building;
    if (!kind) continue;
    const r = BUILDINGS[kind].drainRadius;
    if (r && tileDist(i, n) <= r) return true;
  }
  return false;
}
