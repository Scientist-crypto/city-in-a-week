import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { idx } from '../src/sim/grid';

/** Run one whole day, ending on the night report. */
function runDay(game: Game): void {
  if (game.phase === 'morning') game.advance();
  for (let k = 0; k < 20000 && game.phase !== 'night'; k++) game.tick();
}

/** Finish the night and the next morning card, so the next day can be run. */
function nextDay(game: Game): void {
  game.advance();
  if (game.phase === 'morning') game.advance();
}

/**
 * A street with a gap in it: houses on the right have no road touching them.
 * Creative mode only so the run can go past day seven and the budget cannot
 * end it early — the rule under test is not a creative-mode rule.
 */
function splitStreet(): Game {
  const game = new Game({ seed: 4242, pace: 'quick', creative: true });
  for (let x = 2; x <= 10; x++) game.place(idx(x, 12), 'road');
  for (let x = 2; x <= 10; x += 2) {
    game.place(idx(x, 11), 'house');
    game.place(idx(x, 13), x % 4 === 0 ? 'shop' : 'office');
  }
  // Two houses off on their own, with no road and no way to reach one.
  game.place(idx(18, 11), 'house');
  game.place(idx(20, 11), 'house');
  return game;
}

describe('people only move in where they can get out', () => {
  it('leaves a house with no road empty', () => {
    const game = splitStreet();
    const roadless = [idx(18, 11), idx(20, 11)];

    for (let d = 0; d < 10; d++) {
      runDay(game);
      nextDay(game);
    }

    for (const i of roadless) {
      expect(game.tiles[i].occupancy).toBe(0);
    }
  });

  it('settles instead of cycling once the city is full', () => {
    const game = splitStreet();
    const pops: number[] = [];
    for (let d = 0; d < 12; d++) {
      runDay(game);
      pops.push(game.metrics.population);
      nextDay(game);
    }

    // The back half of the run must be flat. Before the fix this sawtoothed
    // between 25 and 37 for ever: roadless homes shed their jobless people,
    // then looked empty-and-fine and filled straight back up.
    const tail = pops.slice(6);
    expect(Math.max(...tail) - Math.min(...tail)).toBe(0);
    expect(tail[tail.length - 1]).toBeGreaterThan(0);
  });

  it('still fills a house that does have a road', () => {
    const game = splitStreet();
    for (let d = 0; d < 6; d++) {
      runDay(game);
      nextDay(game);
    }
    expect(game.tiles[idx(2, 11)].occupancy).toBeGreaterThan(0);
    expect(game.metrics.population).toBeGreaterThan(0);
  });

  it('lets a house fill once a road reaches it', () => {
    const game = splitStreet();
    for (let d = 0; d < 4; d++) {
      runDay(game);
      nextDay(game);
    }
    expect(game.tiles[idx(18, 11)].occupancy).toBe(0);

    // Connect it to the working street, going round the water on row 10,
    // and people should arrive. (Row 12 is a lake past x=11.)
    expect(game.place(idx(11, 12), 'road')).toBe(true);
    expect(game.place(idx(11, 11), 'road')).toBe(true);
    for (let x = 11; x <= 18; x++) {
      expect(game.place(idx(x, 10), 'road')).toBe(true);
    }
    expect(game.hasRoadAccess(idx(18, 11))).toBe(true);
    for (let d = 0; d < 4; d++) {
      runDay(game);
      nextDay(game);
    }
    expect(game.tiles[idx(18, 11)].occupancy).toBeGreaterThan(0);
  });
});
