import { BUILDINGS, CONFIG, ticksPerDay, type BuildingKind, type Pace } from '../config';
import { TILE_COUNT, cityName, generateMap, idx, tx, ty } from './grid';
import { accessRoads } from './pathfinding';
import { computeMetrics } from './metrics';
import { computeFinance, placeCost, refundFor, type EconomyMods } from './economy';
import { happinessTarget, settleHappiness } from './happiness';
import type { CityMetrics, DayReport, Phase, Tile } from './types';

export interface GameOptions {
  seed: number;
  pace: Pace;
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

  /** Today's event effects (set by the event system in M5). */
  mods: EconomyMods = {};
  eventTitle: string | null = null;
  eventLine: string | null = null;
  /** Road tiles closed for the day. */
  blocked = new Set<number>();

  /** Bumped whenever the map changes, so the renderer can refresh caches. */
  version = 0;
  private dirty = true;

  constructor(opts: GameOptions) {
    this.seed = opts.seed;
    this.pace = opts.pace;
    this.name = cityName(opts.seed);
    this.tiles = generateMap(opts.seed);
    this.money = CONFIG.money.start;
    this.happiness = CONFIG.happiness.start;
    this.metrics = computeMetrics(this.tiles);
    this.applyGrant();
  }

  // ---------------------------------------------------------------- building

  canPlace(i: number, kind: BuildingKind): PlaceCheck {
    const tile = this.tiles[i];
    const def = BUILDINGS[kind];
    const cost = placeCost(tile, kind);

    if (def.unlockDay > this.day) return { ok: false, cost, reason: `Unlocks on day ${def.unlockDay}` };
    if (tile.building) return { ok: false, cost, reason: 'Something is already here' };
    if (tile.terrain === 'water') return { ok: false, cost, reason: 'You cannot build on water' };
    if (def.needsWater && !this.touchesWater(i)) {
      return { ok: false, cost, reason: 'Must sit on the shoreline' };
    }
    if (cost > this.money) return { ok: false, cost, reason: 'Not enough money' };
    return { ok: true, cost };
  }

  place(i: number, kind: BuildingKind): boolean {
    const check = this.canPlace(i, kind);
    if (!check.ok) return false;
    const tile = this.tiles[i];
    this.money -= check.cost;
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
    const refund = refundFor(tile.building);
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
      if (this.day >= CONFIG.days) {
        this.phase = 'over';
        this.endReason = 'finished';
      } else {
        this.day++;
        this.dayTick = 0;
        this.phase = 'morning';
        this.report = null;
        this.clearDailyEffects();
        this.applyGrant();
      }
    }
  }

  private applyGrant(): void {
    const grant = CONFIG.money.grants[this.day] ?? CONFIG.money.grants[CONFIG.money.grants.length - 1];
    this.money += grant;
    this.lastGrant = grant;
  }

  lastGrant = 0;

  private clearDailyEffects(): void {
    this.mods = {};
    this.eventTitle = null;
    this.eventLine = null;
    this.blocked.clear();
    for (const t of this.tiles) t.flooded = false;
    this.touch();
  }

  refreshMetrics(): void {
    this.metrics = computeMetrics(this.tiles, this.blocked);
    this.traffic = this.metrics.traffic;
    this.dirty = false;
  }

  // ------------------------------------------------------------- end of day

  private resolveDay(): void {
    this.refreshMetrics();
    const m = this.metrics;
    const moneyBefore = this.money;
    const happinessBefore = this.happiness;
    const populationBefore = m.population;
    const trafficBefore = this.traffic;

    const finance = computeFinance(this.tiles, m, this.mods);
    this.money += finance.net;

    const { target } = happinessTarget(m);
    this.happiness = settleHappiness(this.happiness, target);

    const { movedIn, movedOut } = this.movePeople(m);
    this.refreshMetrics();

    const notes = this.buildNotes(m, finance, movedIn, movedOut, target, happinessBefore);

    this.report = {
      day: this.day,
      eventTitle: this.eventTitle,
      income: finance.income,
      grossIncome: finance.grossIncome,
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
    };

    this.redDays = this.money < 0 ? this.redDays + 1 : 0;
    this.phase = 'night';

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
      } else if (tile.occupancy < max) {
        const inflow = Math.min(max - tile.occupancy, CONFIG.population.moveInPerDay);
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

  // ------------------------------------------------------------------ score

  get score(): number {
    const s = CONFIG.score;
    const base =
      (this.happiness / 100) * s.happiness * 10 +
      this.metrics.population * s.population +
      Math.max(0, this.money) * s.money -
      (this.traffic / 100) * s.trafficPenalty * 10;
    const survived = this.endReason === 'finished' ? s.survival : 0;
    return Math.max(0, Math.round(base + survived));
  }
}
