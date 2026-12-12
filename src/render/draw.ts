/**
 * Everything you see on the map, drawn with code.
 *
 * The style: flat colour with one light source from the top-left, a dark plate
 * under every solid thing so it reads as standing up, and silhouettes different
 * enough that you can tell a shop from a house at a glance, even zoomed out.
 *
 * Order matters — ground, water, roads, people (drawn by `citizens.ts`),
 * buildings, cursor, then the light of the hour over the lot.
 */

import { drawSmoke, sway } from './ambience';
import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { TILE_COUNT, idx, inBounds, neighbors4, tileDist, tx, ty } from '../sim/grid';
import type { Game } from '../sim/game';

const TS = CONFIG.tileSize;
const C = CONFIG.colors;
const MAP_W = CONFIG.grid.w * TS;
const MAP_H = CONFIG.grid.h * TS;

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Read either `#rrggbb` or `rgb(r,g,b)`, since shaded colours get shaded again. */
function parseColor(color: string): [number, number, number] {
  if (color[0] === '#') {
    const n = parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const parts = color.match(/\d+(\.\d+)?/g);
  if (!parts || parts.length < 3) return [128, 128, 128];
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

const clamp255 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));

const shade = (color: string, amount: number): string => {
  const [r, g, b] = parseColor(color);
  return `rgb(${clamp255(r + amount)},${clamp255(g + amount)},${clamp255(b + amount)})`;
};

/** Deterministic noise from a tile index: the same map always looks the same. */
const rand = (i: number, salt: number): number => {
  let h = Math.imul(i + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

export interface DrawState {
  timeMs: number;
  /** The in-game wall clock, in hours. */
  hour: number;
  /** 0 = daylight, 1 = deep night. */
  nightK: number;
  hover: number | null;
  /** Tile index to build time, for the pop-in animation. */
  built: Map<number, number>;
  selected: BuildingKind | null;
  showAura: boolean;
  erasing: boolean;
}

/** The board itself: a slab with a soft edge, so the map reads as a physical thing. */
export function drawBoard(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = C.grassDeep;
  roundRect(ctx, -7, -7, MAP_W + 14, MAP_H + 14, 20);
  ctx.fill();
  ctx.restore();
}

// --------------------------------------------------------------------- ground

/**
 * The ground never animates, so it is painted once into an offscreen canvas and
 * blitted each frame. That is most of the map's pixels for almost none of the
 * per-frame cost, which is what keeps the whole thing at 60.
 */
class Ground {
  private canvas: HTMLCanvasElement | null = null;
  private version = -1;

  get(game: Game): HTMLCanvasElement | null {
    if (this.canvas && this.version === game.version) return this.canvas;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = MAP_W;
      this.canvas.height = MAP_H;
    }
    const g = this.canvas.getContext('2d');
    if (!g) return null;
    this.version = game.version;
    g.clearRect(0, 0, MAP_W, MAP_H);
    paintGround(g, game);
    return this.canvas;
  }
}

const ground = new Ground();

function paintGround(ctx: CanvasRenderingContext2D, game: Game): void {
  const tiles = game.tiles;

  // One field of grass, then soft patches painted over it. Blobs cross tile
  // edges, which is what stops the ground looking like a quilt of squares.
  ctx.fillStyle = C.grass[0];
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  for (let k = 0; k < 220; k++) {
    const px = rand(k, 1) * MAP_W;
    const py = rand(k, 2) * MAP_H;
    const r = 26 + rand(k, 3) * 58;
    const pick = rand(k, 4);
    ctx.fillStyle =
      pick > 0.62 ? 'rgba(143,201,109,0.5)' : pick > 0.3 ? 'rgba(103,170,75,0.45)' : 'rgba(78,140,58,0.3)';
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * (0.6 + rand(k, 5) * 0.5), rand(k, 6) * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Water sits in the cached layer too: deep in the middle, shallow by the shore.
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain !== 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const shallow = neighbors4(i).some((n) => tiles[n].terrain !== 'water');
    ctx.fillStyle = shallow ? C.water[0] : C.waterDeep;
    ctx.fillRect(x, y, TS, TS);
  }
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain !== 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    ctx.fillStyle = 'rgba(47,159,212,0.22)';
    ctx.beginPath();
    ctx.ellipse(x + TS * rand(i, 7), y + TS * rand(i, 8), TS * 0.9, TS * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tufts of darker grass, and the odd bare patch.
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain === 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    if (rand(i, 9) > 0.55) {
      ctx.fillStyle = 'rgba(40,86,34,0.14)';
      for (let k = 0; k < 3; k++) {
        ctx.fillRect(x + TS * rand(i, 10 + k), y + TS * rand(i, 20 + k), 2.6, 1.6);
      }
    }
    if (rand(i, 30) > 0.93) {
      ctx.fillStyle = 'rgba(196,174,124,0.22)';
      ctx.beginPath();
      ctx.ellipse(x + TS * 0.5, y + TS * 0.5, TS * 0.26, TS * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Shoreline: wet sand on the land side of every water edge.
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain === 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    for (const n of neighbors4(i)) {
      if (tiles[n].terrain !== 'water') continue;
      ctx.fillStyle = C.sand;
      const dx = tx(n) - tx(i);
      const dy = ty(n) - ty(i);
      if (dx === 1) ctx.fillRect(x + TS - 5, y, 5, TS);
      else if (dx === -1) ctx.fillRect(x, y, 5, TS);
      else if (dy === 1) ctx.fillRect(x, y + TS - 5, TS, 5);
      else ctx.fillRect(x, y, TS, 5);
    }
  }

  // A soft vignette on the grass, so the board has a middle.
  const g = ctx.createRadialGradient(MAP_W / 2, MAP_H / 2, MAP_W * 0.2, MAP_W / 2, MAP_H / 2, MAP_W * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(18,48,20,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, MAP_W, MAP_H);
}

/** Ground, water, trees and ruins. */
export function drawTerrain(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const base = ground.get(game);
  if (base) ctx.drawImage(base, 0, 0);

  const tiles = game.tiles;
  for (let i = 0; i < TILE_COUNT; i++) {
    const t = tiles[i];
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    if (t.terrain === 'water') drawWater(ctx, x, y, i, st.timeMs, tiles);
    else if (t.building === null && t.terrain === 'tree') drawTrees(ctx, x, y, t.variant, st.timeMs, i);
    else if (t.building === null && t.terrain === 'ruin') drawRuin(ctx, x, y, t.variant);
    if (t.flooded) {
      ctx.fillStyle = `rgba(60,150,215,${0.3 + Math.sin(st.timeMs / 700 + i) * 0.06})`;
      ctx.fillRect(x, y, TS, TS);
    }
  }
}

/** Moving water: two bands of light sliding across, and foam where it meets land. */
function drawWater(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  i: number,
  time: number,
  tiles: Game['tiles'],
): void {
  // The still water is in the cached ground layer; only the moving light is
  // drawn here, which keeps 576 tiles a frame affordable.
  // A band of light sliding down the tile, kept inside its own edges.
  const phase = ((time / 3400 + i * 0.37) % 1 + 1) % 1;
  const by = y + 3 + phase * (TS - 9);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(x + 5, by, TS - 10, 2.2);

  // Glints that wink rather than slide.
  for (let k = 0; k < 2; k++) {
    const a = 0.09 + Math.sin(time / 800 + i * 2.3 + k * 2) * 0.09;
    if (a <= 0.02) continue;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.fillRect(x + TS * (0.2 + 0.45 * rand(i, k)), y + TS * (0.25 + 0.5 * rand(i, k + 5)), 5, 1.6);
  }

  // Foam against the shore.
  for (const n of neighbors4(i)) {
    if (tiles[n].terrain === 'water') continue;
    const dx = tx(n) - tx(i);
    const dy = ty(n) - ty(i);
    const wob = Math.sin(time / 900 + i) * 0.6;
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    if (dx === 1) ctx.fillRect(x + TS - 3 + wob, y, 3, TS);
    else if (dx === -1) ctx.fillRect(x - wob, y, 3, TS);
    else if (dy === 1) ctx.fillRect(x, y + TS - 3 + wob, TS, 3);
    else ctx.fillRect(x, y - wob, TS, 3);
  }
}

/** Three kinds of tree, leaning together in the same breeze. */
function drawTrees(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  v: number,
  time: number,
  i: number,
): void {
  const spots = [
    [0.3, 0.36, 1],
    [0.66, 0.54, 0.86],
    [0.42, 0.74, 0.7],
  ];
  for (let k = 0; k < spots.length; k++) {
    const [fx, fy, scale] = spots[(k + v) % spots.length];
    const species = Math.floor(rand(i, k) * 3);
    const px = x + fx * TS;
    const py = y + fy * TS;
    const lean = sway(time, i * 0.21 + k) * 1.6;
    const r = 7 * scale;

    ctx.fillStyle = 'rgba(24,56,26,0.22)';
    ctx.beginPath();
    ctx.ellipse(px + 2.5, py + 3.5, r * 1.05, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = C.trunk;
    ctx.fillRect(px - 1.1, py - 1, 2.2, 5);

    if (species === 0) {
      // Broadleaf: three overlapping lobes.
      ctx.fillStyle = C.tree;
      for (const [ox, oy, orr] of [[-r * 0.45, 0, r * 0.72], [r * 0.45, 0, r * 0.66], [0, -r * 0.5, r * 0.78]]) {
        ctx.beginPath();
        ctx.arc(px + ox + lean, py - 2 + oy, orr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = C.treeLight;
      ctx.beginPath();
      ctx.arc(px - r * 0.35 + lean, py - r * 0.55, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (species === 1) {
      // Conifer: two stacked triangles.
      ctx.fillStyle = C.conifer;
      for (const [top, half, base] of [[-r * 1.9, r * 0.8, -r * 0.3], [-r * 1.1, r, r * 0.6]]) {
        ctx.beginPath();
        ctx.moveTo(px + lean, py + top);
        ctx.lineTo(px + half, py + base);
        ctx.lineTo(px - half, py + base);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(px + lean, py - r * 1.9);
      ctx.lineTo(px - r * 0.2, py + r * 0.6);
      ctx.lineTo(px - r * 0.8, py + r * 0.6);
      ctx.closePath();
      ctx.fill();
    } else {
      // Scrub: a low bushy clump.
      ctx.fillStyle = C.treeDark;
      ctx.beginPath();
      ctx.ellipse(px + lean * 0.6, py - 1, r * 0.95, r * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.tree;
      ctx.beginPath();
      ctx.ellipse(px - r * 0.2 + lean * 0.6, py - 2.4, r * 0.6, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawRuin(ctx: CanvasRenderingContext2D, x: number, y: number, v: number): void {
  ctx.fillStyle = 'rgba(22,34,22,0.2)';
  roundRect(ctx, x + 9, y + 14, TS - 18, TS - 20, 3);
  ctx.fill();
  ctx.fillStyle = C.ruin;
  roundRect(ctx, x + 8, y + 11, TS - 18, TS - 21, 2);
  ctx.fill();
  // A broken top edge, and a doorway.
  ctx.fillStyle = shade(C.ruin, -34);
  const notches = [0.1, 0.42, 0.72];
  for (let k = 0; k < notches.length; k++) {
    if ((k + v) % 2 === 0) continue;
    ctx.fillRect(x + 8 + notches[k] * (TS - 18), y + 11, 6, 5);
  }
  ctx.fillRect(x + 14, y + TS - 16, 6, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + 8, y + 11, TS - 18, 2);
}

// ---------------------------------------------------------------------- roads

/**
 * Congestion the player can watch arrive. The sim's numbers jump the moment a
 * road is laid; these chase them, so a jam spreads across the colour of the
 * street over a few seconds rather than appearing complete.
 */
class RoadFeel {
  private util = new Float64Array(TILE_COUNT);
  private last = 0;

  update(game: Game, timeMs: number): Float64Array {
    const dt = Math.min(0.1, (timeMs - this.last) / 1000);
    this.last = timeMs;
    const k = 1 - Math.exp(-dt * 0.8);
    const live = game.metrics.util;
    for (let i = 0; i < TILE_COUNT; i++) {
      this.util[i] += ((live[i] ?? 0) - this.util[i]) * k;
    }
    return this.util;
  }
}

const roadFeel = new RoadFeel();

const isRoadTile = (game: Game, i: number): boolean => game.tiles[i].building === 'road';

/** True for each of the four neighbours that is also road. */
function roadLinks(game: Game, i: number): [boolean, boolean, boolean, boolean] {
  const x = tx(i);
  const y = ty(i);
  return [
    inBounds(x, y - 1) && isRoadTile(game, idx(x, y - 1)),
    inBounds(x + 1, y) && isRoadTile(game, idx(x + 1, y)),
    inBounds(x, y + 1) && isRoadTile(game, idx(x, y + 1)),
    inBounds(x - 1, y) && isRoadTile(game, idx(x - 1, y)),
  ];
}

/**
 * A tile's worth of road surface: a rounded pad plus a bridge to each
 * neighbouring road. Overlapping pads merge into one smooth network with
 * rounded outside corners and solid junctions.
 */
function paintRoadTile(ctx: CanvasRenderingContext2D, game: Game, i: number, inset: number, radius: number): void {
  const x = tx(i) * TS;
  const y = ty(i) * TS;
  const [up, right, down, left] = roadLinks(game, i);
  const w = TS - inset * 2;
  roundRect(ctx, x + inset, y + inset, w, w, radius);
  ctx.fill();
  if (up) ctx.fillRect(x + inset, y - 1, w, inset + 2);
  if (down) ctx.fillRect(x + inset, y + TS - inset - 1, w, inset + 2);
  if (left) ctx.fillRect(x - 1, y + inset, inset + 2, w);
  if (right) ctx.fillRect(x + TS - inset - 1, y + inset, inset + 2, w);
}

/** Casing, pavement, asphalt, markings, jams and street lamps. */
export function drawRoads(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const util = roadFeel.update(game, st.timeMs);
  const roads: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) if (isRoadTile(game, i)) roads.push(i);
  if (roads.length === 0) return;

  // 1. A dark casing under everything, so the network has an edge.
  ctx.fillStyle = C.roadEdge;
  for (const i of roads) paintRoadTile(ctx, game, i, 1.5, 9);

  // 2. Pavement.
  ctx.fillStyle = C.sidewalk;
  for (const i of roads) paintRoadTile(ctx, game, i, 3.5, 8);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (const i of roads) paintRoadTile(ctx, game, i, 8.5, 6);

  // 3. The road itself, coloured by how full it is.
  for (const i of roads) {
    const u = util[i];
    const closed = game.blocked.has(i);
    let colour: string = C.road;
    if (closed) colour = '#6b5a3a';
    else if (u >= CONFIG.traffic.jamAt) colour = C.roadJam;
    else if (u > CONFIG.traffic.warnAt) {
      const k = (u - CONFIG.traffic.warnAt) / (CONFIG.traffic.jamAt - CONFIG.traffic.warnAt);
      colour = mix(C.road, C.roadWarn, Math.min(1, k));
    } else if (u > 0.3) {
      colour = mix(C.road, C.roadWarn, (u - 0.3) * 0.5);
    }
    ctx.fillStyle = colour;
    paintRoadTile(ctx, game, i, 8, 6);
  }

  // 4. Markings: a dashed centre line along straights, a plain patch at junctions.
  ctx.strokeStyle = 'rgba(233,227,196,0.5)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 7]);
  ctx.beginPath();
  for (const i of roads) {
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const [up, right, down, left] = roadLinks(game, i);
    const ends = Number(up) + Number(right) + Number(down) + Number(left);
    if (ends > 2) continue;
    if (up && down && !left && !right) {
      ctx.moveTo(x + TS / 2, y);
      ctx.lineTo(x + TS / 2, y + TS);
    } else if (left && right && !up && !down) {
      ctx.moveTo(x, y + TS / 2);
      ctx.lineTo(x + TS, y + TS / 2);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Zebra stripes where a road meets a dead end, and a dot at every junction.
  for (const i of roads) {
    const [up, right, down, left] = roadLinks(game, i);
    const ends = Number(up) + Number(right) + Number(down) + Number(left);
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    if (ends > 2) {
      ctx.fillStyle = 'rgba(233,227,196,0.14)';
      ctx.beginPath();
      ctx.arc(x + TS / 2, y + TS / 2, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Jams breathe, so a bad corner catches the eye from across the map.
  for (const i of roads) {
    if (util[i] < CONFIG.traffic.jamAt) continue;
    const pulse = 0.18 + Math.sin(st.timeMs / 420 + i) * 0.1;
    ctx.fillStyle = `rgba(255,90,70,${pulse})`;
    paintRoadTile(ctx, game, i, 4, 8);
  }

  // 6. Street lamps, on every third tile of the network.
  for (const i of roads) {
    if ((tx(i) + ty(i) * 2) % 3 !== 0) continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const [, , , left] = roadLinks(game, i);
    const lx = left ? x + 6 : x + TS - 6;
    const ly = y + 7;
    if (st.nightK > 0.22) {
      const glow = lampGlow();
      if (glow) {
        ctx.globalAlpha = Math.min(1, (st.nightK - 0.22) * 2.2);
        ctx.drawImage(glow, lx - 34, ly - 30);
        ctx.globalAlpha = 1;
      }
    }
    ctx.fillStyle = '#3a4150';
    ctx.fillRect(lx - 0.9, ly - 5, 1.8, 11);
    ctx.fillStyle = st.nightK > 0.22 ? '#ffe49a' : '#cfd6e0';
    ctx.beginPath();
    ctx.ellipse(lx, ly - 6, 2.6, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The pool of light under a lamp, painted once and reused. */
let lampSprite: HTMLCanvasElement | null = null;
function lampGlow(): HTMLCanvasElement | null {
  if (lampSprite) return lampSprite;
  const c = document.createElement('canvas');
  c.width = 68;
  c.height = 68;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(34, 34, 1, 34, 34, 34);
  grad.addColorStop(0, 'rgba(255,224,150,0.32)');
  grad.addColorStop(1, 'rgba(255,224,150,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 68, 68);
  lampSprite = c;
  return lampSprite;
}

/** Blend two colours; k = 0 gives the first. */
function mix(a: string, b: string, k: number): string {
  const [r1, g1, b1] = parseColor(a);
  const [r2, g2, b2] = parseColor(b);
  return `rgb(${clamp255(r1 * (1 - k) + r2 * k)},${clamp255(g1 * (1 - k) + g2 * k)},${clamp255(b1 * (1 - k) + b2 * k)})`;
}

// ------------------------------------------------------------------ buildings

/** All non-road buildings, with their pop-in animation and their signs of life. */
export function drawBuildings(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = game.tiles[i].building;
    if (!kind || kind === 'road') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;

    const bornAt = st.built.get(i);
    let scale = 1;
    if (bornAt !== undefined) {
      const k = Math.min(1, (st.timeMs - bornAt) / 380);
      // Overshoot then settle: the small bounce that makes placing feel solid.
      scale = k >= 1 ? 1 : 0.4 + 0.74 * k + Math.sin(k * Math.PI) * 0.18;
    }

    ctx.save();
    ctx.translate(x + TS / 2, y + TS * 0.64);
    ctx.scale(scale, scale);
    ctx.translate(-TS / 2, -TS * 0.64);
    drawBuilding(ctx, kind, TS, {
      occupancy: game.tiles[i].occupancy,
      capacity: BUILDINGS[kind].residents ?? 0,
      night: st.nightK,
      time: st.timeMs + i * 37,
      variant: game.tiles[i].variant + i,
    });
    ctx.restore();

    const residents = BUILDINGS[kind].residents;
    if (residents && game.tiles[i].occupancy > 0) {
      const evening = st.hour > 17 ? Math.min(1, (st.hour - 17) / 2) : st.hour < 9 ? 0.7 : 0.12;
      drawSmoke(ctx, x + TS * 0.7, y + TS * 0.16, st.timeMs, (i % 11) / 11, evening * scale);
      const jobless = game.joblessAt(i);
      if (jobless > 0) drawUnsettled(ctx, x, y, st.timeMs, jobless);
    }

    if (!game.hasRoadAccess(i)) drawWarning(ctx, x, y, st.timeMs);
  }
}

/** A small, quiet sign that a household is thinking about leaving. */
function drawUnsettled(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, n: number): void {
  const k = 0.45 + Math.sin(time / 900) * 0.12;
  ctx.save();
  ctx.globalAlpha = Math.min(0.85, k + n * 0.08);
  ctx.fillStyle = '#b08a57';
  roundRect(ctx, x + 6, y + TS - 13, 8, 7, 1.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,20,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 6, y + TS - 9.5);
  ctx.lineTo(x + 14, y + TS - 9.5);
  ctx.stroke();
  ctx.restore();
}

function drawWarning(ctx: CanvasRenderingContext2D, x: number, y: number, time: number): void {
  const bob = Math.sin(time / 420) * 1.5;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#ff5a4e';
  ctx.beginPath();
  ctx.arc(x + TS - 9, y + 8 + bob, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 9px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', x + TS - 9, y + 8.6 + bob);
}

interface BuildingArt {
  occupancy?: number;
  capacity?: number;
  night?: number;
  time?: number;
  /** The tile's own variant, so a row of houses is not a row of clones. */
  variant?: number;
  /** Skip the ground shadow, for menu icons. */
  flat?: boolean;
}

/**
 * One building, drawn into a size × size box at the origin.
 *
 * Every kind gets a shadow, a dark plate and art lifted a few pixels off it, so
 * it stands up; past that each has its own silhouette — a pitched roof and a
 * chimney, a parapet and a water tank, an awning, a canopy over a stairwell.
 * Shared by the map and the build menu, so the icons always match the city.
 */
export function drawBuilding(
  ctx: CanvasRenderingContext2D,
  kind: BuildingKind,
  size: number,
  art: BuildingArt = {},
): void {
  const s = size;
  const u = s / 44; // the art was drawn at 44px
  const night = art.night ?? 0;
  const v = art.variant ?? 1;
  const tint = (v % 3) * 8 - 8;
  const base = shade(C[kind as keyof typeof C] as string, tint);
  const lift = 3.5 * u;
  const time = art.time ?? 0;
  const lit = night > 0.3;
  /** Window colour: lit from inside once the light goes. */
  const win = (on: boolean): string => (on && lit ? '#ffe9a8' : 'rgba(228,244,255,0.82)');

  if (!art.flat) {
    ctx.fillStyle = 'rgba(14,32,18,0.3)';
    ctx.beginPath();
    ctx.ellipse(s / 2 + 2 * u, s - 6.5 * u, s * 0.4, s * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The shaded side of the block, peeking out below the lifted art.
  if (kind !== 'park' && kind !== 'waterworks' && kind !== 'bus') {
    ctx.fillStyle = shade(base, -52);
    roundRect(ctx, 7 * u, 13 * u, s - 14 * u, s - 17 * u, 5 * u);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(0, -lift);

  switch (kind) {
    case 'house': {
      // A path to the door and a hedge along the front: enough garden to read.
      ctx.fillStyle = '#d3c6a8';
      ctx.fillRect(s / 2 - 2.5 * u, s - 12 * u, 5 * u, 10 * u);
      ctx.fillStyle = 'rgba(74,138,62,0.75)';
      roundRect(ctx, 5 * u, s - 13 * u, 10 * u, 4 * u, 2 * u);
      ctx.fill();
      roundRect(ctx, s - 15 * u, s - 13 * u, 10 * u, 4 * u, 2 * u);
      ctx.fill();

      const bodyTop = 18 * u;
      ctx.fillStyle = base;
      roundRect(ctx, 7 * u, bodyTop, s - 14 * u, s - 28 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(7 * u, bodyTop, s - 14 * u, 2 * u);
      // Pitched roof with a ridge and an overhang.
      const roof = shade(v % 2 === 0 ? C.roofWarm : C.roofTile, tint + 14);
      ctx.fillStyle = roof;
      ctx.beginPath();
      ctx.moveTo(4 * u, bodyTop + 1.5 * u);
      ctx.lineTo(s / 2, 6.5 * u);
      ctx.lineTo(s - 4 * u, bodyTop + 1.5 * u);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(4 * u, bodyTop + 1.5 * u);
      ctx.lineTo(s / 2, 6.5 * u);
      ctx.lineTo(s / 2, bodyTop + 1.5 * u);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1 * u;
      ctx.beginPath();
      ctx.moveTo(s / 2, 6.5 * u);
      ctx.lineTo(s / 2, bodyTop + 1.5 * u);
      ctx.stroke();
      // Chimney.
      ctx.fillStyle = shade(roof, -34);
      ctx.fillRect(s - 16 * u, 8 * u, 4.5 * u, 8 * u);

      // Door and two windows; the windows light up as people move in.
      const filled = (art.capacity ?? 0) > 0 ? (art.occupancy ?? 0) / (art.capacity ?? 1) : 0;
      ctx.fillStyle = shade(base, -52);
      roundRect(ctx, s / 2 - 3.2 * u, s - 19 * u, 6.4 * u, 9 * u, 1 * u);
      ctx.fill();
      for (const [wx, on] of [[10.5 * u, filled > 0.2], [s - 17 * u, filled > 0.7]] as [number, boolean][]) {
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillRect(wx - 0.8 * u, 22.2 * u, 7.6 * u, 6.6 * u);
        ctx.fillStyle = win(on);
        ctx.fillRect(wx, 23 * u, 6 * u, 5 * u);
      }
      break;
    }

    case 'apartment': {
      const top = 7 * u;
      ctx.fillStyle = base;
      roundRect(ctx, 7 * u, top, s - 14 * u, s - top - 9 * u, 2.5 * u);
      ctx.fill();
      // Parapet and a water tank on the roof.
      ctx.fillStyle = shade(base, 28);
      ctx.fillRect(6 * u, top - 1.5 * u, s - 12 * u, 3 * u);
      ctx.fillStyle = shade(C.roofSlate, 10);
      ctx.fillRect(s - 17 * u, top - 6 * u, 7 * u, 5 * u);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(s - 13 * u, top, 6 * u, s - top - 9 * u);

      // Window grid with balcony rails: the signature of a block of flats.
      const cap = art.capacity ?? 16;
      const occ = art.occupancy ?? 0;
      let n = 0;
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 3; col++) {
          const wx = 11 * u + col * 7.5 * u;
          const wy = 11.5 * u + row * 6.2 * u;
          const on = (n / 12) * cap < occ;
          n++;
          ctx.fillStyle = win(on);
          ctx.fillRect(wx, wy, 5 * u, 3.6 * u);
          ctx.fillStyle = 'rgba(0,0,0,0.2)';
          ctx.fillRect(wx, wy + 3.6 * u, 5 * u, 0.9 * u);
        }
      }
      ctx.fillStyle = shade(base, -58);
      roundRect(ctx, s / 2 - 4 * u, s - 16 * u, 8 * u, 7 * u, 1 * u);
      ctx.fill();
      break;
    }

    case 'office': {
      // A pale tower of glass with a setback top: the tallest silhouette here.
      const skin = mix(base, '#e9f2fb', 0.2);
      ctx.fillStyle = skin;
      roundRect(ctx, 6 * u, 9 * u, s - 12 * u, s - 18 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = mix(base, '#ffffff', 0.55);
      roundRect(ctx, 11 * u, 3.5 * u, s - 22 * u, 7 * u, 1.5 * u);
      ctx.fill();
      // Parapet line where the setback meets the tower.
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(6 * u, 9 * u, s - 12 * u, 1.6 * u);

      // Bands of glazing with thin mullions between them.
      for (let row = 0; row < 4; row++) {
        const wy = 12 * u + row * 5.6 * u;
        ctx.fillStyle = 'rgba(22,48,72,0.55)';
        ctx.fillRect(8 * u, wy - 0.6 * u, s - 16 * u, 4.8 * u);
        for (let col = 0; col < 4; col++) {
          const on = lit && (row + col) % 3 !== 0;
          ctx.fillStyle = on ? '#ffe3a0' : C.glass;
          ctx.fillRect(9 * u + col * 6.6 * u, wy, 5.2 * u, 3.6 * u);
        }
      }

      // A sheen across the glass, and the plant on the roof.
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath();
      ctx.moveTo(7 * u, 31 * u);
      ctx.lineTo(s - 7 * u, 14 * u);
      ctx.lineTo(s - 7 * u, 18 * u);
      ctx.lineTo(7 * u, 35 * u);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = shade(C.roofSlate, 26);
      ctx.fillRect(14 * u, 0.5 * u, 5 * u, 3 * u);
      ctx.fillRect(22 * u, 1.5 * u, 3.5 * u, 2 * u);
      ctx.fillStyle = shade(base, -40);
      roundRect(ctx, s / 2 - 5 * u, s - 13 * u, 10 * u, 4 * u, 1 * u);
      ctx.fill();
      break;
    }

    case 'shop': {
      ctx.fillStyle = base;
      roundRect(ctx, 6 * u, 14 * u, s - 12 * u, s - 23 * u, 2 * u);
      ctx.fill();
      // Sign board above a striped awning over a wide display window.
      ctx.fillStyle = '#f3ead6';
      roundRect(ctx, 8 * u, 8.5 * u, s - 16 * u, 6.5 * u, 1.5 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -18);
      ctx.fillRect(11 * u, 10.6 * u, s - 22 * u, 2.4 * u);
      if (lit) {
        ctx.fillStyle = 'rgba(255,233,168,0.5)';
        roundRect(ctx, 8 * u, 8.5 * u, s - 16 * u, 6.5 * u, 1.5 * u);
        ctx.fill();
      }

      const stripeW = 4 * u;
      for (let k = 0; k < 7; k++) {
        ctx.fillStyle = k % 2 === 0 ? '#f5f1e6' : shade(base, -24);
        ctx.fillRect(5 * u + k * stripeW, 19 * u, stripeW, 5 * u);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(5 * u, 24 * u, s - 10 * u, 1.5 * u);

      ctx.fillStyle = win(true);
      ctx.fillRect(10 * u, 27 * u, s - 26 * u, 8 * u);
      ctx.fillStyle = shade(base, -58);
      ctx.fillRect(s - 15 * u, 27 * u, 7 * u, 8 * u);
      // Crates on the pavement.
      ctx.fillStyle = '#b48a56';
      ctx.fillRect(8 * u, s - 11 * u, 5 * u, 4 * u);
      ctx.fillRect(13.5 * u, s - 10 * u, 4 * u, 3 * u);
      break;
    }

    case 'park': {
      // Lawn, winding path, pond, planting, a bench and a lamp. No faces.
      ctx.fillStyle = base;
      roundRect(ctx, 2 * u, 4 * u, s - 4 * u, s - 8 * u, 7 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -22);
      roundRect(ctx, 2 * u, 4 * u, s - 4 * u, s - 8 * u, 7 * u);
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#d9cba6';
      ctx.beginPath();
      ctx.moveTo(2 * u, 30 * u);
      ctx.quadraticCurveTo(s / 2, 20 * u, s + 2 * u, 28 * u);
      ctx.lineTo(s + 2 * u, 33 * u);
      ctx.quadraticCurveTo(s / 2, 25 * u, 2 * u, 35 * u);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = C.water[0];
      ctx.beginPath();
      ctx.ellipse(13 * u, 15 * u, 7 * u, 4.5 * u, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(10 * u, 13.5 * u, 4 * u, 1 * u);
      ctx.restore();

      for (const [px, py, r] of [[30 * u, 14 * u, 6 * u], [34 * u, 30 * u, 5 * u], [11 * u, 32 * u, 4.5 * u]]) {
        const lean = sway(time, px) * 1.2;
        ctx.fillStyle = 'rgba(20,50,20,0.25)';
        ctx.beginPath();
        ctx.ellipse(px + 1.5 * u, py + 3 * u, r, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.trunk;
        ctx.fillRect(px - 1 * u, py - 1 * u, 2 * u, 4 * u);
        ctx.fillStyle = C.tree;
        ctx.beginPath();
        ctx.arc(px + lean, py - 2.5 * u, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.treeLight;
        ctx.beginPath();
        ctx.arc(px + lean - r * 0.3, py - 3.4 * u, r * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      // Bench.
      ctx.fillStyle = '#8a6a44';
      ctx.fillRect(20 * u, 34 * u, 9 * u, 2.2 * u);
      ctx.fillStyle = '#6d5436';
      ctx.fillRect(20 * u, 36 * u, 1.6 * u, 2 * u);
      ctx.fillRect(27.4 * u, 36 * u, 1.6 * u, 2 * u);
      break;
    }

    case 'metro': {
      ctx.fillStyle = shade(base, -30);
      roundRect(ctx, 6 * u, 13 * u, s - 12 * u, s - 21 * u, 3 * u);
      ctx.fill();
      // Stairs going down, a canopy over them, and a totem sign.
      ctx.fillStyle = '#2d3344';
      roundRect(ctx, 11 * u, 20 * u, s - 22 * u, 14 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = '#4a5368';
      for (let k = 0; k < 4; k++) ctx.fillRect(11 * u, (21 + k * 3.2) * u, s - 22 * u, 1.6 * u);
      ctx.fillStyle = base;
      roundRect(ctx, 8 * u, 11 * u, s - 16 * u, 7 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(8 * u, 11 * u, s - 16 * u, 2 * u);
      ctx.fillStyle = lit ? '#ffe9a8' : '#ffffff';
      ctx.font = `bold ${13 * u}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('M', s / 2, 15 * u);
      ctx.fillStyle = '#d6dbe6';
      ctx.fillRect(9 * u, 34 * u, s - 18 * u, 1.6 * u);
      break;
    }

    case 'bus': {
      // A shelter: glass back, flat roof, a bench and a pole with a sign.
      ctx.fillStyle = 'rgba(90,100,115,0.3)';
      roundRect(ctx, 7 * u, 18 * u, s - 14 * u, s - 27 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(190,230,240,0.55)';
      ctx.fillRect(9 * u, 20 * u, s - 18 * u, 9 * u);
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 14 * u, s - 10 * u, 5 * u, 1.5 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fillRect(5 * u, 14 * u, s - 10 * u, 1.6 * u);
      ctx.fillStyle = '#8a6a44';
      ctx.fillRect(11 * u, 30 * u, s - 22 * u, 2.2 * u);
      ctx.fillStyle = '#4b5365';
      ctx.fillRect(s - 11 * u, 12 * u, 1.8 * u, 22 * u);
      ctx.fillStyle = lit ? '#ffe9a8' : '#eef3f8';
      roundRect(ctx, s - 15 * u, 10 * u, 9 * u, 6 * u, 1.5 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -60);
      roundRect(ctx, s - 13.5 * u, 12 * u, 6 * u, 2.5 * u, 0.8 * u);
      ctx.fill();
      break;
    }

    case 'waterworks': {
      // A round tank, a pump house and the pipe between them.
      ctx.fillStyle = 'rgba(60,80,100,0.25)';
      roundRect(ctx, 4 * u, 12 * u, s - 8 * u, s - 18 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -22);
      ctx.beginPath();
      ctx.arc(16 * u, 24 * u, 10 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(base, 26);
      ctx.beginPath();
      ctx.arc(16 * u, 24 * u, 7 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.ellipse(13 * u, 21 * u, 3.4 * u, 2 * u, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9aa6b4';
      ctx.fillRect(25 * u, 22 * u, 10 * u, 3 * u);
      ctx.fillStyle = shade(C.roofSlate, 14);
      roundRect(ctx, 28 * u, 25 * u, 11 * u, 12 * u, 1.5 * u);
      ctx.fill();
      ctx.fillStyle = lit ? '#ffe9a8' : '#dce7f0';
      ctx.fillRect(30 * u, 28 * u, 7 * u, 4 * u);
      break;
    }

    case 'road': {
      ctx.fillStyle = C.roadEdge;
      roundRect(ctx, 3 * u, 3 * u, s - 6 * u, s - 6 * u, 7 * u);
      ctx.fill();
      ctx.fillStyle = C.sidewalk;
      roundRect(ctx, 5 * u, 5 * u, s - 10 * u, s - 10 * u, 6 * u);
      ctx.fill();
      ctx.fillStyle = C.road;
      roundRect(ctx, 9 * u, 3 * u, s - 18 * u, s - 6 * u, 2 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(233,227,196,0.65)';
      ctx.lineWidth = 1.8 * u;
      ctx.setLineDash([4 * u, 5 * u]);
      ctx.beginPath();
      ctx.moveTo(s / 2, 5 * u);
      ctx.lineTo(s / 2, s - 5 * u);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
  }

  ctx.restore();
}

// --------------------------------------------------------------------- cursor

/** Hover ghost, validity tint, aura ring, and which homes an aura would reach. */
export function drawCursor(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  if (st.hover === null) return;
  const i = st.hover;
  const x = tx(i) * TS;
  const y = ty(i) * TS;
  const breathe = 0.75 + Math.sin(st.timeMs / 340) * 0.25;

  if (st.erasing) {
    const ok = game.canRemove(i);
    ctx.save();
    ctx.globalAlpha = ok ? breathe : 0.4;
    ctx.strokeStyle = ok ? '#ff6a5e' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 3;
    roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 9);
    ctx.stroke();
    if (ok) {
      ctx.fillStyle = 'rgba(255,90,78,0.18)';
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const kind = st.selected;
  if (!kind) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 9);
    ctx.stroke();
    return;
  }

  const check = game.canPlace(i, kind);
  const def = BUILDINGS[kind];
  const radius = def.auraRadius ?? def.reliefRadius;

  // Everything the new building would reach, so the choice is visible before it is paid for.
  if (radius && st.showAura && check.ok) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    const x0 = (tx(i) - radius) * TS;
    const y0 = (ty(i) - radius) * TS;
    roundRect(ctx, x0, y0, (radius * 2 + 1) * TS, (radius * 2 + 1) * TS, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    for (let j = 0; j < TILE_COUNT; j++) {
      const other = game.tiles[j].building;
      if (!other || !BUILDINGS[other].residents) continue;
      if (tileDist(i, j) > radius) continue;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx(j) * TS + TS / 2, ty(j) * TS + TS / 2, TS * 0.36, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  if (check.ok) {
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.translate(x, y);
    drawBuilding(ctx, kind, TS, { occupancy: 1, capacity: 5, night: st.nightK, time: st.timeMs });
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(224,73,63,0.28)';
    roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 9);
    ctx.fill();
  }

  ctx.save();
  ctx.globalAlpha = check.ok ? breathe : 1;
  ctx.strokeStyle = check.ok ? '#ffffff' : '#ff6a5e';
  ctx.lineWidth = 3;
  roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 9);
  ctx.stroke();
  ctx.restore();
}

/** Warm evening into cool night, washed over the whole view. */
export function drawDayNight(
  ctx: CanvasRenderingContext2D,
  nightK: number,
  w: number,
  h: number,
): void {
  if (nightK <= 0.01) return;
  // A touch of gold as the light goes, then blue once it has gone.
  const dusk = Math.max(0, 1 - Math.abs(nightK - 0.45) / 0.45);
  if (dusk > 0) {
    ctx.fillStyle = `rgba(255,170,90,${0.13 * dusk})`;
    ctx.fillRect(0, 0, w, h);
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, `rgba(10,22,58,${0.52 * nightK})`);
  g.addColorStop(1, `rgba(30,16,58,${0.4 * nightK})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(4,8,18,${0.35 + 0.25 * nightK})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

export { idx };
