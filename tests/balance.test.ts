import { describe, expect, it } from 'vitest';
import { POLICIES, playRun, summarise } from '../src/sim/autoplay';

const SEEDS = [101, 2024, 31337, 777, 55555];

/**
 * The balancing pass: five strategies over five seeds. The table is printed so a
 * human can read the shape of the balance, and the assertions below pin down the
 * parts that must stay true — a careful player can win, a careless one struggles.
 */
describe('balance', () => {
  const table = POLICIES.map((p) => summarise(SEEDS.map((s) => playRun(s, p))));

  it('prints the balance table', () => {
    // eslint-disable-next-line no-console
    console.table(table);
    expect(table).toHaveLength(POLICIES.length);
  });

  it('lets a careful player finish the week in good shape', () => {
    const careful = table.find((t) => t.policy === 'careful')!;
    expect(careful.survived).toBe(SEEDS.length);
    expect(careful.happiness).toBeGreaterThan(55);
    expect(careful.population).toBeGreaterThan(40);
  });

  it('keeps the sensible strategies in the same league', () => {
    // Several ways to play the week should be worth playing. A gap much wider
    // than this means one of them is the only real answer.
    const sensible = table.filter((t) => t.policy !== 'careless' && t.policy !== 'sprawl');
    const scores = sensible.map((t) => t.score);
    expect(Math.max(...scores) / Math.min(...scores)).toBeLessThan(1.35);
  });

  it('charges for building a big city badly', () => {
    const careful = table.find((t) => t.policy === 'careful')!;
    const sprawl = table.find((t) => t.policy === 'sprawl')!;
    // Sprawl ends the week with the most people and the worst of everything else.
    expect(sprawl.population).toBeGreaterThan(careful.population);
    expect(sprawl.traffic).toBeGreaterThan(careful.traffic + 15);
    expect(sprawl.happiness).toBeLessThan(careful.happiness - 10);
    expect(sprawl.score).toBeLessThan(careful.score);
  });

  it('punishes the careless player hardest of all', () => {
    const careless = table.find((t) => t.policy === 'careless')!;
    const best = Math.max(...table.map((t) => t.score));
    expect(careless.score).toBeLessThan(best * 0.4);
    expect(careless.survived).toBeLessThan(SEEDS.length);
  });

  it('leaves the careless player worse off than the careful one', () => {
    const careful = table.find((t) => t.policy === 'careful')!;
    const careless = table.find((t) => t.policy === 'careless')!;
    expect(careless.score).toBeLessThan(careful.score);
  });

  it('makes chasing offices cost something', () => {
    const careful = table.find((t) => t.policy === 'careful')!;
    const rush = table.find((t) => t.policy === 'office-rush')!;
    // Either the traffic bites or the mood does; it should not be a free win.
    expect(rush.traffic > careful.traffic || rush.happiness < careful.happiness).toBe(true);
  });

  it('keeps every strategy inside sane bounds', () => {
    for (const row of table) {
      expect(row.happiness).toBeGreaterThanOrEqual(0);
      expect(row.happiness).toBeLessThanOrEqual(100);
      expect(row.traffic).toBeGreaterThanOrEqual(0);
      expect(row.traffic).toBeLessThanOrEqual(100);
    }
  });
});
