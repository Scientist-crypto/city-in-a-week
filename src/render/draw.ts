import { BUILDINGS, CONFIG, type BuildingKind } from '../config';
import { TILE_COUNT, idx, neighbors4, tx, ty } from '../sim/grid';
import type { Game } from '../sim/game';
import { roadBand } from '../sim/traffic';

const TS = CONFIG.tileSize;
const C = CONFIG.colors;

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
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
  /** 0 = daylight, 1 = deep night. */
  nightK: number;
  hover: number | null;
  /** Tile index to build time, for the pop-in animation. */
  built: Map<number, number>;
  selected: BuildingKind | null;
  showAura: boolean;
  erasing: boolean;
}

/** Ground, water, trees, ruins. */
export function drawTerrain(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  for (let i = 0; i < TILE_COUNT; i++) {
    const t = game.tiles[i];
    const x = tx(i) * TS;
    const y = ty(i) * TS;

    if (t.terrain === 'water') {
      const wave = Math.sin(st.timeMs / 900 + (tx(i) + ty(i)) * 0.6) * 0.5 + 0.5;
      ctx.fillStyle = wave > 0.5 ? C.water[0] : C.water[1];
      ctx.fillRect(x, y, TS, TS);
      ctx.globalAlpha = 0.18 * wave;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 6, y + TS * 0.3 + wave * 4, TS - 12, 2);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = (tx(i) + ty(i)) % 2 === 0 ? C.grass[0] : C.grass[1];
      ctx.fillRect(x, y, TS, TS);
      if (t.lowLying) {
        ctx.fillStyle = 'rgba(70,150,200,0.10)';
        ctx.fillRect(x, y, TS, TS);
      }
    }

    if (t.flooded) {
      ctx.fillStyle = 'rgba(60,140,210,0.42)';
      ctx.fillRect(x, y, TS, TS);
    }

    if (!t.building) {
      if (t.terrain === 'tree') drawTrees(ctx, x, y, t.variant);
      if (t.terrain === 'ruin') drawRuin(ctx, x, y, t.variant);
    }
  }

  // Grid lines, faint, so the eye can still count tiles.
  ctx.strokeStyle = C.gridLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= CONFIG.grid.w; x++) {
    ctx.moveTo(x * TS, 0);
    ctx.lineTo(x * TS, CONFIG.grid.h * TS);
  }
  for (let y = 0; y <= CONFIG.grid.h; y++) {
    ctx.moveTo(0, y * TS);
    ctx.lineTo(CONFIG.grid.w * TS, y * TS);
  }
  ctx.stroke();
}

function drawTrees(ctx: CanvasRenderingContext2D, x: number, y: number, v: number): void {
  const spots = [
    [0.33, 0.36, 0.17],
    [0.64, 0.56, 0.2],
    [0.4, 0.68, 0.14],
  ];
  for (let k = 0; k < spots.length; k++) {
    const [fx, fy, fr] = spots[(k + v) % spots.length];
    ctx.fillStyle = 'rgba(20,50,20,0.18)';
    ctx.beginPath();
    ctx.arc(x + fx * TS + 1.5, y + fy * TS + 2.5, fr * TS, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = k === 1 ? shade(C.tree, 14) : C.tree;
    ctx.beginPath();
    ctx.arc(x + fx * TS, y + fy * TS, fr * TS, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRuin(ctx: CanvasRenderingContext2D, x: number, y: number, v: number): void {
  ctx.fillStyle = 'rgba(20,30,20,0.16)';
  roundRect(ctx, x + 9, y + 12, TS - 18, TS - 20, 3);
  ctx.fill();
  ctx.fillStyle = C.ruin;
  roundRect(ctx, x + 8, y + 10, TS - 18, TS - 20, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(x + 12, y + 14 + (v % 2) * 4, TS - 26, 3);
  ctx.fillRect(x + 14, y + 24, TS - 32, 3);
}

/** Roads first, so buildings sit on top of them. */
export function drawRoads(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  const m = game.metrics;
  for (let i = 0; i < TILE_COUNT; i++) {
    if (game.tiles[i].building !== 'road') continue;
    const x = tx(i) * TS;
    const y = ty(i) * TS;
    const band = roadBand(m.util[i] ?? 0);
    const closed = game.blocked.has(i);
    let color: string = C.road;
    if (band === 'busy') color = C.roadWarn;
    if (band === 'jam') color = C.roadJam;
    if (closed) color = '#8a7340';

    const inset = 5;
    ctx.fillStyle = color;
    roundRect(ctx, x + inset, y + inset, TS - inset * 2, TS - inset * 2, 7);
    ctx.fill();

    // Arms toward neighbouring roads, so the network reads as one surface.
    for (const n of neighbors4(i)) {
      if (game.tiles[n].building !== 'road') continue;
      const dx = tx(n) - tx(i);
      const dy = ty(n) - ty(i);
      ctx.fillRect(
        x + (dx > 0 ? TS - inset : inset) - (dx < 0 ? inset : 0),
        y + (dy > 0 ? TS - inset : inset) - (dy < 0 ? inset : 0),
        dx !== 0 ? inset * 2 : TS - inset * 2,
        dy !== 0 ? inset * 2 : TS - inset * 2,
      );
    }

    // Lane marking.
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + TS / 2 - 1.2, y + TS / 2 - 1.2, 2.4, 2.4);

    if (band === 'jam') {
      const pulse = 0.35 + Math.sin(st.timeMs / 220) * 0.2;
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ff6a5e';
      roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 9);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (closed) {
      ctx.strokeStyle = '#2b2416';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 12, y + 12);
      ctx.lineTo(x + TS - 12, y + TS - 12);
      ctx.moveTo(x + TS - 12, y + 12);
      ctx.lineTo(x + 12, y + TS - 12);
      ctx.stroke();
    }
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
      const k = Math.min(1, (st.timeMs - bornAt) / 320);
      // Overshoot then settle: the small bounce that makes placing feel solid.
      scale = k >= 1 ? 1 : 0.55 + 0.65 * k + Math.sin(k * Math.PI) * 0.12;
    }

    ctx.save();
    ctx.translate(x + TS / 2, y + TS / 2);
    ctx.scale(scale, scale);
    ctx.translate(-TS / 2, -TS / 2);
    drawBuilding(ctx, kind, TS, {
      occupancy: game.tiles[i].occupancy,
      capacity: BUILDINGS[kind].residents ?? 0,
      night: st.nightK,
      time: st.timeMs + i * 37,
    });
    ctx.restore();

    if (!game.hasRoadAccess(i)) {
      ctx.fillStyle = 'rgba(224,73,63,0.9)';
      ctx.beginPath();
      ctx.arc(x + TS - 9, y + 9, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', x + TS - 9, y + 9.5);
    }
  }
}

interface BuildingArt {
  occupancy?: number;
  capacity?: number;
  night?: number;
  time?: number;
}

/**
 * One building, drawn into a size x size box at the origin.
 * Shared by the map and the build menu icons, so they always match.
 */
export function drawBuilding(
  ctx: CanvasRenderingContext2D,
  kind: BuildingKind,
  size: number,
  art: BuildingArt = {},
): void {
  const s = size;
  const u = s / 44; // art was drawn at 44px
  const night = art.night ?? 0;
  const base = C[kind as keyof typeof C] as string;

  // Soft drop shadow under everything.
  ctx.fillStyle = 'rgba(16,30,20,0.20)';
  roundRect(ctx, 6 * u, 9 * u, s - 12 * u, s - 14 * u, 6 * u);
  ctx.fill();

  const lit = (on: boolean) => (on && night > 0.35 ? '#ffe9a8' : 'rgba(255,255,255,0.78)');

  switch (kind) {
    case 'house': {
      ctx.fillStyle = base;
      roundRect(ctx, 7 * u, 14 * u, s - 14 * u, s - 20 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -45);
      ctx.beginPath();
      ctx.moveTo(5 * u, 16 * u);
      ctx.lineTo(s / 2, 5 * u);
      ctx.lineTo(s - 5 * u, 16 * u);
      ctx.closePath();
      ctx.fill();
      const occ = art.occupancy ?? 0;
      const cap = Math.max(1, art.capacity ?? 5);
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = lit(k / 4 < occ / cap);
        ctx.fillRect((12 + (k % 2) * 13) * u, (22 + Math.floor(k / 2) * 9) * u, 7 * u, 6 * u);
      }
      break;
    }
    case 'apartment': {
      ctx.fillStyle = base;
      roundRect(ctx, 8 * u, 7 * u, s - 16 * u, s - 13 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = shade(base, -40);
      roundRect(ctx, 8 * u, 7 * u, s - 16 * u, 6 * u, 3 * u);
      ctx.fill();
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
      roundRect(ctx, 5 * u, 6 * u, s - 10 * u, s - 12 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (let row = 0; row < 4; row++) {
        ctx.fillRect(9 * u, (11 + row * 7) * u, s - 18 * u, 3.4 * u);
      }
      ctx.fillStyle = shade(base, -50);
      roundRect(ctx, 15 * u, 2 * u, 14 * u, 6 * u, 2 * u);
      ctx.fill();
      if (night > 0.35) {
        ctx.fillStyle = 'rgba(255,233,168,0.75)';
        ctx.fillRect(12 * u, 18 * u, 6 * u, 3.4 * u);
        ctx.fillRect(24 * u, 25 * u, 6 * u, 3.4 * u);
      }
      break;
    }
    case 'shop': {
      ctx.fillStyle = base;
      roundRect(ctx, 6 * u, 12 * u, s - 12 * u, s - 18 * u, 4 * u);
      ctx.fill();
      // Striped awning.
      for (let k = 0; k < 5; k++) {
        ctx.fillStyle = k % 2 === 0 ? '#ffffff' : shade(base, -40);
        ctx.fillRect((6 + k * 6.4) * u, 12 * u, 6.4 * u, 7 * u);
      }
      ctx.fillStyle = shade(base, -55);
      roundRect(ctx, 11 * u, 5 * u, s - 22 * u, 6 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = lit(true);
      ctx.fillRect(16 * u, 24 * u, 12 * u, 10 * u);
      break;
    }
    case 'park': {
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 5 * u, s - 10 * u, s - 10 * u, 9 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2.5 * u;
      ctx.beginPath();
      ctx.moveTo(8 * u, 30 * u);
      ctx.quadraticCurveTo(22 * u, 18 * u, 36 * u, 28 * u);
      ctx.stroke();
      for (const [cx, cy, r] of [
        [14, 15, 5],
        [29, 13, 6],
        [22, 31, 4.5],
      ]) {
        ctx.fillStyle = shade(base, -45);
        ctx.beginPath();
        ctx.arc(cx * u, cy * u, r * u, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'metro': {
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 7 * u, s - 10 * u, s - 14 * u, 6 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `bold ${18 * u}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('M', s / 2, s / 2 + 1 * u);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(10 * u, 31 * u, s - 20 * u, 3 * u);
      break;
    }
    case 'bus': {
      ctx.fillStyle = shade(base, -30);
      roundRect(ctx, 8 * u, 24 * u, s - 16 * u, 10 * u, 3 * u);
      ctx.fill();
      ctx.fillStyle = base;
      roundRect(ctx, 6 * u, 12 * u, s - 12 * u, 11 * u, 4 * u);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(11 * u, 15 * u, 9 * u, 5 * u);
      ctx.fillRect(24 * u, 15 * u, 9 * u, 5 * u);
      break;
    }
    case 'waterworks': {
      ctx.fillStyle = base;
      roundRect(ctx, 5 * u, 5 * u, s - 10 * u, s - 10 * u, 10 * u);
      ctx.fill();
      const t = (art.time ?? 0) / 600;
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = `rgba(255,255,255,${0.5 - k * 0.14})`;
        ctx.lineWidth = 2 * u;
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, (6 + k * 5 + (Math.sin(t) + 1) * 2) * u, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'road': {
      ctx.fillStyle = C.road;
      roundRect(ctx, 4 * u, 4 * u, s - 8 * u, s - 8 * u, 6 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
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
}

/** Hover ghost, validity tint and aura ring. */
export function drawCursor(ctx: CanvasRenderingContext2D, game: Game, st: DrawState): void {
  if (st.hover === null) return;
  const i = st.hover;
  const x = tx(i) * TS;
  const y = ty(i) * TS;

  if (st.erasing) {
    const ok = game.canRemove(i);
    ctx.strokeStyle = ok ? '#ff6a5e' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 8);
    ctx.stroke();
    return;
  }

  const kind = st.selected;
  if (!kind) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 8);
    ctx.stroke();
    return;
  }

  const check = game.canPlace(i, kind);
  ctx.globalAlpha = 0.65;
  ctx.save();
  ctx.translate(x, y);
  if (check.ok) {
    drawBuilding(ctx, kind, TS, { occupancy: 1, capacity: 5, night: st.nightK });
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = check.ok ? 'rgba(255,255,255,0.95)' : '#ff6a5e';
  ctx.lineWidth = 3;
  roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 8);
  ctx.stroke();
  if (!check.ok) {
    ctx.fillStyle = 'rgba(224,73,63,0.25)';
    roundRect(ctx, x + 2, y + 2, TS - 4, TS - 4, 8);
    ctx.fill();
  }

  // Show what the aura or relief would cover.
  const def = BUILDINGS[kind];
  const radius = def.auraRadius ?? def.reliefRadius;
  if (radius && st.showAura) {
    ctx.strokeStyle = check.ok ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.25)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    const x0 = (tx(i) - radius) * TS;
    const y0 = (ty(i) - radius) * TS;
    roundRect(ctx, x0, y0, (radius * 2 + 1) * TS, (radius * 2 + 1) * TS, 12);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Warm day to cool night wash over the whole map. */
export function drawDayNight(
  ctx: CanvasRenderingContext2D,
  nightK: number,
  w: number,
  h: number,
): void {
  if (nightK <= 0.01) return;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, `rgba(12,24,60,${0.55 * nightK})`);
  g.addColorStop(1, `rgba(28,18,56,${0.42 * nightK})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export { idx };
