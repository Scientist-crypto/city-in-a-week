import type { BuildingKind } from '../config';

/**
 * Event effects are data, not code. The interpreter in src/sim/events.ts knows
 * these shapes; adding an event needs no new logic unless you invent a new kind.
 */
export type Effect =
  | { kind: 'incomeMult'; target: BuildingKind | 'all'; value: number }
  | { kind: 'upkeepMult'; target: BuildingKind | 'all'; value: number }
  | { kind: 'cashBonus'; value: number }
  | { kind: 'closeRoads'; value: number }
  | { kind: 'flood'; value: number }
  | { kind: 'tripsMult'; value: number }
  | { kind: 'happinessDelta'; value: number }
  | { kind: 'extraMoveIn'; value: number };

export interface EventDef {
  id: string;
  title: string;
  /** One short line, shown on the morning card. */
  line: string;
  /** Not drawn before this day, so the nastier cards cannot land on day 1. */
  minDay?: number;
  effects: Effect[];
}

export const EVENTS: EventDef[] = [
  {
    id: 'downpour',
    title: 'A proper downpour',
    line: 'The sky has opened. Low ground is doing a convincing impression of a lake — parks and the waterworks keep it off your doorstep.',
    minDay: 2,
    effects: [
      { kind: 'flood', value: 10 },
      { kind: 'happinessDelta', value: -3 },
    ],
  },
  {
    id: 'boom',
    title: 'Everyone is hiring',
    line: 'Three firms announced expansions before breakfast. Office parks earn double today, and nobody is quite sure why.',
    minDay: 2,
    effects: [{ kind: 'incomeMult', target: 'office', value: 2 }],
  },
  {
    id: 'water-charges',
    title: 'Water charges are up',
    line: 'The utility sent a letter. It was four pages long and the number was on page four. Apartments cost more to run today.',
    minDay: 3,
    effects: [{ kind: 'upkeepMult', target: 'apartment', value: 2.5 }],
  },
  {
    id: 'street-festival',
    title: 'Street festival',
    line: 'Bunting everywhere, and a queue outside every shop. Trade is wonderful. Getting anywhere by car is not.',
    minDay: 2,
    effects: [
      { kind: 'incomeMult', target: 'shop', value: 2 },
      { kind: 'tripsMult', value: 1.25 },
      { kind: 'happinessDelta', value: 3 },
    ],
  },
  {
    id: 'roadworks',
    title: 'Roadworks, obviously',
    line: 'Two road tiles are closed for works today. The sign says the work is essential. It does not say what the work is.',
    minDay: 2,
    effects: [{ kind: 'closeRoads', value: 2 }],
  },
  {
    id: 'grant',
    title: 'An unexpected grant',
    line: 'A development fund you forgot applying to said yes. Spend it before someone checks the paperwork.',
    effects: [{ kind: 'cashBonus', value: 2800 }],
  },
  {
    id: 'fuel-spike',
    title: 'Fuel prices jump',
    line: 'Everyone suddenly remembers they own legs. Fewer trips on the roads, and a slightly grumpier city.',
    minDay: 2,
    effects: [
      { kind: 'tripsMult', value: 0.78 },
      { kind: 'happinessDelta', value: -4 },
    ],
  },
  {
    id: 'heatwave',
    title: 'Heatwave',
    line: 'The pavement is soft and the mood is short. Anywhere with shade is suddenly the most popular place in town.',
    minDay: 2,
    effects: [{ kind: 'happinessDelta', value: -5 }],
  },
  {
    id: 'transit-strike',
    title: 'Transit drivers walk out',
    line: 'No buses, no trains, and everyone who normally rides is now in a car. Roads only today.',
    minDay: 4,
    effects: [
      { kind: 'tripsMult', value: 1.4 },
      { kind: 'happinessDelta', value: -2 },
    ],
  },
  {
    id: 'quiet-week',
    title: 'A quiet stretch',
    line: 'Nothing is on fire, nothing is overdue, and the contractors gave you a discount. Upkeep is cheap today.',
    effects: [{ kind: 'upkeepMult', target: 'all', value: 0.7 }],
  },
  {
    id: 'inspection',
    title: 'Inspection day',
    line: 'Someone with a clipboard is walking the whole city. Everything is compliant. Everything also costs more today.',
    minDay: 3,
    effects: [{ kind: 'upkeepMult', target: 'all', value: 1.5 }],
  },
  {
    id: 'new-arrivals',
    title: 'Word gets around',
    line: 'A write-up called your city "promising". Families are arriving with boxes. Homes that have work and a shop fill fastest.',
    minDay: 2,
    effects: [{ kind: 'extraMoveIn', value: 2 }],
  },
  {
    id: 'night-market',
    title: 'Night market',
    line: 'Stalls until midnight, lights strung over the street, and a queue for something fried. Shops do well; so does the mood.',
    minDay: 2,
    effects: [
      { kind: 'incomeMult', target: 'shop', value: 1.7 },
      { kind: 'happinessDelta', value: 4 },
    ],
  },
  {
    id: 'calm-start',
    title: 'A clear morning',
    line: 'No weather, no drama, no letters from the utility. Just a field, a budget, and whatever you decide to do with them.',
    effects: [],
  },
];
