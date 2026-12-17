/**
 * The masthead: the little town the title screen draws of itself.
 *
 * Rather than set the title in a typeface over a gradient, the start card
 * paints a street — using the very same building art the game plays with, so
 * the cover is made of the thing it is a cover for. Deterministic, like
 * everything else drawn here: the same seed gives the same little town.
 */

import { alpha, ink, inkBlob, INK, mix, nz, shade, trace, type Pt } from '../render/ink';
import { buildingSprite, paintTree, SPRITE_H_OUT, SPRITE_OX, SPRITE_OY, SPRITE_W_OUT } from '../render/sprites';
import type { BuildingKind } from '../config';

/**
 * Paints a small street scene, wide and short, to sit above a card's title.
 * Pass `street` to draw somebody's own buildings rather than the stock row —
 * which is how the end card shows you the town you actually built.
 */
export function drawMasthead(
  w: number,
  h: number,
  seed: number,
  dpr = 2,
  street?: readonly BuildingKind[],
): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  if (!g) return null;
  g.scale(dpr, dpr);
  g.lineJoin = 'round';
  g.lineCap = 'round';

  const ground = h - 15;

  // Sky: a wash that warms toward the horizon, the way an evening does.
  const sky = g.createLinearGradient(0, 0, 0, ground);
  sky.addColorStop(0, '#cfe3e8');
  sky.addColorStop(0.7, '#e7e2d2');
  sky.addColorStop(1, '#efe6cd');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  // A low sun, and the light it throws.
  const sx = w * 0.82;
  const sy = h * 0.3;
  const glow = g.createRadialGradient(sx, sy, 2, sx, sy, 72);
  glow.addColorStop(0, 'rgba(255,214,130,0.75)');
  glow.addColorStop(1, 'rgba(255,214,130,0)');
  g.fillStyle = glow;
  g.fillRect(sx - 80, sy - 80, 160, 160);
  inkBlob(g, sx, sy, 11, 11, seed + 3, { fill: '#f6cf74', lw: 1.6 });

  // Clouds, drawn as two or three overlapping lobes.
  for (let i = 0; i < 3; i++) {
    const cx = w * (0.1 + i * 0.26) + nz(seed + i * 17) * 30;
    const cy = 14 + nz(seed + i * 29) * 14;
    const r = 9 + nz(seed + i * 41) * 7;
    for (let k = 0; k < 3; k++) {
      const rr = r * (k === 1 ? 1.1 : 0.85);
      inkBlob(g, cx + k * r * 0.8, cy + (k === 1 ? -r * 0.35 : 0), rr, rr * 0.62, seed + i * 7 + k, {
        fill: '#fdfaf0',
        lw: 1.3,
      });
    }
  }

  // Hills behind the town.
  for (let i = 0; i < 2; i++) {
    const base = ground - 6 + i * 5;
    const pts: Pt[] = [[-10, base]];
    for (let x = -10; x <= w + 10; x += 26) {
      pts.push([x, base - 14 - nz(seed + i * 101 + x) * 16 - (i ? 0 : 6)]);
    }
    pts.push([w + 10, base], [w + 10, h + 10], [-10, h + 10]);
    const col = i === 0 ? '#9db77f' : '#87a76b';
    ink(g, pts, seed + i * 61, { fill: col, lw: 1.4, amp: 0.5, off: 0.4 });
  }

  // The grass the street sits on.
  const gpts: Pt[] = [[-10, ground - 2]];
  for (let x = -10; x <= w + 10; x += 30) gpts.push([x, ground + nz(seed + x) * 3 - 1]);
  gpts.push([w + 10, h + 10], [-10, h + 10]);
  ink(g, gpts, seed + 9, { fill: '#8fb662', lw: 1.5, amp: 0.5, off: 0.4 });

  // A row of the game's own buildings, each a different one.
  const row: readonly BuildingKind[] =
    street && street.length > 0
      ? street
      : ['house', 'shop', 'house', 'apartment', 'house', 'office', 'shop', 'house', 'park'];
  const scale = Math.min(1.05, Math.max(0.72, h / 112));
  const span = SPRITE_W_OUT * scale * 0.74;
  const total = row.length * span;
  let x = (w - total) / 2 + span * 0.3;
  for (let i = 0; i < row.length; i++) {
    const art = buildingSprite(row[i], seed + i * 3);
    const lift = ground - SPRITE_H_OUT * scale + SPRITE_OY * scale * 0.52;
    if (art) {
      // A ground shadow, so the row sits on the grass rather than floats.
      g.save();
      g.globalAlpha = 0.17;
      g.fillStyle = INK;
      g.beginPath();
      g.ellipse(x + span * 0.5, ground + 1, span * 0.45, 3.4, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.drawImage(art.canvas, x - SPRITE_OX * scale * 0.3, lift, SPRITE_W_OUT * scale, SPRITE_H_OUT * scale);
    }
    if (i % 3 === 2) {
      paintTree(g, x + span * 0.92, ground - 1, 9 * scale, (i + seed) % 4, seed + i * 13);
    }
    x += span;
  }

  // The road along the front, with its worn centre line.
  const rpts: Pt[] = [];
  for (let px = -10; px <= w + 10; px += 34) rpts.push([px, ground + 2 + nz(seed + px * 3) * 1.4]);
  rpts.push([w + 10, h + 12], [-10, h + 12]);
  ink(g, rpts, seed + 77, { fill: '#4c4a50', lw: 1.6, amp: 0.4, off: 0.4 });
  g.strokeStyle = alpha('#f6ecd2', 0.72);
  g.lineWidth = 1.9;
  g.setLineDash([9, 8]);
  g.beginPath();
  trace(g, [[-6, ground + 8], [w + 6, ground + 8]], seed + 5, 0.9, false);
  g.stroke();
  g.setLineDash([]);

  // One car, going somewhere.
  const carX = w * 0.3 + nz(seed + 2) * w * 0.25;
  const car = mix('#c5563f', '#3b6f9c', nz(seed + 88));
  g.save();
  g.globalAlpha = 0.18;
  g.fillStyle = INK;
  g.beginPath();
  g.ellipse(carX + 7, ground + 12.6, 9, 2.2, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  ink(g, [[carX, ground + 7], [carX + 15, ground + 7], [carX + 15, ground + 12], [carX, ground + 12]], seed + 91, {
    fill: car,
    lw: 1.3,
    amp: 0.25,
  });
  ink(g, [[carX + 3, ground + 4.5], [carX + 11, ground + 4.5], [carX + 12, ground + 7], [carX + 2, ground + 7]], seed + 93, {
    fill: shade(car, 18),
    lw: 1.2,
    amp: 0.2,
  });

  // Birds, because a sky with nothing in it looks unfinished.
  g.strokeStyle = alpha(INK, 0.5);
  g.lineWidth = 1.3;
  for (let i = 0; i < 4; i++) {
    const bx = w * (0.14 + i * 0.13) + nz(seed + i * 23) * 22;
    const by = 20 + nz(seed + i * 37) * 22;
    const s = 3 + nz(seed + i * 43) * 2;
    g.beginPath();
    g.moveTo(bx - s, by);
    g.quadraticCurveTo(bx - s * 0.4, by - s * 0.8, bx, by - s * 0.15);
    g.quadraticCurveTo(bx + s * 0.4, by - s * 0.8, bx + s, by);
    g.stroke();
  }

  // A drawn edge around the whole thing, so it reads as a picture on the card.
  ink(g, [[1.5, 1.5], [w - 1.5, 1.5], [w - 1.5, h - 1.5], [1.5, h - 1.5]], seed + 400, {
    ink: INK,
    lw: 2,
    amp: 0.9,
  });

  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  return c;
}
