import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { TILE_COUNT } from './grid';
import type { CityMetrics, LedgerEntry, Tile } from './types';

export interface DayFinance {
  income: LedgerEntry[];
  grossIncome: number;
  upkeep: number;
  net: number;
}

/** Multipliers an event card can apply to a day's money. */
export interface EconomyMods {
  incomeMult?: Partial<Record<BuildingKind, number>>;
  upkeepMult?: Partial<Record<BuildingKind, number>>;
  cashBonus?: number;
}

/**
 * A day's money, itemised. The report reads these entries straight out,
 * so the numbers the player sees are the numbers the sim used.
 */
export function computeFinance(tiles: Tile[], m: CityMetrics, mods: EconomyMods = {}): DayFinance {
  const income: LedgerEntry[] = [];
  let shopIncome = 0;
  let upkeep = 0;
  const counts = new Map<BuildingKind, number>();

  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = tiles[i].building;
    if (!kind) continue;
    const def = BUILDINGS[kind];
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (def.income) shopIncome += def.income * (mods.incomeMult?.[kind] ?? 1);
    upkeep += def.upkeep * (mods.upkeepMult?.[kind] ?? 1);
  }

  // Business tax follows the workers, so an office with no commuters earns nothing.
  const taxByKind = new Map<BuildingKind, number>();
  for (const c of m.commutes) {
    const kind = tiles[c.job].building;
    if (!kind) continue;
    const per = BUILDINGS[kind].taxPerWorker ?? 0;
    const mult = mods.incomeMult?.[kind] ?? 1;
    taxByKind.set(kind, (taxByKind.get(kind) ?? 0) + per * c.workers * mult);
  }

  const residentTax = m.population * CONFIG.money.residentTax;
  if (residentTax > 0) income.push({ label: `Resident taxes (${m.population} people)`, amount: residentTax });
  for (const [kind, amount] of [...taxByKind].sort((a, b) => b[1] - a[1])) {
    if (amount > 0) income.push({ label: `${BUILDINGS[kind].label} taxes`, amount });
  }
  if (shopIncome > 0) income.push({ label: 'Shop trade', amount: shopIncome });
  if (mods.cashBonus) income.push({ label: 'One-off windfall', amount: mods.cashBonus });

  const grossIncome = income.reduce((s, e) => s + e.amount, 0);
  return { income, grossIncome, upkeep, net: grossIncome - upkeep };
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
