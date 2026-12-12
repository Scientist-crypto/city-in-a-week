import { describe, expect, it } from 'vitest';
import { Citizens } from '../src/render/citizens';
import { Game } from '../src/sim/game';
import { CONFIG } from '../src/config';
import { TILE_COUNT, idx } from '../src/sim/grid';

/** A full grid city, built block by block, with every home full. */
function gridCity(seed = 909): Game {
  const game = new Game({ seed, pace: 'calm' });
  for (let i = 0; i < TILE_COUNT; i++) {
    game.tiles[i].terrain = 'grass';
    game.tiles[i].building = null;
    game.tiles[i].occupancy = 0;
  }
  game.money = 1_000_000;
  game.day = 4; // everything unlocked
  for (let y = 3; y <= 21; y += 3) for (let x = 2; x <= 21; x++) game.place(idx(x, y), 'road');
  for (let x = 4; x <= 20; x += 4) for (let y = 3; y <= 21; y++) game.place(idx(x, y), 'road');
  let n = 0;
  for (let y = 3; y <= 21; y++) {
    for (let x = 2; x <= 21; x++) {
      const i = idx(x, y);
      if (game.tiles[i].building) continue;
      n++;
      game.place(i, n % 6 === 0 ? 'office' : n % 7 === 0 ? 'shop' : n % 13 === 0 ? 'park' : 'house');
    }
  }
  for (const t of game.tiles) if (t.building === 'house') t.occupancy = 5;
  game.touch();
  game.refreshMetrics();
  return game;
}

describe('traffic always flows', () => {
  it('never leaves anyone standing still through a whole day', () => {
    const game = gridCity();
    const citizens = new Citizens();
    game.advance(); // out of the morning card
    citizens.sync(game);
    expect(citizens.count).toBeGreaterThan(150);

    let worst = 0;
    let busiest = 0;
    while (game.isPlaying()) {
      game.tick();
      citizens.sync(game);
      citizens.update(game, 1000 / CONFIG.ticksPerSecond);
      worst = Math.max(worst, citizens.longestStill());
      busiest = Math.max(busiest, citizens.outside);
    }

    // Plenty of traffic, and a queue that always clears. Before the fix for
    // crossing cars braking for each other, this reached over a minute.
    expect(busiest).toBeGreaterThan(40);
    expect(worst).toBeLessThan(2500);
  });

  it('gets everyone off the road once the day is over', () => {
    const game = gridCity(4242);
    const citizens = new Citizens();
    game.advance();
    citizens.sync(game);
    while (game.isPlaying()) {
      game.tick();
      citizens.sync(game);
      citizens.update(game, 1000 / CONFIG.ticksPerSecond);
    }
    // Night: the clock has stopped, so everyone still out should arrive.
    for (let i = 0; i < 4000; i++) citizens.update(game, 50);
    const census = citizens.census();
    expect(census.travelling).toBe(0);
    expect(census.home).toBeGreaterThan(citizens.count * 0.7);
  });

  it('clears a crossroads where two streams meet', () => {
    const game = new Game({ seed: 77, pace: 'calm' });
    for (let i = 0; i < TILE_COUNT; i++) {
      game.tiles[i].terrain = 'grass';
      game.tiles[i].building = null;
      game.tiles[i].occupancy = 0;
    }
    game.money = 1_000_000;
    game.day = 4;
    // One crossroads, homes on two arms and work on the other two.
    for (let x = 4; x <= 20; x++) game.place(idx(x, 12), 'road');
    for (let y = 4; y <= 20; y++) game.place(idx(12, y), 'road');
    for (let y = 5; y <= 10; y++) {
      game.place(idx(11, y), 'apartment');
      game.tiles[idx(11, y)].occupancy = 16;
    }
    for (let x = 5; x <= 10; x++) {
      game.place(idx(x, 11), 'apartment');
      game.tiles[idx(x, 11)].occupancy = 16;
    }
    for (let y = 14; y <= 19; y++) game.place(idx(13, y), 'office');
    for (let x = 14; x <= 19; x++) game.place(idx(x, 13), 'office');
    game.touch();
    game.refreshMetrics();
    game.advance();

    const citizens = new Citizens();
    citizens.sync(game);
    let worst = 0;
    let atWork = 0;
    while (game.isPlaying()) {
      game.tick();
      citizens.sync(game);
      citizens.update(game, 1000 / CONFIG.ticksPerSecond);
      worst = Math.max(worst, citizens.longestStill());
      atWork = Math.max(atWork, citizens.census().work);
    }
    // Both streams got through the junction: plenty of them reached a desk.
    expect(atWork).toBeGreaterThan(50);
    expect(worst).toBeLessThan(2500);
  });
});
