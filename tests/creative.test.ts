import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG } from '../src/config';
import { Game } from '../src/sim/game';
import { idx } from '../src/sim/grid';

const creative = () => new Game({ seed: 4242, pace: 'quick', creative: true });
const normal = () => new Game({ seed: 4242, pace: 'quick' });

/** The first tile on a row that is not water, so the seed cannot fail us. */
function dryTile(game: Game, y: number): number {
  for (let x = 1; x < CONFIG.grid.w - 1; x++) {
    const i = idx(x, y);
    if (game.tiles[i].terrain !== 'water' && !game.tiles[i].building) return i;
  }
  throw new Error('no dry tile on this row');
}

describe('creative mode', () => {
  it('does not charge for anything it builds', () => {
    const game = creative();
    const before = game.money;
    for (let y = 2; y < 12; y++) {
      expect(game.place(dryTile(game, y), 'house')).toBe(true);
    }
    expect(game.money).toBe(before);
  });

  it('builds even with an empty treasury', () => {
    const game = creative();
    game.money = 0;
    const i = dryTile(game, 4);
    // Metro is the dearest thing in the game and normally locked until day 4.
    expect(BUILDINGS.metro.cost).toBeGreaterThan(0);
    expect(game.canPlace(i, 'metro').ok).toBe(true);
    expect(game.place(i, 'metro')).toBe(true);
    expect(game.money).toBe(0);
  });

  it('ignores unlock days', () => {
    const game = creative();
    // waterworks is left out on purpose: it needs a shoreline, which is a map
    // rule rather than a progress gate, and creative does not lift those.
    for (const kind of ['office', 'bus', 'apartment', 'metro'] as const) {
      expect(BUILDINGS[kind].unlockDay).toBeGreaterThan(1);
      expect(game.canPlace(dryTile(game, BUILDINGS[kind].unlockDay + 6), kind).ok).toBe(true);
    }
    // Day one, and the shoreline rule is the only thing still standing in the way.
    expect(BUILDINGS.waterworks.unlockDay).toBeGreaterThan(1);
    expect(game.canPlace(dryTile(game, 11), 'waterworks').reason).toBe('Must sit on the shoreline');
  });

  it('still refuses what the map refuses', () => {
    const game = creative();
    const water = game.tiles.findIndex((t) => t.terrain === 'water');
    expect(water).toBeGreaterThan(-1);
    expect(game.canPlace(water, 'house').ok).toBe(false);

    const i = dryTile(game, 3);
    game.place(i, 'house');
    expect(game.canPlace(i, 'shop').ok).toBe(false);
  });

  it('pays no grant and keeps the treasury still over a night', () => {
    const game = creative();
    const start = game.money;
    expect(game.lastGrant).toBe(0);

    game.advance(); // morning -> build
    for (let i = 0; i < 5000 && game.phase !== 'night'; i++) game.tick();
    expect(game.phase).toBe('night');
    expect(game.money).toBe(start);
    // The ledger is still worked out, it just does not bite.
    expect(game.report).not.toBeNull();
  });

  it('cannot go bankrupt', () => {
    const game = creative();
    game.money = -999_999;
    for (let day = 0; day < 3; day++) {
      game.advance();
      for (let i = 0; i < 5000 && game.phase !== 'night'; i++) game.tick();
      expect(game.phase).toBe('night');
      expect(game.redDays).toBe(0);
      game.advance();
    }
    expect(game.isOver()).toBe(false);
  });

  it('runs past the seventh day instead of ending', () => {
    const game = creative();
    for (let day = 0; day < CONFIG.days + 2; day++) {
      game.advance();
      for (let i = 0; i < 5000 && game.phase !== 'night'; i++) game.tick();
      game.advance();
    }
    expect(game.day).toBeGreaterThan(CONFIG.days);
    expect(game.isOver()).toBe(false);
  });

  it('survives a save and reload', () => {
    const game = creative();
    game.place(dryTile(game, 5), 'metro');
    const back = Game.fromSave(game.toSave());
    expect(back.creative).toBe(true);
    expect(back.money).toBe(game.money);
  });
});

describe('the normal week is untouched', () => {
  it('still charges, locks and grants', () => {
    const game = normal();
    expect(game.creative).toBe(false);
    expect(game.lastGrant).toBeGreaterThan(0);

    const before = game.money;
    const i = dryTile(game, 5);
    expect(game.place(i, 'house')).toBe(true);
    expect(game.money).toBeLessThan(before);

    expect(game.canPlace(dryTile(game, 7), 'metro').reason).toContain('Unlocks on day');

    game.money = 0;
    expect(game.canPlace(dryTile(game, 9), 'house').reason).toBe('Not enough money');
  });

  it('a save written before creative existed still loads as a normal run', () => {
    const game = normal();
    const save = game.toSave();
    delete (save as { creative?: boolean }).creative;
    expect(Game.fromSave(save).creative).toBe(false);
  });
});
