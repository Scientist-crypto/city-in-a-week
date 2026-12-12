import { describe, expect, it } from 'vitest';
import { EVENTS } from '../src/data/events';
import { applyEvent, isDrained, pickEvent } from '../src/sim/events';
import { computeFinance } from '../src/sim/economy';
import { computeMetrics } from '../src/sim/metrics';
import { Rng } from '../src/sim/rng';
import { Game } from '../src/sim/game';
import { idx } from '../src/sim/grid';
import { blankMap, put, roadRow } from './helpers';

const byId = (id: string) => EVENTS.find((e) => e.id === id)!;

describe('event cards', () => {
  it('ships at least ten, each with a line of its own', () => {
    expect(EVENTS.length).toBeGreaterThanOrEqual(10);
    const ids = new Set(EVENTS.map((e) => e.id));
    expect(ids.size).toBe(EVENTS.length);
    for (const e of EVENTS) {
      expect(e.title.length).toBeGreaterThan(0);
      expect(e.line.length).toBeGreaterThan(20);
    }
  });

  it('never draws the same card twice in a run', () => {
    const rng = new Rng(12345);
    const used = new Set<string>();
    for (let day = 1; day <= 7; day++) {
      const e = pickEvent(rng, day, used);
      expect(used.has(e.id)).toBe(false);
      used.add(e.id);
    }
    expect(used.size).toBe(7);
  });

  it('keeps the harsher cards away from the early days', () => {
    const rng = new Rng(7);
    for (let k = 0; k < 40; k++) {
      const e = pickEvent(rng, 1, new Set());
      expect(e.minDay ?? 1).toBeLessThanOrEqual(1);
    }
  });

  it('draws the same cards for the same seed', () => {
    const draw = () => {
      const rng = new Rng(2024);
      const used = new Set<string>();
      const out: string[] = [];
      for (let day = 1; day <= 7; day++) {
        const e = pickEvent(rng, day, used);
        used.add(e.id);
        out.push(e.id);
      }
      return out.join(',');
    };
    expect(draw()).toBe(draw());
  });
});

describe('event effects', () => {
  it('doubles office income without touching shops', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 8, 5);
    put(tiles, 2, 4, 'house', 5);
    put(tiles, 8, 4, 'office');
    put(tiles, 4, 4, 'shop');
    const m = computeMetrics(tiles);

    const fx = applyEvent(byId('boom'), tiles, new Rng(1));
    const plain = computeFinance(tiles, m);
    const boom = computeFinance(tiles, m, fx.mods);
    const shopTrade = plain.income.find((e) => e.label === 'Shop trade')?.amount;
    expect(boom.income.find((e) => e.label === 'Shop trade')?.amount).toBe(shopTrade);
    expect(boom.grossIncome).toBeGreaterThan(plain.grossIncome);
  });

  it('applies an all-buildings upkeep multiplier', () => {
    const tiles = blankMap();
    roadRow(tiles, 0, 5, 3);
    put(tiles, 2, 2, 'house', 2);
    const m = computeMetrics(tiles);
    const plain = computeFinance(tiles, m);
    const dear = computeFinance(tiles, m, applyEvent(byId('inspection'), tiles, new Rng(1)).mods);
    expect(dear.upkeep).toBeCloseTo(plain.upkeep * 1.5, 5);
  });

  it('closes real road tiles and nothing else', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 9, 5);
    const fx = applyEvent(byId('roadworks'), tiles, new Rng(3));
    expect(fx.blocked.size).toBe(2);
    for (const i of fx.blocked) expect(tiles[i].building).toBe('road');
  });

  it('floods low ground in use, but not where a park drains it', () => {
    const tiles = blankMap();
    const wet = idx(5, 5);
    const dry = idx(15, 15);
    for (const i of [wet, dry]) {
      tiles[i].lowLying = true;
      tiles[i].building = 'house';
      tiles[i].occupancy = 3;
    }
    put(tiles, 15, 14, 'park'); // drains the second one

    applyEvent(byId('downpour'), tiles, new Rng(1));
    expect(tiles[wet].flooded).toBe(true);
    expect(tiles[dry].flooded).toBe(false);
    expect(isDrained(tiles, dry)).toBe(true);
  });

  it('adds a one-off grant to the day', () => {
    const fx = applyEvent(byId('grant'), blankMap(), new Rng(1));
    expect(fx.mods.cashBonus).toBe(2800);
  });

  it('puts more cars on the road during a transit strike', () => {
    const fx = applyEvent(byId('transit-strike'), blankMap(), new Rng(1));
    expect(fx.tripsMult).toBeGreaterThan(1);
  });
});

describe('a run with events', () => {
  it('gives every day a card and never repeats one', () => {
    const game = new Game({ seed: 555, pace: 'quick' });
    const seen: string[] = [];
    for (let d = 0; d < 7; d++) {
      expect(game.eventId).not.toBeNull();
      seen.push(game.eventId!);
      game.advance();
      let guard = 0;
      while (game.phase !== 'night' && game.phase !== 'over' && guard++ < 100000) game.tick();
      game.advance();
    }
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe('save and load', () => {
  it('comes back as the same city', () => {
    const game = new Game({ seed: 808, pace: 'quick' });
    game.advance();
    const i = idx(4, 4);
    game.tiles[i].terrain = 'grass';
    game.place(i, 'road');
    game.place(idx(4, 3), 'house');
    for (let k = 0; k < 120; k++) game.tick();

    const restored = Game.fromSave(game.toSave());
    expect(restored.seed).toBe(game.seed);
    expect(restored.day).toBe(game.day);
    expect(restored.money).toBe(game.money);
    expect(restored.happiness).toBe(game.happiness);
    expect(restored.eventId).toBe(game.eventId);
    expect(restored.metrics.population).toBe(game.metrics.population);
    expect(restored.tiles.map((t) => t.building).join(',')).toBe(
      game.tiles.map((t) => t.building).join(','),
    );
  });
});
