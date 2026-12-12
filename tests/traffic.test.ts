import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG } from '../src/config';
import { assignJobs } from '../src/sim/pathfinding';
import { computeTraffic, reliefFactor, roadBand } from '../src/sim/traffic';
import { idx } from '../src/sim/grid';
import { blankMap, put, roadRow } from './helpers';

describe('traffic counting', () => {
  it('puts every commute on each road tile it uses', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 6, 5);
    put(tiles, 2, 4, 'house', 4);
    put(tiles, 6, 4, 'office');

    const r = assignJobs(tiles);
    const t = computeTraffic(tiles, r.commutes);
    for (let x = 2; x <= 6; x++) {
      expect(t.load[idx(x, 5)]).toBe(4 * CONFIG.traffic.tripsPerWorker);
    }
    expect(t.load[idx(7, 5)]).toBe(0);
  });

  it('marks a tile jammed once it is over capacity', () => {
    const tiles = blankMap();
    // Five apartments at one end, every workplace at the other: one shared road.
    roadRow(tiles, 2, 17, 5);
    for (let x = 2; x <= 6; x++) put(tiles, x, 4, 'apartment', 16);
    for (let x = 14; x <= 17; x++) put(tiles, x, 4, 'office');

    const r = assignJobs(tiles);
    const t = computeTraffic(tiles, r.commutes);
    expect(t.jammedTiles.length).toBeGreaterThan(0);
    expect(t.traffic).toBeGreaterThan(50);
  });

  it('scores an empty city at zero traffic', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 6, 5);
    const t = computeTraffic(tiles, []);
    expect(t.traffic).toBe(0);
  });

  it('cuts trips near transit, and a metro cuts more than a bus', () => {
    const base = blankMap();
    roadRow(base, 2, 8, 5);
    put(base, 2, 4, 'house', 5);
    put(base, 8, 4, 'office');
    const plain = computeTraffic(base, assignJobs(base).commutes).load[idx(5, 5)];

    const withBus = blankMap();
    roadRow(withBus, 2, 8, 5);
    put(withBus, 2, 4, 'house', 5);
    put(withBus, 8, 4, 'office');
    put(withBus, 2, 3, 'bus');
    const busLoad = computeTraffic(withBus, assignJobs(withBus).commutes).load[idx(5, 5)];

    const withMetro = blankMap();
    roadRow(withMetro, 2, 8, 5);
    put(withMetro, 2, 4, 'house', 5);
    put(withMetro, 8, 4, 'office');
    put(withMetro, 2, 3, 'metro');
    const metroLoad = computeTraffic(withMetro, assignJobs(withMetro).commutes).load[idx(5, 5)];

    expect(busLoad).toBeLessThan(plain);
    expect(metroLoad).toBeLessThan(busLoad);
  });

  it('never cuts a trip below the configured floor', () => {
    const tiles = blankMap();
    put(tiles, 5, 5, 'metro');
    put(tiles, 6, 5, 'metro');
    put(tiles, 7, 5, 'metro');
    expect(reliefFactor(tiles, idx(6, 6))).toBeGreaterThanOrEqual(CONFIG.traffic.minReliefFactor);
  });

  it('bands roads by how full they are', () => {
    expect(roadBand(0.2)).toBe('clear');
    expect(roadBand(CONFIG.traffic.warnAt)).toBe('busy');
    expect(roadBand(CONFIG.traffic.jamAt + 0.1)).toBe('jam');
  });

  it('keeps road capacity as the only congestion yardstick', () => {
    expect(BUILDINGS.road.capacity).toBeGreaterThan(0);
  });
});
