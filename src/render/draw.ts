import { drawSmoke, sway } from './ambience';
import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { TILE_COUNT, idx, inBounds, neighbors4, tileDist, tx, ty } from '../sim/grid';
import type { Game } from '../sim/game';
import { roadBand } from '../sim/traffic';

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

const shade = (hex: string, amount: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (n & 255) + amount));
  return `rgb(${r},${g},${b})`;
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
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#6fae52';
  roundRect(ctx, -6, -6, MAP_W + 12, MAP_H + 12, 18);
  ctx.fill();
  ctx.restore();
}

/** Ground, water, shoreline, trees and ruins. */
export function drawTerrain(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const tiles = game.tiles;

  for (let i = 0; i < TILE_COUNT; i++) {
    const t = tiles[i];
    const x = tx(i) * TS;
    const y = ty(i) * TS;

    if (t.terrain === 'water') {
      drawWater(ctx, x, y, i, st.timeMs);
      continue;
    }

    // Three close tones scattered by the tile's own variant: texture without a chessboard.
    const tone = (t.variant + tx(i) * 3 + ty(i) * 5) % 3;
    ctx.fillStyle = tone === 0 ? C.grass[0] : tone === 1 ? C.grass[1] : shade(C.grass[0], -6);
    ctx.fillRect(x, y, TS, TS);

    // A faint patch of lighter grass, so large fields are not flat.
    if ((t.variant + tx(i)) % 4 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.beginPath();
      ctx.ellipse(x + TS * 0.55, y + TS * 0.45, TS * 0.3, TS * 0.22, 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (t.lowLying) {
      ctx.fillStyle = 'rgba(70,150,200,0.07)';
      ctx.fillRect(x, y, TS, TS);
    }
  }

  // Sand where land meets water, drawn on the land side.
  ctx.fillStyle = 'rgba(240,226,170,0.85)';
  for (let i = 0; i < TILE_COUNT; i++) {
    if (tiles[i].terrain === 'water') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const w = 5;
    if (isWater(game, tx(i), ty(i) - 1)) ctx.fillRect(x, y, TS, w);
    if (isWater(game, tx(i), ty(i) + 1)) ctx.fillRect(x, y + TS - w, TS, w);
    if (isWater(game, tx(i) - 1, ty(i))) ctx.fillRect(x, y, w, TS);
    if (isWater(game, tx(i) + 1, ty(i))) ctx.fillRect(x + TS - w, y, w, TS);
  }

  for (let i = 0; i < TILE_COUNT; i++) {
    const t = tiles[i];
    if (t.flooded) {
      const shimmer = 0.34 + Math.sin(st.timeMs / 500 + i) * 0.06;
      ctx.fillStyle = `rgba(56,132,206,${shimmer})`;
      ctx.fillRect(tx(i) * TS, ty(i) * TS, TS, TS);
    }
    if (t.building) continue;
    if (t.terrain === 'tree') drawTrees(ctx, tx(i) * TS, ty(i) * TS, t.variant, st.timeMs, i);
    if (t.terrain === 'ruin') drawRuin(ctx, tx(i) * TS, ty(i) * TS, t.variant);
  }

  // Grid, barely there: enough to count tiles by, not enough to notice.
  ctx.strokeStyle = C.gridLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < CONFIG.grid.w; x++) {
    ctx.moveTo(x * TS, 0);
    ctx.lineTo(x * TS, MAP_H);
  }
  for (let y = 1; y < CONFIG.grid.h; y++) {
    ctx.moveTo(0, y * TS);
    ctx.lineTo(MAP_W, y * TS);
  }
  ctx.stroke();
}

const isWater = (game: Game, x: number, y: number): boolean =>
  inBounds(x, y) && game.tiles[idx(x, y)].terrain === 'water';

function drawWater(ctx: CanvasRenderingContext2D, x: number, y: number, i: number, time: number): void {
  const wave = Math.sin(time / 1100 + (tx(i) * 0.7 + ty(i) * 0.5)) * 0.5 + 0.5;
  ctx.fillStyle = C.water[1];
  ctx.fillRect(x, y, TS, TS);
  ctx.fillStyle = `rgba(120,215,245,${0.1 + wave * 0.16})`;
  ctx.fillRect(x, y, TS, TS);
  // Two slow glints, offset per tile, so the lake moves without flickering.
  ctx.fillStyle = `rgba(255,255,255,${0.1 + wave * 0.2})`;
  ctx.fillRect(x + 7, y + TS * 0.32 + wave * 3, TS * 0.42, 2);
  ctx.fillRect(x + TS * 0.46, y + TS * 0.66 - wave * 3, TS * 0.3, 2);
}

function drawTrees(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  v: number,
  time: number,
  i: number,
): void {
  const spots = [
    [0.32, 0.38, 0.18],
    [0.65, 0.55, 0.21],
    [0.44, 0.7, 0.15],
  ];
  for (let k = 0; k < spots.length; k++) {
    const [fx, fy, fr] = spots[(k + v) % spots.length];
    // The same breeze crosses every tree, a beat apart.
    const lean = sway(time, i * 0.21 + k) * 1.5;
    ctx.fillStyle = 'rgba(24,56,26,0.2)';
    ctx.beginPath();
    ctx.ellipse(x + fx * TS + 2, y + fy * TS + 3.5, fr * TS, fr * TS * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = k === 1 ? shade(C.tree, 16) : C.tree;
    ctx.beginPath();
    ctx.arc(x + fx * TS + lean, y + fy * TS, fr * TS, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.arc(x + fx * TS + lean - fr * TS * 0.3, y + fy * TS - fr * TS * 0.35, fr * TS * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRuin(ctx: CanvasRenderingContext2D, x: number, y: number, v: number): void {
  ctx.fillStyle = 'rgba(22,34,22,0.18)';
  roundRect(ctx, x + 9, y + 13, TS - 18, TS - 20, 3);
  ctx.fill();
  ctx.fillStyle = C.ruin;
  roundRect(ctx, x + 8, y + 10, TS - 18, TS - 20, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(ctx, x + 8, y + 10, TS - 18, 5, 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + 12, y + 16 + (v % 2) * 4, TS - 26, 3);
  ctx.fillRect(x + 14, y + 25, TS - 32, 3);
}

/** The road network: casing, surface, markings, jams and night lamps. */
export function drawRoads(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const m = game.metrics;
  const roads: number[] = [];
  for (let i = 0; i < TILE_COUNT; i++) if (game.tiles[i].building === 'road') roads.push(i);
  if (roads.length === 0) return;

  // Pass 1: a dark casing under the whole network, so junctions merge cleanly.
  ctx.fillStyle = '#39404d';
  for (const i of roads) paintRoadTile(ctx, game, i, 3);

  // Pass 2: the surface, tinted by how busy the tile is.
  for (const i of roads) {
    const band = roadBand(m.util[i] ?? 0);
    const closed = game.blocked.has(i);
    ctx.fillStyle = closed ? '#8a7340' : band === 'jam' ? C.roadJam : band === 'busy' ? C.roadWarn : C.road;
    paintRoadTile(ctx, game, i, 6);
  }

  // Pass 3: markings. Dashes along through-roads, a plain square at junctions.
  for (const i of roads) {
    const links = neighbors4(i).filter((n) => game.tiles[n].building === 'road');
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    if (links.length === 2) {
      const horizontal = links.every((n) => ty(n) === ty(i));
      const vertical = links.every((n) => tx(n) === tx(i));
      if (horizontal) {
        for (let d = 6; d < TS - 6; d += 11) ctx.fillRect(x + d, y + TS / 2 - 1, 6, 2);
      } else if (vertical) {
        for (let d = 6; d < TS - 6; d += 11) ctx.fillRect(x + TS / 2 - 1, y + d, 2, 6);
      }
    } else if (links.length >= 3) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(x + TS / 2, y + TS / 2, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Jams glow and breathe, so a bad corner catches the eye from across the map.
  const pulse = 0.4 + Math.sin(st.timeMs / 240) * 0.25;
  for (const i of m.jammedTiles) {
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = '#ff7a6c';
    ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(255,90,70,0.9)';
    ctx.shadowBlur = 14;
    roundRect(ctx, x + 4, y + 4, TS - 8, TS - 8, 8);
    ctx.stroke();
    ctx.restore();
  }

  // Closed for works.
  for (const i of game.blocked) {
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    ctx.strokeStyle = '#2b2416';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 13, y + 13);
    ctx.lineTo(x + TS - 13, y + TS - 13);
    ctx.moveTo(x + TS - 13, y + 13);
    ctx.lineTo(x + 13, y + TS - 13);
    ctx.stroke();
  }

  // Street lamps, every other tile, once the light goes.
  if (st.nightK > 0.25) {
    const glow = (st.nightK - 0.25) / 0.75;
    for (const i of roads) {
      if ((tx(i) + ty(i)) % 2 !== 0) continue;
      const cx = tx(i) * TS + TS - 7;
      const cy = ty(i) * TS + 7;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 15);
      g.addColorStop(0, `rgba(255,224,150,${0.5 * glow})`);
      g.addColorStop(1, 'rgba(255,224,150,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 15, cy - 15, 30, 30);
      ctx.fillStyle = `rgba(255,238,190,${0.85 * glow})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** One road tile plus stubs toward its road neighbours, at the given inset. */
function paintRoadTile(ctx: CanvasRenderingContext2D, game: Game, i: number, inset: number): void {
  const x = tx(i) * TS;
  const y = ty(i) * TS;
  const size = TS - inset * 2;
  roundRect(ctx, x + inset, y + inset, size, size, Math.max(3, 8 - inset));
  ctx.fill();
  for (const n of neighbors4(i)) {
    if (game.tiles[n].building !== 'road') continue;
    const dx = tx(n) - tx(i);
    const dy = ty(n) - ty(i);
    ctx.fillRect(
      x + (dx === 0 ? inset : dx > 0 ? TS - inset : 0),
      y + (dy === 0 ? inset : dy > 0 ? TS - inset : 0),
      dx === 0 ? size : inset,
      dy === 0 ? size : inset,
    );
  }
}

/** All non-road buildings, with their pop-in animation. */
export function drawBuildings(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  for (let i = 0; i < TILE_COUNT; i++) {
    const kind = game.tiles[i].building;
    if (!kind || kind === 'road') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;

    const bornAt = st.built.get(i);
    let scale = 1;
    if (bornAt !== undefined) {
      const k = Math.min(1, (st.timeMs - bornAt) / 340);
      // Overshoot then settle: the small bounce that makes placing feel solid.
      scale = k >= 1 ? 1 : 0.5 + 0.7 * k + Math.sin(k * Math.PI) * 0.14;
    }

    ctx.save();
    ctx.translate(x + TS / 2, y + TS * 0.62);
    ctx.scale(scale, scale);
    ctx.translate(-TS / 2, -TS * 0.62);
    drawBuilding(ctx, kind, TS, {
      occupancy: game.tiles[i].occupancy,
      capacity: BUILDINGS[kind].residents ?? 0,
      night: st.nightK,
      time: st.timeMs + i * 37,
      variant: game.tiles[i].variant,
    });
    ctx.restore();

    // Chimney smoke, strongest when people are home and the air is cold.
    const residents = BUILDINGS[kind].residents;
    if (residents && game.tiles[i].occupancy > 0) {
      const evening = st.hour > 17 ? Math.min(1, (st.hour - 17) / 2) : st.hour < 9 ? 0.7 : 0.12;
      drawSmoke(ctx, x + TS * 0.68, y + TS * 0.2, st.timeMs, (i % 11) / 11, evening * scale);
      // A home whose people cannot find work shows it before anyone packs.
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
  // A packing crate by the door.
  ctx.fillStyle = '#b08a57';
  roundRect(ctx, x + 7, y + TS - 13, 8, 7, 1.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,20,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 7, y + TS - 9.5);
  ctx.lineTo(x + 15, y + TS - 9.5);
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
 * A dark plate sits under the art and the art is lifted a few pixels, which
 * fakes just enough height to read as a building from above.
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
  // A few degrees of colour either way, fixed per tile: variety without a new palette.
  const tint = ((art.variant ?? 1) % 3) * 9 - 9;
  const base = shade(C[kind as keyof typeof C] as string, tint);
  const lift = 3 * u;

  if (!art.flat) {
    ctx.fillStyle = 'rgba(14,32,18,0.26)';
    ctx.beginPath();
    ctx.ellipse(s / 2 + 2 * u, s - 7 * u, s * 0.4, s * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The shaded side of the block, peeking out below the lifted art.
  if (kind !== 'park' && kind !== 'waterworks') {
    ctx.fillStyle = shade(base, -62);
    roundRect(ctx, 6 * u, 10 * u, s - 12 * u, s - 13 * u, 5 * u);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(0, -lift);

  const lit = (on: boolean) => (on && night > 0.32 ? '#ffe9a8' : 'rgba(255,255,255,0.8)');

  switch (kind) {
    case 'house': {
      ctx.fillStyle = base;
      roundRect(ctx, 7 * u, 15 * u, s - 14 * u, s - 21 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -48);
      ctx.beginPath();
      ctx.moveTo(4.5 * u, 17 * u);
      ctx.lineTo(s / 2, 5 * u);
      ctx.lineTo(s - 4.5 * u, 17 * u);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(4.5 * u, 17 * u);
      ctx.lineTo(s / 2, 5 * u);
      ctx.lineTo(s / 2, 17 * u);
      ctx.closePath();
      ctx.fill();
      const occ = art.occupancy ?? 0;
      const cap = Math.max(1, art.capacity ?? 5);
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = lit(k / 4 < occ / cap);
        roundRect(ctx, (12 + (k % 2) * 13) * u, (23 + Math.floor(k / 2) * 9) * u, 7 * u, 6 * u, 1.5 * u);
        ctx.fill();
      }
      break;
    }
    case 'apartment': {
      ctx.fillStyle = base;
      roundRect(ctx, 8 * u, 7 * u, s - 16 * u, s - 14 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, 26);
      roundRect(ctx, 8 * u, 7 * u, s - 16 * u, 6 * u, 3 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(s - 13 * u, 11 * u, 5 * u, s - 18 * u);
      const occ = art.occupancy ?? 0;
      const cap = Math.max(1, art.capacity ?? 16);
      let k = 0;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.fillStyle = lit(k / 9 < occ / cap);
          ctx.fillRect((13 + col * 7) * u, (17 + row * 8) * u, 5 * u, 5 * u);
          k++;
        }
      }
      break;
    }
    case 'office': {
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 6 * u, s - 10 * u, s - 13 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, 30);
      roundRect(ctx, 5 * u, 6 * u, s - 10 * u, 5 * u, 3 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      for (let row = 0; row < 3; row++) ctx.fillRect(9 * u, (14 + row * 7) * u, s - 18 * u, 3.4 * u);
      if (night > 0.32) {
        ctx.fillStyle = 'rgba(255,233,168,0.8)';
        ctx.fillRect(11 * u, 14 * u, 7 * u, 3.4 * u);
        ctx.fillRect(25 * u, 21 * u, 7 * u, 3.4 * u);
        ctx.fillRect(16 * u, 28 * u, 7 * u, 3.4 * u);
      }
      ctx.fillStyle = shade(base, -45);
      roundRect(ctx, 16 * u, 1.5 * u, 12 * u, 5 * u, 2 * u);
      ctx.fill();
      break;
    }
    case 'shop': {
      ctx.fillStyle = base;
      roundRect(ctx, 6 * u, 13 * u, s - 12 * u, s - 19 * u, 4 * u);
      ctx.fill();
      for (let k = 0; k < 5; k++) {
        ctx.fillStyle = k % 2 === 0 ? '#fff6ec' : shade(base, -38);
        ctx.fillRect((6 + k * 6.4) * u, 13 * u, 6.4 * u, 7 * u);
      }
      ctx.fillStyle = shade(base, -52);
      roundRect(ctx, 11 * u, 5.5 * u, s - 22 * u, 6 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = lit(true);
      roundRect(ctx, 15 * u, 24 * u, 14 * u, 10 * u, 1.5 * u);
      ctx.fill();
      break;
    }
    case 'park': {
      ctx.fillStyle = base;
      roundRect(ctx, 4 * u, 5 * u, s - 8 * u, s - 10 * u, 10 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      roundRect(ctx, 4 * u, 5 * u, s - 8 * u, (s - 10 * u) / 2, 10 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,248,230,0.55)';
      ctx.lineWidth = 2.6 * u;
      ctx.beginPath();
      ctx.moveTo(7 * u, 31 * u);
      ctx.quadraticCurveTo(22 * u, 19 * u, 37 * u, 29 * u);
      ctx.stroke();
      for (const [cx, cy, r] of [
        [13, 15, 5],
        [30, 13, 6.2],
        [21, 32, 4.4],
      ]) {
        ctx.fillStyle = 'rgba(20,60,30,0.18)';
        ctx.beginPath();
        ctx.arc(cx * u + 1.5 * u, cy * u + 2 * u, r * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = shade(base, -46);
        ctx.beginPath();
        ctx.arc(cx * u, cy * u, r * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.arc(cx * u - r * u * 0.3, cy * u - r * u * 0.3, r * u * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'metro': {
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 7 * u, s - 10 * u, s - 15 * u, 6 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, 32);
      roundRect(ctx, 5 * u, 7 * u, s - 10 * u, 6 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.font = `bold ${17 * u}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('M', s / 2, s / 2 + 1.5 * u);
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillRect(10 * u, 30 * u, s - 20 * u, 2.6 * u);
      break;
    }
    case 'bus': {
      ctx.fillStyle = shade(base, -34);
      roundRect(ctx, 7 * u, 25 * u, s - 14 * u, 9 * u, 3 * u);
      ctx.fill();
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 11 * u, s - 10 * u, 12 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, 30);
      roundRect(ctx, 5 * u, 11 * u, s - 10 * u, 4 * u, 3 * u);
      ctx.fill();
      ctx.fillStyle = lit(true);
      ctx.fillRect(10 * u, 16 * u, 10 * u, 5 * u);
      ctx.fillRect(24 * u, 16 * u, 10 * u, 5 * u);
      break;
    }
    case 'waterworks': {
      ctx.fillStyle = shade(base, -30);
      roundRect(ctx, 4 * u, 5 * u, s - 8 * u, s - 10 * u, 11 * u);
      ctx.fill();
      ctx.fillStyle = base;
      roundRect(ctx, 7 * u, 8 * u, s - 14 * u, s - 16 * u, 9 * u);
      ctx.fill();
      const t = (art.time ?? 0) / 600;
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = `rgba(255,255,255,${0.55 - k * 0.15})`;
        ctx.lineWidth = 1.8 * u;
        ctx.beginPath();
        ctx.arc(s / 2, s / 2 - 1 * u, (5 + k * 4.5 + (Math.sin(t + k) + 1) * 1.6) * u, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'road': {
      ctx.fillStyle = C.road;
      roundRect(ctx, 4 * u, 4 * u, s - 8 * u, s - 8 * u, 6 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 2 * u;
      ctx.setLineDash([4 * u, 4 * u]);
      ctx.beginPath();
      ctx.moveTo(s / 2, 7 * u);
      ctx.lineTo(s / 2, s - 7 * u);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
  }

  ctx.restore();
}

/** Hover ghost, validity tint, aura ring, and which homes an aura would reach. */
export function drawCursor(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  if (st.hover === null) return;
  const i = st.hover;
  const x = tx(i) * TS;
  const y = ty(i) * TS;
  const breathe = 0.75 + Math.sin(st.timeMs / 320) * 0.25;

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
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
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
    ctx.fillStyle = `rgba(255,170,90,${0.12 * dusk})`;
    ctx.fillRect(0, 0, w, h);
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, `rgba(10,22,58,${0.52 * nightK})`);
  g.addColorStop(1, `rgba(30,16,58,${0.4 * nightK})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // A soft vignette keeps the eye on the middle of the board.
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${0.3 + 0.2 * nightK})`);
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

export { idx };
