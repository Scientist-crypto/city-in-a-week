/**
 * Every tunable number lives here. The sim reads these; nothing else holds balance values.
 */

export type BuildingKind =
  | 'road'
  | 'house'
  | 'apartment'
  | 'office'
  | 'shop'
  | 'park'
  | 'metro'
  | 'bus'
  | 'waterworks';

export interface BuildingDef {
  kind: BuildingKind;
  label: string;
  blurb: string;
  cost: number;
  upkeep: number;
  unlockDay: number;
  hotkey: string;
  /** Homes only: how many people can live here at full occupancy. */
  residents?: number;
  /** Workplaces only: how many jobs it offers. */
  jobs?: number;
  /** Flat daily income (shops). */
  income?: number;
  /** Tax collected per worker employed here. */
  taxPerWorker?: number;
  /** Roads only: trips per day this tile carries before it congests. */
  capacity?: number;
  /** Happiness aura. */
  auraRadius?: number;
  auraBonus?: number;
  /** Transit: share of trips lifted off the road network nearby. */
  reliefRadius?: number;
  reliefShare?: number;
  /** Flood protection aura. */
  drainRadius?: number;
  /** Can only be placed next to water. */
  needsWater?: boolean;
  /** Happiness for everything near water, once placed. */
  waterRadius?: number;
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  road: {
    kind: 'road',
    label: 'Road',
    blurb: 'Carries commuters. Every building needs one next door.',
    cost: 90,
    upkeep: 3,
    unlockDay: 1,
    hotkey: '1',
    capacity: 34,
  },
  house: {
    kind: 'house',
    label: 'House',
    blurb: 'Five residents. They need a job they can reach and a shop nearby.',
    cost: 650,
    upkeep: 20,
    unlockDay: 1,
    hotkey: '2',
    residents: 5,
  },
  shop: {
    kind: 'shop',
    label: 'Shop',
    blurb: 'Steady income, four jobs, and happier homes within 3 tiles.',
    cost: 800,
    upkeep: 24,
    unlockDay: 1,
    hotkey: '3',
    jobs: 4,
    income: 110,
    taxPerWorker: 22,
    auraRadius: 3,
    auraBonus: 7,
  },
  park: {
    kind: 'park',
    label: 'Park',
    blurb: 'No income. Lifts happiness within 3 tiles and soaks up floodwater.',
    cost: 420,
    upkeep: 21,
    unlockDay: 1,
    hotkey: '4',
    auraRadius: 3,
    auraBonus: 9,
    drainRadius: 2,
  },
  office: {
    kind: 'office',
    label: 'Office Park',
    blurb: 'Eighteen jobs and heavy tax income. Floods the roads at rush hour.',
    cost: 2800,
    upkeep: 100,
    unlockDay: 2,
    hotkey: '5',
    jobs: 18,
    taxPerWorker: 62,
  },
  bus: {
    kind: 'bus',
    label: 'Bus Stop',
    blurb: 'Cheap relief. Takes a fifth of the trips off roads within 2 tiles.',
    cost: 480,
    upkeep: 18,
    unlockDay: 2,
    hotkey: '6',
    reliefRadius: 2,
    reliefShare: 0.22,
  },
  apartment: {
    kind: 'apartment',
    label: 'Apartment',
    blurb: 'Sixteen residents on one tile. Dense, profitable, and demanding.',
    cost: 2100,
    upkeep: 66,
    unlockDay: 3,
    hotkey: '7',
    residents: 16,
  },
  metro: {
    kind: 'metro',
    label: 'Metro Station',
    blurb: 'Expensive. Lifts over half the trips off roads within 4 tiles.',
    cost: 3400,
    upkeep: 115,
    unlockDay: 4,
    hotkey: '8',
    reliefRadius: 4,
    reliefShare: 0.55,
  },
  waterworks: {
    kind: 'waterworks',
    label: 'Water Restoration',
    blurb: 'Built on the shore. Everything near the water gets happier.',
    cost: 1600,
    upkeep: 8,
    unlockDay: 2,
    hotkey: '9',
    needsWater: true,
    waterRadius: 5,
    auraRadius: 4,
    auraBonus: 6,
    drainRadius: 3,
  },
};

/** Build menu order. */
export const BUILD_ORDER: BuildingKind[] = [
  'road',
  'house',
  'shop',
  'park',
  'office',
  'bus',
  'apartment',
  'metro',
  'waterworks',
];

export const CONFIG = {
  grid: { w: 24, h: 24 },
  tileSize: 44,

  /** 7 days to build a city. */
  days: 7,
  ticksPerSecond: 10,
  /** Seconds of real time per in-game day, by pace. Calm is the default: the city has time to breathe. */
  dayLength: { calm: 300, normal: 180, quick: 90 },
  /** Share of the day clock spent in each timed phase (morning and night are paused). */
  phaseShare: { build: 0.72, rush: 0.28 },

  /** The in-game wall clock the day maps onto, in hours. Drives routines, light and sound. */
  clock: { dawn: 6.5, buildEnd: 16.5, rushEnd: 21 },

  money: {
    start: 9000,
    /** Morning grant, indexed by day (1-based). Generous at first, tight by day 5. */
    grants: [0, 4200, 3600, 3000, 2300, 1700, 1200, 800],
    refundRate: 0.5,
    /** Tax per resident living in the city, per day. */
    residentTax: 16,
    clearCost: { tree: 120, ruin: 420, grass: 0, water: 0 },
    /** City services: a running cost that grows as the week goes on, so standing still loses. */
    baseCost: [0, 250, 500, 900, 1400, 2000, 2600, 3200],
  },

  traffic: {
    /** Road trips generated per employed resident per day. */
    tripsPerWorker: 1,
    /** Utilisation thresholds for road colour. */
    warnAt: 0.7,
    jamAt: 1,
    /** Floor on how much transit can cut a trip. */
    minReliefFactor: 0.25,
    /** A jammed tile slows cars to this fraction of normal speed. */
    jamSpeedFactor: 0.45,
  },

  happiness: {
    start: 60,
    /** How fast happiness moves toward its target each night (0-1). Low, so mood eases rather than jumps. */
    settle: 0.3,
    base: 44,
    /** Full employment is worth this much; mass joblessness costs the same. */
    employment: 26,
    /** Homes with a shop in range. */
    shopCoverage: 14,
    /** Homes with a park in range. */
    parkCoverage: 12,
    /** Penalty at 100 traffic. */
    trafficPenalty: 50,
    /** Penalty per tile of average commute beyond the free allowance. */
    commuteFree: 6,
    commutePenaltyPerTile: 2,
    /** Penalty per flooded tile in use. */
    floodPenalty: 2.5,
    /** Homes with no road at all. */
    strandedPenalty: 3,
  },

  population: {
    /**
     * Residents who move into a served home each day, indexed by day. Word gets
     * around slowly at first, so a young city fills gently and a settled one fills fast.
     */
    moveInByDay: [0, 1, 1, 2, 3, 3, 4, 4],
    /** Residents who leave a home whose people cannot reach work. */
    moveOutPerDay: 2,
    /** A home needs a reachable job to grow. */
    joblessShrinks: true,
  },

  endRules: {
    /** Run ends early after this many consecutive days in the red. */
    bankruptDays: 2,
    happinessFloor: 0,
  },

  score: {
    /** People count for more when they are happy, so a big miserable city scores badly. */
    perResident: 22,
    happinessFloorShare: 0.4,
    happinessSwing: 1.2,
    money: 0.05,
    /** Squared, so light traffic is forgiven and gridlock is not. */
    trafficPenalty: 3000,
    survival: 600,
  },

  /**
   * One palette for the whole game: warm, saturated, and built around contrast
   * between the green of the ground, the grey of the streets and the colour of
   * what you build. Everything is drawn with code — no images, no licences.
   */
  /**
   * One limited palette, mixed to sit together: warm, slightly dusty, nothing
   * fully saturated. Bright primaries are what make a drawn city look like a
   * default theme, so there are none here.
   */
  colors: {
    grass: ['#88b05d', '#7ea652', '#95bd68'],
    grassDeep: '#5c8140',
    grassLight: '#abc97c',
    grassDry: '#b6b063',
    water: ['#5aa0bd', '#4187a6'],
    waterDeep: '#2f6b89',
    sand: '#ddc99c',
    tree: '#4e8a4a',
    treeDark: '#356a3c',
    treeLight: '#75ab5c',
    conifer: '#3b7157',
    birch: '#8fb968',
    trunk: '#7a5536',
    ruin: '#9c9183',
    road: '#4c4a50',
    roadEdge: '#322f33',
    sidewalk: '#cdc4ad',
    roadLine: '#f6ecd2',
    roadWarn: '#cf8639',
    roadJam: '#c24a3c',
    gridLine: 'rgba(255,255,255,0.07)',
    house: '#dfa85b',
    apartment: '#a886c6',
    office: '#6ba2c6',
    shop: '#dd8053',
    park: '#5fa868',
    metro: '#7a71cb',
    bus: '#51b0a8',
    waterworks: '#59a6cb',
    roofWarm: '#ac5440',
    roofSlate: '#56617a',
    roofTile: '#be7149',
    roofGreen: '#4c7a62',
    brick: '#b4705a',
    plaster: '#e8dcc2',
    timber: '#8d6442',
    glass: '#a8d4e8',
    night: '#14213d',
    ink: '#33281f',
  },
} as const;

export type Pace = keyof typeof CONFIG.dayLength;

/** How many sim ticks one in-game day lasts. */
export function ticksPerDay(pace: Pace): number {
  return CONFIG.dayLength[pace] * CONFIG.ticksPerSecond;
}

export function moneyText(n: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
}
