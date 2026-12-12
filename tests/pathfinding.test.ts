import { describe, expect, it } from 'vitest';
import { assignJobs } from '../src/sim/pathfinding';
import { idx } from '../src/sim/grid';
import { blankMap, put, roadRow } from './helpers';

describe('assignJobs', () => {
  it('sends workers to a workplace along a road', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 8, 5);
    const home = put(tiles, 2, 4, 'house', 5);
    const job = put(tiles, 8, 4, 'office');

    const r = assignJobs(tiles);
    expect(r.employed).toBe(5);
    expect(r.jobless).toBe(0);
    expect(r.commutes).toHaveLength(1);
    expect(r.commutes[0].home).toBe(home);
    expect(r.commutes[0].job).toBe(job);
    // The path runs along the seven road tiles between the two.
    expect(r.commutes[0].path).toEqual([idx(2, 5), idx(3, 5), idx(4, 5), idx(5, 5), idx(6, 5), idx(7, 5), idx(8, 5)]);
  });

  it('leaves workers jobless when no road connects them', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 4, 5);
    roadRow(tiles, 10, 12, 5); // a separate island of road
    put(tiles, 2, 4, 'house', 5);
    put(tiles, 11, 4, 'office');

    const r = assignJobs(tiles);
    expect(r.employed).toBe(0);
    expect(r.jobless).toBe(5);
  });

  it('counts a home with no road at all as stranded', () => {
    const tiles = blankMap();
    const home = put(tiles, 3, 3, 'house', 5);
    const r = assignJobs(tiles);
    expect(r.stranded).toEqual([home]);
    expect(r.jobless).toBe(5);
  });

  it('picks the nearer of two workplaces', () => {
    const tiles = blankMap();
    roadRow(tiles, 1, 20, 5);
    put(tiles, 10, 4, 'house', 4);
    const near = put(tiles, 12, 4, 'office');
    put(tiles, 2, 4, 'office');

    const r = assignJobs(tiles);
    expect(r.commutes[0].job).toBe(near);
  });

  it('spills over to a second workplace when the first is full', () => {
    const tiles = blankMap();
    roadRow(tiles, 1, 12, 5);
    put(tiles, 4, 4, 'apartment', 10);
    put(tiles, 5, 4, 'shop'); // 4 jobs
    put(tiles, 11, 4, 'office'); // 18 jobs

    const r = assignJobs(tiles);
    expect(r.employed).toBe(10);
    expect(r.commutes).toHaveLength(2);
    expect(r.commutes[0].workers).toBe(4);
    expect(r.commutes[1].workers).toBe(6);
  });

  it('routes around a road closed for the day', () => {
    const tiles = blankMap();
    roadRow(tiles, 2, 8, 5);
    roadRow(tiles, 2, 8, 7);
    for (let y = 5; y <= 7; y++) put(tiles, 2, y, 'road');
    for (let y = 5; y <= 7; y++) put(tiles, 8, y, 'road');
    put(tiles, 3, 4, 'house', 3);
    put(tiles, 7, 4, 'office');

    const open = assignJobs(tiles);
    const closed = assignJobs(tiles, new Set([idx(5, 5)]));
    expect(open.employed).toBe(3);
    expect(closed.employed).toBe(3);
    // The detour is longer than the direct run.
    expect(closed.commutes[0].dist).toBeGreaterThan(open.commutes[0].dist);
  });

  it('gives the same answer for the same map every time', () => {
    const tiles = blankMap();
    roadRow(tiles, 1, 15, 6);
    put(tiles, 3, 5, 'house', 5);
    put(tiles, 9, 5, 'house', 5);
    put(tiles, 14, 5, 'office');
    const a = assignJobs(tiles);
    const b = assignJobs(tiles);
    expect(JSON.stringify(a.commutes)).toBe(JSON.stringify(b.commutes));
  });
});
