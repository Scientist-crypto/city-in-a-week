import type { BuildingKind } from '../config';

export type Terrain = 'grass' | 'water' | 'tree' | 'ruin';

export interface Tile {
  terrain: Terrain;
  building: BuildingKind | null;
  /** Homes only: how many residents actually live here right now. */
  occupancy: number;
  /** Day the building went up, used for the build-in animation and reports. */
  builtOnDay: number;
  /** Low ground near water: floods first. */
  lowLying: boolean;
  /** Cosmetic variation, fixed by the seed. */
  variant: number;
  /** Flooded today by an event. */
  flooded: boolean;
}

/** One home-to-workplace commute, with the road tiles it uses. */
export interface Commute {
  home: number;
  job: number;
  workers: number;
  /** Road tile indices from the home's access road to the job's access road. */
  path: number[];
  /** Path length in tiles. */
  dist: number;
  /** Trips actually placed on roads after transit relief. */
  trips: number;
}

export interface CityMetrics {
  population: number;
  capacity: number;
  jobs: number;
  employed: number;
  jobless: number;
  /** Homes with no road touching them. */
  stranded: number[];
  commutes: Commute[];
  avgCommute: number;
  /** Trips on each road tile, indexed by tile. */
  load: Float64Array;
  /** load / capacity per road tile. */
  util: Float64Array;
  /** 0-100 congestion, trip-weighted. */
  traffic: number;
  jammedTiles: number[];
  shopCovered: number;
  parkCovered: number;
  homeCount: number;
  floodedInUse: number;
}

export type Phase = 'morning' | 'build' | 'rush' | 'night' | 'over';

export interface LedgerEntry {
  label: string;
  amount: number;
}

export interface DayReport {
  day: number;
  eventTitle: string | null;
  income: LedgerEntry[];
  grossIncome: number;
  buildingUpkeep: number;
  baseCost: number;
  upkeep: number;
  net: number;
  moneyBefore: number;
  moneyAfter: number;
  happinessBefore: number;
  happinessAfter: number;
  trafficBefore: number;
  trafficAfter: number;
  populationBefore: number;
  populationAfter: number;
  movedIn: number;
  movedOut: number;
  /** Plain-words explanations, built from the sim's own numbers. */
  notes: string[];
  /** Two calm sentences about how the day looked from a window. */
  diary: string;
}
