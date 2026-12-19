import { BUILDINGS, CONFIG, ticksPerDay, type BuildingKind, type Pace } from '../config';
import { TILE_COUNT, cityName, generateMap, idx, tx, ty } from './grid';
import { accessRoads } from './pathfinding';
import { computeMetrics } from './metrics';
import { computeFinance, placeCost, refundFor, type EconomyMods } from './economy';
import { happinessTarget, settleHappiness } from './happiness';
import { applyEvent, pickEvent } from './events';
import { writeDiary } from './diary';
import { EVENTS } from '../data/events';
import { Rng } from './rng';

/** One tile, flattened: terrain, building, occupancy, day built. */
export type TileSave = [Tile['terrain'], string, number, number];

export interface SaveData {
  v: 1;
  seed: number;
  pace: Pace;
  day: number;
  dayTick: number;
  phase: Phase;
  money: number;
  happiness: number;
  redDays: number;
  usedEvents: string[];
  eventId: string | null;
  tiles: TileSave[];
  /** Sandbox run: free building, no grants, no way to lose. Absent in old saves. */
  creative?: boolean;
}
import type { CityMetrics, DayReport, Phase, Tile } from './types';

export interface GameOptions {
  seed: number;
  pace: Pace;
  /**
   * Sandbox: the treasury stops being a constraint, every building is
   * available from the first morning, and the week never runs out. Nothing
   * else changes — people still need roads, jobs and shops, and traffic still
   * jams, so the city can still be a bad one.
   */
  creative?: boolean;
}

export interface PlaceCheck {
  ok: boolean;
  cost: number;
  reason?: string;
}

/** Why a run ended. */
export type EndReason = 'finished' | 'bankrupt' | 'misery';

export class Game {
  readonly seed: number;
  readonly pace: Pace;
  readonly name: string;
  readonly creative: boolean;

  tiles: Tile[];
  day = 1;
  /** Ticks elapsed inside the current day's timed phases. */
  dayTick = 0;
  phase: Phase = 'morning';
  paused = false;

  money: number;
  happiness: number;
  traffic = 0;
  redDays = 0;

  metrics: CityMetrics;
  report: DayReport | null = null;
  endReason: EndReason | null = null;
  /** Last night's two lines from the city diary. */
  diary = '';

  /** Today's event and everything it changes. */
  mods: EconomyMods = {};
  eventTitle: string | null = null;
  eventLine: string | null = null;
  eventId: string | null = null;
  /** Road tiles closed for the day. */
  blocked = new Set<number>();
  tripsMult = 1;
  happinessDelta = 0;
  extraMoveIn = 0;
  private usedEvents = new Set<string>();
  private eventRng: Rng;

  /** Bumped whenever the map changes, so the renderer can refresh caches. */
  version = 0;
  private dirty = true;

  constructor(opts: GameOptions) {
    this.seed = opts.seed;
    this.pace = opts.pace;
    this.creative = opts.creative ?? false;
    this.name = cityName(opts.seed);
    this.tiles = generateMap(opts.seed);
    this.money = CONFIG.money.start;
    this.happiness = CONFIG.happiness.start;
    this.metrics = computeMetrics(this.tiles);
    this.eventRng = new Rng(opts.seed ^ 0x5bf03635);
    this.rollEvent();
    this.applyGrant();
  }

  /** Draw the day's card and apply its effects. One card per day, no repeats. */
  private rollEvent(): void {
    const def = pickEvent(this.eventRng, this.day, this.usedEvents);
    this.usedEvents.add(def.id);
    const fx = applyEvent(def, this.tiles, this.eventRng);
    this.eventId = def.id;
    this.eventTitle = def.title;
    this.eventLine = def.line;
    this.mods = fx.mods;
    this.blocked = fx.blocked;
    this.tripsMult = fx.tripsMult;
    this.happinessDelta = fx.happinessDelta;
    this.extraMoveIn = fx.extraMoveIn;
    this.touch();
  }

  // ---------------------------------------------------------------- building

  canPlace(i: number, kind: BuildingKind): PlaceCheck {
    const tile = this.tiles[i];
    const def = BUILDINGS[kind];
    const cost = placeCost(tile, kind);

    if (!this.creative && def.unlockDay > this.day) {
      return { ok: false, cost, reason: `Unlocks on day ${def.unlockDay}` };
    }
    if (tile.building) return { ok: false, cost, reason: 'Something is already here' };
    if (tile.terrain === 'water') return { ok: false, cost, reason: 'You cannot build on water' };
    if (def.needsWater && !this.touchesWater(i)) {
      return { ok: false, cost, reason: 'Must sit on the shoreline' };
    }
    if (!this.creative && cost > this.money) return { ok: false, cost, reason: 'Not enough money' };
    return { ok: true, cost };
  }

  place(i: number, kind: BuildingKind): boolean {
    const check = this.canPlace(i, kind);
    if (!check.ok) return false;
    const tile = this.tiles[i];
    if (!this.creative) this.money -= check.cost;
    if (tile.terrain === 'tree' || tile.terrain === 'ruin') tile.terrain = 'grass';
    tile.building = kind;
    tile.builtOnDay = this.day;
    // A new home gets its first household straight away, so it starts commuting.
    tile.occupancy = BUILDINGS[kind].residents ? 1 : 0;
    this.touch();
    return true;
  }

  canRemove(i: number): boolean {
    return this.tiles[i].building !== null;
  }

  remove(i: number): number | null {
    const tile = this.tiles[i];
    if (!tile.building) return null;
    const refund = this.creative ? 0 : refundFor(tile.building);
    tile.building = null;
    tile.occupancy = 0;
    this.money += refund;
    this.touch();
    return refund;
  }

  private touchesWater(i: number): boolean {
    const x = tx(i);
    const y = ty(i);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= CONFIG.grid.w || ny >= CONFIG.grid.h) continue;
      if (this.tiles[idx(nx, ny)].terrain === 'water') return true;
    }
    return false;
  }

  /** Mark the city changed; metrics are recomputed on the next tick. */
  touch(): void {
    this.dirty = true;
    this.version++;
  }

  hasRoadAccess(i: number): boolean {
    return accessRoads(this.tiles, i).length > 0;
  }

  // ------------------------------------------------------------------- clock

  get ticksThisDay(): number {
    return ticksPerDay(this.pace);
  }

  get buildTicks(): number {
    return Math.round(this.ticksThisDay * CONFIG.phaseShare.build);
  }

  get rushTicks(): number {
    return this.ticksThisDay - this.buildTicks;
  }

  /** True while the day's clock is running. */
  isPlaying(): boolean {
    return this.phase === 'build' || this.phase === 'rush';
  }

  /** True once the run is over, however it ended. */
  isOver(): boolean {
    return this.phase === 'over';
  }

  /**
   * The in-game wall clock, in hours. The build phase runs from dawn to late
   * afternoon and rush hour from there to night, so routines, light and sound
   * can all read one number.
   */
  get hour(): number {
    const c = CONFIG.clock;
    switch (this.phase) {
      case 'morning':
        return c.dawn;
      case 'build':
        return c.dawn + (c.buildEnd - c.dawn) * this.phaseProgress;
      case 'rush':
        return c.buildEnd + (c.rushEnd - c.buildEnd) * this.phaseProgress;
      default:
        return c.rushEnd;
    }
  }

  /** 0-1 progress through the current timed phase. */
  get phaseProgress(): number {
    if (this.phase === 'build') return this.dayTick / this.buildTicks;
    if (this.phase === 'rush') return (this.dayTick - this.buildTicks) / this.rushTicks;
    return 0;
  }

  /** Seconds left in the timed part of the day. */
  get secondsLeft(): number {
    return Math.max(0, (this.ticksThisDay - this.dayTick) / CONFIG.ticksPerSecond);
  }

  /** One sim step. Morning and night wait for the player, so they do not advance. */
  tick(): void {
    if (this.dirty) {
      this.refreshMetrics();
    }
    if (this.phase === 'morning' || this.phase === 'night' || this.phase === 'over') return;
    if (this.paused) return;

    this.dayTick++;
    if (this.phase === 'build' && this.dayTick >= this.buildTicks) {
      this.phase = 'rush';
    } else if (this.phase === 'rush' && this.dayTick >= this.ticksThisDay) {
      this.resolveDay();
    }
  }

  /** Dismiss the morning card or the night report. */
  advance(): void {
    if (this.phase === 'morning') {
      this.phase = 'build';
    } else if (this.phase === 'night') {
      if (this.day >= CONFIG.days && !this.creative) {
        this.phase = 'over';
        this.endReason = 'finished';
      } else {
        this.day++;
        this.dayTick = 0;
        this.phase = 'morning';
        this.report = null;
        this.clearDailyEffects();
        this.rollEvent();
        this.applyGrant();
      }
    }
  }

  private applyGrant(): void {
    if (this.creative) {
      this.lastGrant = 0;
      return;
    }
    const grant = CONFIG.money.grants[this.day] ?? CONFIG.money.grants[CONFIG.money.grants.length - 1];
    this.money += grant;
    this.lastGrant = grant;
  }

  lastGrant = 0;

  private clearDailyEffects(): void {
    this.mods = {};
    this.eventTitle = null;
    this.eventLine = null;
    this.eventId = null;
    this.blocked.clear();
    this.tripsMult = 1;
    this.happinessDelta = 0;
    this.extraMoveIn = 0;
    for (const t of this.tiles) t.flooded = false;
    this.touch();
  }

  refreshMetrics(): void {
    this.metrics = computeMetrics(this.tiles, this.blocked, this.tripsMult);
    this.traffic = this.metrics.traffic;
    this.employedAt.clear();
    for (const c of this.metrics.commutes) {
      this.employedAt.set(c.home, (this.employedAt.get(c.home) ?? 0) + c.workers);
    }
    this.dirty = false;
  }

  /** Residents of each home who found work. Homes short of work show it before anyone leaves. */
  readonly employedAt = new Map<number, number>();

  /** How many people living here have no job to go to. */
  joblessAt(i: number): number {
    return Math.max(0, this.tiles[i].occupancy - (this.employedAt.get(i) ?? 0));
  }

  // ------------------------------------------------------------- end of day

  private resolveDay(): void {
    this.refreshMetrics();
    const m = this.metrics;
    const moneyBefore = this.money;
    const happinessBefore = this.happiness;
    const populationBefore = m.population;
    const trafficBefore = this.traffic;

    const finance = computeFinance(this.tiles, m, this.mods, this.baseCostToday);
    // Creative still works the ledger out — it is worth reading — but the
    // treasury does not move, so a loss-making city is a choice, not a loss.
    if (!this.creative) this.money += finance.net;

    const base = happinessTarget(m).target;
    const target = Math.max(0, Math.min(100, base + this.happinessDelta));
    this.happiness = settleHappiness(this.happiness, target);

    const { movedIn, movedOut } = this.movePeople(m);
    this.refreshMetrics();

    const notes = this.buildNotes(m, finance, movedIn, movedOut, target, happinessBefore);
    this.diary = writeDiary(
      {
        day: this.day,
        population: this.metrics.population,
        movedIn,
        movedOut,
        employed: m.employed,
        jobless: m.jobless,
        jobs: m.jobs,
        traffic: this.metrics.traffic,
        happiness: this.happiness,
        happinessBefore,
        shopCovered: m.shopCovered,
        parkCovered: m.parkCovered,
        homeCount: m.homeCount,
        jammed: m.jammedTiles.length,
        eventTitle: this.eventTitle,
        net: finance.net,
      },
      this.eventRng,
    );

    this.report = {
      day: this.day,
      eventTitle: this.eventTitle,
      income: finance.income,
      grossIncome: finance.grossIncome,
      buildingUpkeep: finance.buildingUpkeep,
      baseCost: finance.baseCost,
      upkeep: finance.upkeep,
      net: finance.net,
      moneyBefore,
      moneyAfter: this.money,
      happinessBefore,
      happinessAfter: this.happiness,
      trafficBefore,
      trafficAfter: this.metrics.traffic,
      populationBefore,
      populationAfter: this.metrics.population,
      movedIn,
      movedOut,
      notes,
      diary: this.diary,
    };

    this.redDays = !this.creative && this.money < 0 ? this.redDays + 1 : 0;
    this.phase = 'night';

    if (this.creative) return;

    if (this.redDays >= CONFIG.endRules.bankruptDays) {
      this.phase = 'over';
      this.endReason = 'bankrupt';
    } else if (this.happiness <= CONFIG.endRules.happinessFloor) {
      this.phase = 'over';
      this.endReason = 'misery';
    }
  }

  /**
   * People move toward homes that have work and shops, and away from homes
   * whose residents cannot reach a job.
   */
  private movePeople(m: CityMetrics): { movedIn: number; movedOut: number } {
    const employedAtHome = new Map<number, number>();
    for (const c of m.commutes) {
      employedAtHome.set(c.home, (employedAtHome.get(c.home) ?? 0) + c.workers);
    }
    const byDay = CONFIG.population.moveInByDay;
    const arrivals = byDay[this.day] ?? byDay[byDay.length - 1];
    // Nobody moves into a house with no road to it. Without this, such a home
    // empties out (its people cannot reach work), and the moment it is empty
    // it has no jobless residents either — so it looks fine and fills up
    // again. That flicker was people moving into a house they cannot drive to.
    //
    // m.stranded cannot answer this: assignJobs only looks at homes that have
    // someone living in them, so a home that has just emptied is missing from
    // it. Ask the map directly instead — it is four neighbours.
    // Today's roadworks are not consulted: a street closed for one day should
    // not stop someone moving in.

    let movedIn = 0;
    let movedOut = 0;
    for (let i = 0; i < TILE_COUNT; i++) {
      const kind = this.tiles[i].building;
      if (!kind) continue;
      const max = BUILDINGS[kind].residents;
      if (!max) continue;
      const tile = this.tiles[i];
      const employed = employedAtHome.get(i) ?? 0;
      const jobless = tile.occupancy - employed;

      if (jobless > 0 && CONFIG.population.joblessShrinks) {
        const out = Math.min(tile.occupancy, CONFIG.population.moveOutPerDay, jobless);
        tile.occupancy -= out;
        movedOut += out;
      } else if (tile.occupancy < max && this.hasRoadAccess(i)) {
        // Bigger homes take bigger households, or a tower would take the whole
        // week to fill and density would never be worth its price.
        const forThisHome = Math.ceil((arrivals * max) / 6);
        const inflow = Math.min(max - tile.occupancy, forThisHome + this.extraMoveIn);
        tile.occupancy += inflow;
        movedIn += inflow;
      }
    }
    this.touch();
    return { movedIn, movedOut };
  }

  /** Plain-words reasons, all derived from the day's own numbers. */
  private buildNotes(
    m: CityMetrics,
    finance: { grossIncome: number; upkeep: number; net: number },
    movedIn: number,
    movedOut: number,
    target: number,
    happinessBefore: number,
  ): string[] {
    const notes: string[] = [];

    if (m.jammedTiles.length > 0) {
      const worst = m.jammedTiles.reduce((a, b) => (m.load[a] >= m.load[b] ? a : b));
      const sources = new Set<string>();
      let count = 0;
      for (const c of m.commutes) {
        if (!c.path.includes(worst)) continue;
        count++;
        const kind = this.tiles[c.job].building;
        if (kind) sources.add(BUILDINGS[kind].label);
      }
      notes.push(
        `${m.jammedTiles.length} road tile${m.jammedTiles.length === 1 ? '' : 's'} jammed. The worst one carries ${count} commute${count === 1 ? '' : 's'} to ${[...sources].join(' and ') || 'nowhere'} — give them another route.`,
      );
    }

    if (movedOut > 0) {
      notes.push(`${movedOut} resident${movedOut === 1 ? '' : 's'} moved out: no job they could reach from home.`);
    }
    if (movedIn > 0 && movedOut === 0) {
      notes.push(`${movedIn} new resident${movedIn === 1 ? '' : 's'} moved in. Homes with work and a shop nearby fill up fastest.`);
    }
    if (m.stranded.length > 0) {
      notes.push(`${m.stranded.length} building${m.stranded.length === 1 ? ' has' : 's have'} no road touching them, so nobody can get in or out.`);
    }
    if (m.homeCount > 0 && m.shopCovered / m.homeCount < 0.5) {
      notes.push('Over half your homes have no shop within 3 tiles. Happiness is paying for it.');
    }
    if (finance.upkeep > finance.grossIncome * 0.7 && finance.grossIncome > 0) {
      notes.push(`Upkeep is eating ${Math.round((finance.upkeep / finance.grossIncome) * 100)}% of your income.`);
    }
    if (finance.net < 0) {
      notes.push('You spent more than you earned today. Two days in the red ends the run.');
    }
    if (m.jobs > 0 && m.employed < m.jobs * 0.5) {
      notes.push(`${m.jobs - m.employed} jobs sat empty. Workplaces only pay tax when workers can reach them.`);
    }
    if (target > happinessBefore + 4) {
      notes.push('The city is settling in: happiness is trending up.');
    }
    return notes;
  }

  // ------------------------------------------------------------- save / load

  /** A compact snapshot of the run, small enough for localStorage. */
  toSave(): SaveData {
    return {
      v: 1,
      seed: this.seed,
      pace: this.pace,
      day: this.day,
      dayTick: this.dayTick,
      phase: this.phase === 'over' ? 'over' : this.phase,
      money: this.money,
      happiness: this.happiness,
      redDays: this.redDays,
      usedEvents: [...this.usedEvents],
      eventId: this.eventId,
      creative: this.creative,
      tiles: this.tiles.map((t) => [t.terrain, t.building ?? '', t.occupancy, t.builtOnDay] as TileSave),
    };
  }

  static fromSave(data: SaveData): Game {
    const game = new Game({ seed: data.seed, pace: data.pace, creative: data.creative ?? false });
    game.day = data.day;
    game.dayTick = data.dayTick;
    game.phase = data.phase;
    game.money = data.money;
    game.happiness = data.happiness;
    game.redDays = data.redDays;
    game.usedEvents = new Set(data.usedEvents);
    data.tiles.forEach(([terrain, building, occupancy, builtOnDay], i) => {
      const t = game.tiles[i];
      t.terrain = terrain;
      t.building = building === '' ? null : (building as BuildingKind);
      t.occupancy = occupancy;
      t.builtOnDay = builtOnDay;
    });
    // Replay the day's card so its effects match what the player was looking at.
    const def = EVENTS.find((e) => e.id === data.eventId);
    if (def) {
      const fx = applyEvent(def, game.tiles, game.eventRng);
      game.eventId = def.id;
      game.eventTitle = def.title;
      game.eventLine = def.line;
      game.mods = fx.mods;
      game.blocked = fx.blocked;
      game.tripsMult = fx.tripsMult;
      game.happinessDelta = fx.happinessDelta;
      game.extraMoveIn = fx.extraMoveIn;
    }
    game.touch();
    game.refreshMetrics();
    return game;
  }

  // ------------------------------------------------------------------ score

  /** Today's city services bill. */
  get baseCostToday(): number {
    const costs = CONFIG.money.baseCost;
    return costs[this.day] ?? costs[costs.length - 1];
  }

  get score(): number {
    const s = CONFIG.score;
    const mood = s.happinessFloorShare + (s.happinessSwing * this.happiness) / 100;
    const base =
      this.metrics.population * mood * s.perResident +
      Math.max(0, this.money) * s.money -
      (this.traffic / 100) ** 2 * s.trafficPenalty;
    const survived = this.endReason === 'finished' ? s.survival : 0;
    return Math.max(0, Math.round(base + survived));
  }
}
