import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Game } from '../src/sim/game';
import { generateMap, idx, TILE_COUNT } from '../src/sim/grid';

const fresh = () => new Game({ seed: 4242, pace: 'quick' });

/** Lay a small working city on whatever ground the seed gave us. */
function buildStarter(game: Game): void {
  for (let x = 2; x <= 10; x++) {
    const i = idx(x, 6);
    if (game.tiles[i].terrain !== 'water') game.place(i, 'road');
  }
  for (const [x, y, kind] of [
    [3, 5, 'house'],
    [4, 5, 'house'],
    [6, 5, 'shop'],
    [9, 5, 'office'],
  ] as const) {
    const i = idx(x, y);
    if (game.tiles[i].terrain !== 'water' && !game.tiles[i].building) game.place(i, kind);
  }
}

describe('map generation', () => {
  it('is the same for the same seed and different for another', () => {
    const a = generateMap(777).map((t) => t.terrain).join('');
    const b = generateMap(777).map((t) => t.terrain).join('');
    const c = generateMap(778).map((t) => t.terrain).join('');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(generateMap(777)).toHaveLength(TILE_COUNT);
  });

  it('leaves most of the map buildable', () => {
    const tiles = generateMap(31337);
    const grass = tiles.filter((t) => t.terrain === 'grass').length;
    expect(grass).toBeGreaterThan(TILE_COUNT * 0.5);
  });
});

describe('building rules', () => {
  it('charges money, then refunds half', () => {
    const game = fresh();
    const i = idx(3, 3);
    game.tiles[i].terrain = 'grass';
    const before = game.money;
    game.place(i, 'house');
    expect(game.money).toBe(before - 650);
    game.remove(i);
    expect(game.money).toBe(before - 650 + 325);
  });

  it('refuses water, occupied tiles and locked buildings', () => {
    const game = fresh();
    const water = game.tiles.findIndex((t) => t.terrain === 'water');
    expect(game.canPlace(water, 'road').ok).toBe(false);

    const i = idx(5, 5);
    game.tiles[i].terrain = 'grass';
    game.place(i, 'road');
    expect(game.canPlace(i, 'house').ok).toBe(false);

    const j = idx(6, 6);
    game.tiles[j].terrain = 'grass';
    expect(game.canPlace(j, 'metro').ok).toBe(false); // day 4 building on day 1
    expect(game.canPlace(j, 'metro').reason).toContain('day 4');
  });

  it('refuses a build the player cannot afford', () => {
    const game = fresh();
    game.money = 10;
    const i = idx(7, 7);
    game.tiles[i].terrain = 'grass';
    expect(game.canPlace(i, 'house').ok).toBe(false);
  });

  it('puts the first household in a new home straight away', () => {
    const game = fresh();
    const i = idx(8, 8);
    game.tiles[i].terrain = 'grass';
    game.place(i, 'house');
    expect(game.tiles[i].occupancy).toBe(1);
  });
});

describe('the day cycle', () => {
  it('runs morning, build, rush and night in order', () => {
    const game = fresh();
    expect(game.phase).toBe('morning');
    game.advance();
    expect(game.phase).toBe('build');
    for (let k = 0; k < game.buildTicks; k++) game.tick();
    expect(game.phase).toBe('rush');
    for (let k = 0; k < game.rushTicks; k++) game.tick();
    expect(game.phase).toBe('night');
    expect(game.report).not.toBeNull();
    game.advance();
    expect(game.day).toBe(2);
    expect(game.phase).toBe('morning');
  });

  it('does not run the clock while paused', () => {
    const game = fresh();
    game.advance();
    game.paused = true;
    for (let k = 0; k < 50; k++) game.tick();
    expect(game.dayTick).toBe(0);
  });

  it('pays a morning grant that shrinks as the week goes on', () => {
    expect(CONFIG.money.grants[1]).toBeGreaterThan(CONFIG.money.grants[CONFIG.days]);
  });

  it('writes a report people can read', () => {
    const game = fresh();
    buildStarter(game);
    runDay(game);
    const r = game.report!;
    expect(r.day).toBe(1);
    expect(r.net).toBe(r.grossIncome - r.upkeep);
    expect(r.moneyAfter).toBeCloseTo(r.moneyBefore + r.net, 5);
    expect(r.notes.every((n) => typeof n === 'string' && n.length > 0)).toBe(true);
  });

  it('ends the run after the last day', () => {
    const game = fresh();
    buildStarter(game);
    for (let d = 0; d < CONFIG.days; d++) {
      runDay(game);
      game.advance();
    }
    expect(game.phase).toBe('over');
    expect(game.endReason).toBe('finished');
    expect(game.score).toBeGreaterThan(0);
  });

  it('ends the run after two days in the red', () => {
    const game = fresh();
    game.mods = {}; // ignore whatever card the day drew
    game.money = -1;
    runDay(game);
    expect(game.redDays).toBe(1);
    game.advance();
    game.mods = {};
    game.money = -1;
    runDay(game);
    expect(game.phase).toBe('over');
    expect(game.endReason).toBe('bankrupt');
  });
});

describe('people moving in and out', () => {
  it('fills homes that have work and empties homes that do not', () => {
    const game = fresh();
    buildStarter(game);
    const homes = game.tiles.map((t, i) => (t.building === 'house' ? i : -1)).filter((i) => i >= 0);
    runDay(game);
    const served = homes.some((i) => game.tiles[i].occupancy > 1);
    expect(served).toBe(true);

    // A home far from any job loses people instead.
    const game2 = fresh();
    const i = idx(20, 20);
    game2.tiles[i].terrain = 'grass';
    game2.place(i, 'house');
    game2.tiles[i].occupancy = 4;
    runDay(game2);
    expect(game2.tiles[i].occupancy).toBeLessThan(4);
  });
});

describe('determinism', () => {
  it('two runs with the same seed and the same moves end up identical', () => {
    const run = () => {
      const g = new Game({ seed: 99, pace: 'quick' });
      buildStarter(g);
      for (let d = 0; d < 3; d++) {
        runDay(g);
        g.advance();
      }
      return {
        money: g.money,
        happiness: g.happiness,
        traffic: g.traffic,
        pop: g.metrics.population,
        score: g.score,
      };
    };
    expect(run()).toEqual(run());
  });
});

/** Play one whole day of ticks. */
function runDay(game: Game): void {
  if (game.phase === 'morning') game.advance();
  let guard = 0;
  while (game.phase !== 'night' && game.phase !== 'over' && guard++ < 100000) game.tick();
}
