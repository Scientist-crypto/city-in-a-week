# City in a Week: PLAN

Status: **awaiting your OK. No game code has been written.**

## 1. Architecture

Vanilla TypeScript + Vite + Canvas 2D. No framework, no engine. Three layers with one-way dependencies:

```
ui/  ──reads/dispatches──▶  sim/  ◀──reads──  render/
 (DOM overlay)           (pure logic,         (canvas, camera,
                          no DOM/canvas)       animation)
```

- **sim/** is pure TypeScript with no DOM access. It is deterministic and unit-testable in Node via Vitest.
- **render/** reads sim state each animation frame and draws it. It never mutates sim state.
- **ui/** is plain DOM (top bar, build menu, tooltip, modals) layered over the canvas. It sends *commands* to the sim (`place`, `remove`, `pause`, `startNextPhase`).
- **main.ts** wires the three together and owns the loops.

### Loops
- **Sim tick**: fixed 10 ticks/s, driven by an accumulator in `requestAnimationFrame` (so it pauses when the tab is hidden and never spirals).
- **Render**: every animation frame, interpolating car and people positions between ticks for smoothness.
- **Day clock**: 1 day = `DAY_SECONDS` (180 s) = 1800 ticks, split into phases by tick fraction:
  Morning (card shown, paused until dismissed) → Build (about 60%) → Rush hour (about 25%) → Night (report, paused until dismissed).
  The player can pause during Build.

### Determinism
- One seeded PRNG (mulberry32) in `sim/rng.ts`. Used for map generation, event order and car spawn choices. Rendering-only randomness (cosmetic wobble) uses a separate non-sim RNG.
- The sim never calls `Math.random` or `Date.now`. Time is tick count only.
- Same seed plus same action log (tick, command) gives the same result. Tests will assert this by replaying a log twice.

### Pathfinding and traffic
- Roads form a graph on the grid. Buildings connect to the network through any orthogonally adjacent road tile (their "access tile").
- **Resident → job**: multi-source BFS from each job building's access tile over road tiles gives the nearest job per home, by path length. A single BFS pass per *job-supply group* is cheaper than one per home. Plan: for each home, BFS outward until it finds a job with spare slots (jobs have capacity; ties broken by tile index for determinism).
- **Cache**: path results are keyed to a `roadVersion` counter that increments only when a road is placed or removed (or closed by an event). Building changes recompute assignments but reuse BFS distance fields where roads are unchanged.
- **Traffic counting**: for each home→job assignment, add `residents × tripFactor` to every road tile on the path. Load / capacity gives a ratio: below `orangeAt` is fine, orange above 1.0, red above `redAt`.
- **Slowdown**: a red tile reduces car speed on it and adds a commute penalty (used by Happiness).
- **Relief**: metro and bus stops cut the *effective* trips of buildings within range (4 and 2 tiles) by a configured share.

### Economy and happiness
All formulas are small pure functions in `sim/economy.ts` and `sim/happiness.ts`, reading only config numbers, so tests can cover them directly. The end-of-day report is built from a **ledger**: every income, expense and happiness change is recorded with a reason code, so the report can say "Traffic rose because 3 new tech parks share one road" from data rather than hand-written guesses.

### Events as data
`src/data/events.ts` is an array of `EventDef` objects. Effects are declarative, such as `{ kind: 'incomeMult', target: 'techpark', value: 2 }`. A small interpreter in `sim/events.ts` applies them. Adding an event never needs new logic unless a new effect *kind* is invented.

## 2. Data shapes

```ts
// config.ts (excerpt; everything tunable lives here)
export const CONFIG = {
  grid: { w: 24, h: 24 },
  days: 7, daySeconds: 180, ticksPerSecond: 10,
  startMoney: 20000, dailyBudget: 3000,
  buildings: { road: {...}, house: {...}, ... },   // see BuildingDef
  traffic: { orangeAt: 1.0, redAt: 1.5, ... },
  happiness: { ... }, economy: { ... },
  endRules: { negativeMoneyDays: 2 },
  ratings: [ ... ],
};

type BuildingKind = 'road'|'house'|'apartment'|'techpark'|'shop'|'park'|'metro'|'bus'|'lakeCleanup';

interface BuildingDef {
  kind: BuildingKind; label: string; blurb: string;
  cost: number; upkeep: number; refundRate: 0.5;
  unlockDay: number;            // 1 = from start
  residents?: number; jobs?: number; income?: number;
  roadCapacity?: number;        // roads only
  trafficPerTrip?: number;
  happinessRadius?: number; happinessBonus?: number;
  reliefRadius?: number; reliefShare?: number;
  floodResist?: number;
}

type Terrain = 'grass' | 'water' | 'tree' | 'oldBuilding';   // fixed, from seed
interface Tile { terrain: Terrain; building: BuildingKind | null; clearCost: number; lowLying: boolean; }

interface GameState {
  seed: number; day: number; tick: number; phase: 'morning'|'build'|'rush'|'night'|'over';
  money: number; happiness: number; traffic: number; population: number;
  negativeMoneyStreak: number;
  tiles: Tile[];                       // length 24*24, row-major
  roadVersion: number;
  eventHistory: string[]; todayEvent: string | null;
  closedRoads: number[];               // tile indices closed by an event today
  ledger: LedgerEntry[];               // cleared each morning; feeds the report
  actionLog: { tick: number; cmd: Command }[];
}

type Command =
  | { t: 'place'; kind: BuildingKind; x: number; y: number }
  | { t: 'remove'; x: number; y: number }
  | { t: 'pause'; on: boolean } | { t: 'dismiss' };

interface EventDef {
  id: string; title: string; line: string;           // funny Indian-English line
  effects: Effect[];                                  // data only
}
type Effect =
  | { kind: 'incomeMult'; target: BuildingKind; value: number }
  | { kind: 'upkeepMult'; target: BuildingKind; value: number }
  | { kind: 'cashBonus'; amount: number }
  | { kind: 'closeRoads'; count: number }
  | { kind: 'flood'; unlessWithin: number; by: BuildingKind[] }
  | { kind: 'trafficMult'; value: number }
  | { kind: 'happinessDelta'; value: number; target?: BuildingKind };
```

Save format is `{ version, seed, actionLog, day, ... }` in localStorage. The sim is deterministic, so a save can be restored by replaying the action log, with a compact snapshot as a fallback.

## 3. File layout

```
index.html  package.json  tsconfig.json  vite.config.ts
src/
  main.ts            startup, loops, wiring
  config.ts          every tunable number
  audio.ts           Web Audio blips, mute
  sim/  rng.ts grid.ts buildings.ts pathfinding.ts traffic.ts
        economy.ts happiness.ts events.ts game.ts (state + tick + commands) save.ts
  render/  canvas.ts camera.ts tiles.ts vehicles.ts daynight.ts
  ui/  topbar.ts buildmenu.ts tooltip.ts eventcard.ts report.ts endscreen.ts input.ts
  data/events.ts
tests/  pathfinding.test.ts traffic.test.ts economy.test.ts events.test.ts determinism.test.ts
PLAN.md  HANDOFF.md  README.md (M6)
```

## 4. Milestones (what is playable at each)

| # | Playable at the end |
|---|---|
| **M1** | 24×24 map with lake, trees, old buildings from a seed (seed shown). Pan (drag/arrows) and zoom (wheel/buttons). Place and remove roads and homes with a hover ghost. Money in the top bar drops on build, refunds 50% on remove. No day clock yet. |
| **M2** | All 9 buildings with distinct code-drawn art. Build menu with cost, blurb, and "Unlocks day N" locks (day set manually via a debug key until M4). Tooltips on hover. |
| **M3** | Residents path to the nearest job over roads. Roads colour green/orange/red by load. Animated cars on roads. Metro/bus relief works. Unit tests for BFS and trip counting. |
| **M4** | Happiness, income/upkeep, and the 3-minute day cycle with Morning → Build → Rush → Night phases and pause. End-of-day report with plain-words reasons. |
| **M5** | 12+ events, one per day with no repeats. Full 7-day run, final score, city rating, Play Again, early game over rules. Save/load and local best score. |
| **M6** | Sounds and mute, smooth day/night tint, touch (tap, long-press remove, pinch), tablet layout, balancing from 5 scripted sim runs, README. |

Each milestone ends with: run the game, run Vitest, fix failures, git commit, short "what you can play and what to try" note, and HANDOFF.md update.

## 5. Decisions I'm making by default (tell me if any should change)

1. **Scoring**: score = `Happiness×10 + Money/100 + Population×2 − TrafficPenalty`, with the weights in config. The rating is chosen from the dominant trait (e.g. high tech parks and money give "Startup Hub"; traffic above 75 gives "Traffic Nightmare"; high parks and happiness with low traffic gives "Peaceful Layout").
2. **Day budget**: "daily budget" is cash added each morning on top of yesterday's net income, so Money is a single pool.
3. **Jobs**: tech park gives 12 jobs and shops give 2. Houses hold 4 residents and apartments 12. A resident without a reachable job adds no tax and lowers happiness.
4. **Old buildings and trees** can be cleared for a fee (old building is dearer than tree). The lake is never buildable, but Lake cleanup is placed on a shore tile.
5. **Flooding** only matters on events and low-lying tiles near the lake. Parks and drains reduce it.
6. **Build placement** replaces nothing: you must remove first (keeps refunds simple).
7. **Pause**: allowed in Build and Rush; the clock never advances while a card or report is open.
8. **Currency display** uses ₹ with Indian digit grouping (₹1,25,000).

## 6. Risks I'll watch

- **Balance**: Money, Happiness and Traffic must really pull against each other. I'll build a headless runner (`tests/` helper) that plays scripted strategies (careful, greedy tech, park-spam, careless) so balancing is measured, not guessed.
- **Path recompute cost**: 576 tiles is tiny, but I'll still cache by `roadVersion`.
- **Touch gestures** conflicting with pan: one finger on a tile = tap/long-press; one finger drag past a threshold = pan; two fingers = pinch.

## 7. Questions (only ones that change the feel)

1. **Run length vs. pace**: a 3-minute day means about 21 minutes for a full run. Keep that, or offer a "Quick" mode (90 s/day) as a menu toggle? (Default: only 3-minute days; the number is in config either way.)
2. **Difficulty shape**: do you want the early days **generous** (easy to learn, tight by day 5) or **tight from day 1**? (Default: generous start, tightening.)
3. **Traffic when you've no roads to a job**: jobless residents are unhappy but not a game-ender. Is that right, or should unemployed residents move out and shrink the population?  (Default: they stay, unhappy.)
4. **Festival/real-Bangalore flavour**: I'll write event lines in a light, affectionate Indian-English voice (e.g. "Bengaluru traffic: ETA is a state of mind"). Anything you want avoided, or specific Bangalore places or jokes you want in?
5. **Project folder**: this is a fresh project. Should I build it in a folder of your choice (e.g. `~/City in a Week`) rather than this temporary session folder? I'll move there on your word.

## 8. Not doing

No backend, no external images or fonts, no game engine, no multiplayer, no account system.
