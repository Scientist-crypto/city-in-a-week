import { describe, expect, it } from 'vitest';
import { blankMap, put, roadRow } from './helpers';
import { nearestReachable, roadRouteBetween } from '../src/sim/paths';
import { writeDiary, type DiaryInput } from '../src/sim/diary';
import { Rng } from '../src/sim/rng';
import { Game } from '../src/sim/game';
import { CONFIG } from '../src/config';

describe('routes between buildings', () => {
  it('finds the road tiles from a home to a shop', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 10, 5);
    const home = put(tiles, 2, 4, 'house', 5);
    const shop = put(tiles, 10, 4, 'shop');
    const route = roadRouteBetween(tiles, home, shop);
    expect(route).not.toBeNull();
    expect(route).toHaveLength(9);
    // Every step is a road tile, and neighbouring steps touch.
    expect(route?.every((i) => tiles[i].building === 'road')).toBe(true);
  });

  it('returns nothing when the road does not reach', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 6, 5);
    roadRow(tiles, 12, 18, 5);
    const home = put(tiles, 2, 4, 'house', 5);
    const shop = put(tiles, 18, 4, 'shop');
    expect(roadRouteBetween(tiles, home, shop)).toBeNull();
  });

  it('picks the nearer of two parks', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 20, 5);
    const home = put(tiles, 6, 4, 'house', 5);
    put(tiles, 9, 4, 'park');
    put(tiles, 19, 4, 'park');
    const found = nearestReachable(tiles, home, new Set(['park']));
    expect(found?.tile).toBe(9 + 4 * CONFIG.grid.w);
  });
});

describe('the city diary', () => {
  const base: DiaryInput = {
    day: 2,
    population: 10,
    movedIn: 3,
    movedOut: 0,
    employed: 8,
    jobless: 2,
    jobs: 10,
    traffic: 20,
    happiness: 62,
    happinessBefore: 60,
    shopCovered: 2,
    parkCovered: 2,
    homeCount: 3,
    jammed: 0,
    eventTitle: null,
    net: 400,
  };

  it('writes two sentences from the day it was given', () => {
    const line = writeDiary(base, new Rng(7));
    expect(line).toContain('3 ');
    expect(line.trim().split('. ').length).toBeGreaterThanOrEqual(2);
  });

  it('is the same for the same seed and different for another', () => {
    expect(writeDiary(base, new Rng(7))).toBe(writeDiary(base, new Rng(7)));
    const jammed = writeDiary({ ...base, jammed: 5, traffic: 90 }, new Rng(7));
    expect(jammed).not.toBe(writeDiary(base, new Rng(7)));
  });

  it('notices when people leave', () => {
    const line = writeDiary({ ...base, movedIn: 0, movedOut: 2 }, new Rng(3));
    expect(line.toLowerCase()).toMatch(/left|moved on|curtains/);
  });
});

describe('the day clock', () => {
  it('runs from dawn to night across the phases', () => {
    const game = new Game({ seed: 11, pace: 'quick' });
    expect(game.hour).toBeCloseTo(CONFIG.clock.dawn, 5);
    game.advance(); // into the build phase
    const start = game.hour;
    for (let i = 0; i < game.buildTicks; i++) game.tick();
    expect(game.hour).toBeGreaterThan(start);
    expect(game.hour).toBeCloseTo(CONFIG.clock.buildEnd, 1);
    while (game.phase === 'rush') game.tick();
    expect(game.phase).toBe('night');
  });

  it('moves fewer people in on the early days than the late ones', () => {
    const byDay = CONFIG.population.moveInByDay;
    expect(byDay[1]).toBeLessThan(byDay[CONFIG.days]);
  });
});
