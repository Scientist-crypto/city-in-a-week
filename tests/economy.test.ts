import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG } from '../src/config';
import { computeFinance, placeCost, refundFor } from '../src/sim/economy';
import { computeMetrics } from '../src/sim/metrics';
import { happinessTarget } from '../src/sim/happiness';
import { makeTile } from '../src/sim/grid';
import { blankMap, put, roadRow } from './helpers';

function smallCity() {
  const tiles = blankMap();
  roadRow(tiles, 2, 8, 5);
  put(tiles, 2, 4, 'house', 5);
  put(tiles, 3, 4, 'house', 5);
  put(tiles, 8, 4, 'office');
  put(tiles, 4, 6, 'shop');
  return tiles;
}

describe('economy', () => {
  it('collects resident tax, worker tax and shop trade', () => {
    const tiles = smallCity();
    const m = computeMetrics(tiles);
    const f = computeFinance(tiles, m);

    const residentTax = m.population * CONFIG.money.residentTax;
    expect(f.income.some((e) => e.amount === residentTax)).toBe(true);
    expect(f.grossIncome).toBeGreaterThan(residentTax);
    expect(f.net).toBe(f.grossIncome - f.upkeep);
  });

  it('charges upkeep for every building, roads included', () => {
    const tiles = blankMap();
    roadRow(tiles, 0, 9, 3); // ten roads
    const f = computeFinance(tiles, computeMetrics(tiles));
    expect(f.upkeep).toBe(10 * BUILDINGS.road.upkeep);
    expect(f.grossIncome).toBe(0);
  });

  it('pays no workplace tax when nobody can reach the jobs', () => {
    const tiles = blankMap();
    put(tiles, 5, 5, 'office'); // no road, no workers
    const f = computeFinance(tiles, computeMetrics(tiles));
    expect(f.grossIncome).toBe(0);
    expect(f.net).toBeLessThan(0);
  });

  it('applies an event income multiplier to the right building only', () => {
    const tiles = smallCity();
    const m = computeMetrics(tiles);
    const plain = computeFinance(tiles, m);
    const boom = computeFinance(tiles, m, { incomeMult: { office: 2 } });
    const officeTax = plain.income.find((e) => e.label.includes('Office'))?.amount ?? 0;
    expect(officeTax).toBeGreaterThan(0);
    expect(boom.grossIncome).toBeCloseTo(plain.grossIncome + officeTax, 5);
  });

  it('applies an event upkeep multiplier', () => {
    const tiles = blankMap();
    put(tiles, 1, 1, 'apartment', 4);
    const plain = computeFinance(tiles, computeMetrics(tiles));
    const dear = computeFinance(tiles, computeMetrics(tiles), { upkeepMult: { apartment: 3 } });
    expect(dear.upkeep).toBeCloseTo(plain.upkeep * 3, 5);
  });

  it('adds a one-off cash bonus', () => {
    const tiles = blankMap();
    const f = computeFinance(tiles, computeMetrics(tiles), { cashBonus: 2500 });
    expect(f.grossIncome).toBe(2500);
  });

  it('charges for clearing the ground and refunds half on bulldozing', () => {
    const ruin = makeTile('ruin', 0);
    const grass = makeTile('grass', 0);
    expect(placeCost(ruin, 'house')).toBe(BUILDINGS.house.cost + CONFIG.money.clearCost.ruin);
    expect(placeCost(grass, 'house')).toBe(BUILDINGS.house.cost);
    expect(refundFor('office')).toBe(Math.round(BUILDINGS.office.cost * CONFIG.money.refundRate));
  });
});

describe('happiness', () => {
  it('rates a city with jobs, shops and parks above a bare one', () => {
    const bare = blankMap();
    roadRow(bare, 2, 8, 5);
    put(bare, 2, 4, 'house', 5);
    const bareTarget = happinessTarget(computeMetrics(bare)).target;

    const good = blankMap();
    roadRow(good, 2, 8, 5);
    put(good, 2, 4, 'house', 5);
    put(good, 4, 4, 'shop');
    put(good, 3, 6, 'park');
    const goodTarget = happinessTarget(computeMetrics(good)).target;

    expect(goodTarget).toBeGreaterThan(bareTarget);
  });

  it('punishes traffic', () => {
    const m = computeMetrics(blankMap());
    const calm = happinessTarget({ ...m, traffic: 0 }).target;
    const jammed = happinessTarget({ ...m, traffic: 100 }).target;
    expect(jammed).toBeLessThan(calm);
  });

  it('stays within 0 and 100', () => {
    const m = computeMetrics(blankMap());
    const awful = happinessTarget({ ...m, traffic: 100, avgCommute: 40, floodedInUse: 30 }).target;
    expect(awful).toBeGreaterThanOrEqual(0);
    expect(awful).toBeLessThanOrEqual(100);
  });
});
