import { TILE_COUNT, idx, makeTile } from '../src/sim/grid';
import type { Tile } from '../src/sim/types';
import type { BuildingKind } from '../src/config';

/** A blank grass map, so tests are not at the mercy of map generation. */
export function blankMap(): Tile[] {
  const tiles: Tile[] = [];
  for (let i = 0; i < TILE_COUNT; i++) tiles.push(makeTile('grass', 0));
  return tiles;
}

export function put(tiles: Tile[], x: number, y: number, kind: BuildingKind, occupancy = 0): number {
  const i = idx(x, y);
  tiles[i].building = kind;
  tiles[i].occupancy = occupancy;
  return i;
}

/** A straight run of road from (x0,y) to (x1,y). */
export function roadRow(tiles: Tile[], x0: number, x1: number, y: number): void {
  for (let x = x0; x <= x1; x++) put(tiles, x, y, 'road');
}
