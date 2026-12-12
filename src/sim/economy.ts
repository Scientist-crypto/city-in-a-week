import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { TILE_COUNT } from './grid';
import type { CityMetrics, LedgerEntry, Tile } from './types';

export interface DayFinance {
  income: LedgerEntry[];
  grossIncome: number;
  /** Upkeep of the buildings alone. */
  buildingUpkeep: number;
  /** The city services bill, which grows through the week. */
  baseCost: number;
  upkeep: number;
  net: number;
}

/** Multipliers an event card can apply to a day's money. */
export interface EconomyMods {
  incomeMult?: Partial<Record<BuildingKind | 'all', number>>;
  upkeepMult?: Partial<Record<BuildingKind | 'all', number>>;
  cashBonus?: number;
}

/** An event may target one kind, every kind, or both at once. */
function mult(table: Partial<Record<BuildingKind | 'all', number>> | undefined, kind: BuildingKind): number {
  if (!table) return 1;
  return (table[kind] ?? 1) * (table.all ?? 1);
}

/**
 * A day's money, itemised. The report reads these entries straight out,
 * so the numbers the player sees are the numbers the sim used.
 */
export function computeFinance(
  tiles: Tile[],
  m: CityMetrics,
  mods: EconomyMods = {},
  baseCost = 0,
): DayFinance {
  const income: LedgerEntry[] = [];
  let shopIncome = 0;
  let upkeep = 0;
  const counts = new Map<BuildingKind, number>();

  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = tiles[i].building;
    if (!kind) continue;
    const def = BUILDINGS[kind];
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (def.income) shopIncome += def.income * mult(mods.incomeMult, kind);
    upkeep += def.upkeep * mult(mods.upkeepMult, kind);
  }

  // Business tax follows the workers, so an office with no commuters earns nothing.
  const taxByKind = new Map<BuildingKind, number>();
  for (const c of m.commutes) {
    const kind = tiles[c.job].building;
    if (!kind) continue;
    const per = BUILDINGS[kind].taxPerWorker ?? 0;
    taxByKind.set(kind, (taxByKind.get(kind) ?? 0) + per * c.workers * mult(mods.incomeMult, kind));
  }

  const residentTax = m.population * CONFIG.money.residentTax;
  if (residentTax > 0) income.push({ label: `Resident taxes (${m.population} people)`, amount: residentTax });
  for (const [kind, amount] of [...taxByKind].sort((a, b) => b[1] - a[1])) {
    if (amount > 0) income.push({ label: `${BUILDINGS[kind].label} taxes`, amount });
  }
  if (shopIncome > 0) income.push({ label: 'Shop trade', amount: shopIncome });
  if (mods.cashBonus) income.push({ label: 'One-off windfall', amount: mods.cashBonus });

  const buildingUpkeep = upkeep;
  upkeep += baseCost;

  const grossIncome = income.reduce((s, e) => s + e.amount, 0);
  return { income, grossIncome, buildingUpkeep, baseCost, upkeep, net: grossIncome - upkeep };
}

/** What a tile costs to build on, including clearing what is there. */
export function clearCost(tile: Tile): number {
  return CONFIG.money.clearCost[tile.terrain] ?? 0;
}

export function placeCost(tile: Tile, kind: BuildingKind): number {
  return BUILDINGS[kind].cost + clearCost(tile);
}

export function refundFor(kind: BuildingKind): number {
  return Math.round(BUILDINGS[kind].cost * CONFIG.money.refundRate);
}
