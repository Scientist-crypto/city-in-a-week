/**
 * The things that make a place feel inhabited rather than drawn: birds that
 * cross at their own pace, smoke from chimneys, and the sway that runs through
 * every tree at once.
 */

import { CONFIG } from '../config';

const MAP_W = CONFIG.grid.w * CONFIG.tileSize;
const MAP_H = CONFIG.grid.h * CONFIG.tileSize;

/** One shared breeze, so the whole map moves together. */
export function sway(timeMs: number, phase: number): number {
  return Math.sin(timeMs / 1400 + phase) * 0.6 + Math.sin(timeMs / 530 + phase * 2.3) * 0.25;
}

/** A chimney's worth of smoke, drawn from the clock rather than kept as state. */
export function drawSmoke(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeMs: number,
  phase: number,
  strength: number,
): void {
  if (strength <= 0.02) return;
  for (let i = 0; i < 3; i++) {
    const k = ((timeMs / 2600 + phase + i / 3) % 1 + 1) % 1;
    const rise = k * 17;
    const drift = Math.sin(timeMs / 1600 + phase * 6 + i) * 4 * k;
    const alpha = (1 - k) * 0.3 * strength;
    if (alpha <= 0.01) continue;
    ctx.fillStyle = `rgba(226,232,240,${alpha})`;
    ctx.beginPath();
    ctx.arc(x + drift, y - rise, 1.6 + k * 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

interface Bird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

/** A flock crosses the map now and then, lower and slower in the evening. */
export class Birds {
  private birds: Bird[] = [];
  private nextAt = 4000;
  private clock = 0;

  update(dtMs: number, nightK: number): void {
    this.clock += dtMs;
    if (this.clock > this.nextAt && nightK < 0.6) {
      this.spawn();
      this.nextAt = this.clock + 14000 + Math.random() * 22000;
    }
    for (const b of this.birds) {
      b.x += b.vx * (dtMs / 16.7);
      b.y += b.vy * (dtMs / 16.7);
      b.phase += dtMs / 90;
    }
    this.birds = this.birds.filter((b) => b.x > -200 && b.x < MAP_W + 200);
  }

  private spawn(): void {
    const leftToRight = Math.random() < 0.5;
    const n = 3 + Math.floor(Math.random() * 4);
    const y = 60 + Math.random() * (MAP_H - 180);
    const speed = (0.9 + Math.random() * 0.7) * (leftToRight ? 1 : -1);
    for (let i = 0; i < n; i++) {
      this.birds.push({
        x: (leftToRight ? -60 : MAP_W + 60) - i * 16 * Math.sign(speed),
        y: y + i * (Math.random() * 10 - 5) + Math.abs(i - n / 2) * 6,
        vx: speed,
        vy: (Math.random() - 0.5) * 0.08,
        size: 2.4 + Math.random(),
        phase: Math.random() * 6,
      });
    }
  }

  draw(ctx: CanvasRenderingContext2D, nightK: number): void {
    if (this.birds.length === 0) return;
    ctx.strokeStyle = `rgba(32,44,60,${0.45 * (1 - nightK * 0.7)})`;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    for (const b of this.birds) {
      const flap = Math.sin(b.phase) * b.size * 0.7;
      ctx.beginPath();
      ctx.moveTo(b.x - b.size, b.y + flap);
      ctx.lineTo(b.x, b.y - flap * 0.4);
      ctx.lineTo(b.x + b.size, b.y + flap);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
}
