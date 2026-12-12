import { describe, expect, it } from 'vitest';
import { Citizens } from '../src/render/citizens';
import { Game } from '../src/sim/game';
import { CONFIG } from '../src/config';
import { TILE_COUNT, idx } from '../src/sim/grid';

/** A small town on one street: homes at one end, work at the other. */
function town(): Game {
  const game = new Game({ seed: 2024, pace: 'calm' });
  for (let i = 0; i < TILE_COUNT; i++) {
    game.tiles[i].terrain = 'grass';
    game.tiles[i].building = null;
    game.tiles[i].occupancy = 0;
  }
  game.money = 100_000;
  game.day = 2; // so the office is available
  for (let x = 4; x <= 16; x++) game.place(idx(x, 10), 'road');
  for (let x = 4; x <= 7; x++) {
    const i = idx(x, 9);
    game.place(i, 'house');
    game.tiles[i].occupancy = 5;
  }
  game.place(idx(15, 9), 'shop');
  game.place(idx(16, 9), 'office');
  game.place(idx(12, 11), 'park');
  game.touch();
  game.refreshMetrics();
  return game;
}

/** Run the clock and the people together, the way the main loop does. */
function runUntil(game: Game, citizens: Citizens, hour: number, cap = 40_000): void {
  let n = 0;
  while (game.hour < hour && game.isPlaying() && n < cap) {
    game.tick();
    citizens.sync(game);
    citizens.update(game, 1000 / CONFIG.ticksPerSecond);
    n++;
  }
}

describe('people keep a daily routine', () => {
  it('leaves home in the morning, works the day, and comes back', () => {
    const game = town();
    const citizens = new Citizens();
    game.advance(); // morning card -> build phase
    citizens.sync(game);

    expect(citizens.count).toBe(20);
    expect(citizens.census().home).toBe(20);

    // Mid-morning: people are on the road or already at their desks.
    runUntil(game, citizens, 9);
    const morning = citizens.census();
    expect(morning.home).toBeLessThan(20);

    // Mid-afternoon: the commute is over and the roads are quiet again.
    runUntil(game, citizens, 14);
    const afternoon = citizens.census();
    expect(afternoon.work).toBeGreaterThan(10);
    expect(afternoon.travelling).toBeLessThan(morning.travelling + 1);

    // Early evening: work has emptied and some people are out at the shops or the park.
    runUntil(game, citizens, 18.6);
    const evening = citizens.census();
    expect(evening.work).toBeLessThan(afternoon.work);
    expect(evening.errand + evening.travelling).toBeGreaterThan(0);

    // By the end of the night everyone is back indoors.
    runUntil(game, citizens, CONFIG.clock.rushEnd);
    for (let i = 0; i < 3000; i++) citizens.update(game, 16);
    const night = citizens.census();
    expect(night.work).toBe(0);
    expect(night.errand).toBe(0);
    expect(night.home).toBeGreaterThan(10);
  });

  it('stays put when no road reaches the work', () => {
    const game = town();
    const citizens = new Citizens();
    // Cut the street in half: nobody can get across.
    game.remove(idx(10, 10));
    game.refreshMetrics();
    game.advance();
    citizens.sync(game);
    runUntil(game, citizens, 12);
    expect(citizens.census().work).toBe(0);
  });
});
