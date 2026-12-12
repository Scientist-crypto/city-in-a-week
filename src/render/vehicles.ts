import { CONFIG } from '../config';
import { tx, ty } from '../sim/grid';
import type { Game } from '../sim/game';

const TS = CONFIG.tileSize;

interface Mover {
  path: number[];
  /** Position along the path, in tiles. */
  t: number;
  dir: 1 | -1;
  speed: number;
  color: string;
  person: boolean;
}

const CAR_COLORS = ['#ffffff', '#ffd166', '#ef767a', '#8ecae6', '#c4f0c5', '#f4a261'];

/**
 * Little cars and people on the road network. Purely cosmetic: they follow the
 * commutes the sim already worked out, and slow down on jammed tiles.
 */
export class Movers {
  private movers: Mover[] = [];
  private builtVersion = -1;

  sync(game: Game): void {
    if (game.version === this.builtVersion) return;
    this.builtVersion = game.version;
    const commutes = game.metrics.commutes.filter((c) => c.path.length > 1);
    const max = 140;
    const next: Mover[] = [];
    let seed = game.version * 2654435761;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (const c of commutes) {
      const cars = Math.max(1, Math.min(4, Math.round(c.workers / 3)));
      for (let k = 0; k < cars && next.length < max; k++) {
        next.push({
          path: c.path,
          t: rnd() * (c.path.length - 1),
          dir: rnd() < 0.5 ? 1 : -1,
          speed: 0.028 + rnd() * 0.018,
          color: CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)],
          person: false,
        });
      }
      if (next.length < max && c.path.length > 2 && rnd() < 0.4) {
        next.push({
          path: c.path,
          t: rnd() * (c.path.length - 1),
          dir: rnd() < 0.5 ? 1 : -1,
          speed: 0.011 + rnd() * 0.006,
          color: '#ffeccf',
          person: true,
        });
      }
    }
    this.movers = next;
  }

  update(game: Game, dtMs: number, intensity: number): void {
    const step = dtMs / 16.67;
    for (const m of this.movers) {
      const tile = m.path[Math.max(0, Math.min(m.path.length - 1, Math.floor(m.t)))];
      const util = game.metrics.util[tile] ?? 0;
      const slow = util >= CONFIG.traffic.jamAt ? CONFIG.traffic.jamSpeedFactor : util >= CONFIG.traffic.warnAt ? 0.72 : 1;
      m.t += m.dir * m.speed * slow * step * intensity;
      if (m.t >= m.path.length - 1) {
        m.t = m.path.length - 1;
        m.dir = -1;
      } else if (m.t <= 0) {
        m.t = 0;
        m.dir = 1;
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, nightK: number): void {
    for (const m of this.movers) {
      const i0 = Math.max(0, Math.min(m.path.length - 1, Math.floor(m.t)));
      const i1 = Math.min(m.path.length - 1, i0 + 1);
      const f = m.t - i0;
      const a = m.path[i0];
      const b = m.path[i1];
      const ax = tx(a) * TS + TS / 2;
      const ay = ty(a) * TS + TS / 2;
      const bx = tx(b) * TS + TS / 2;
      const by = ty(b) * TS + TS / 2;
      const x = ax + (bx - ax) * f;
      const y = ay + (by - ay) * f;
      const horizontal = Math.abs(bx - ax) > Math.abs(by - ay);
      // Offset to the right-hand side of the road, so two streams read clearly.
      const lane = m.dir === 1 ? 4.5 : -4.5;

      if (m.person) {
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(
          x + (horizontal ? 0 : lane * 1.5),
          y + (horizontal ? lane * 1.5 : 0),
          2.2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        continue;
      }

      const px = x + (horizontal ? 0 : lane);
      const py = y + (horizontal ? lane : 0);
      if (nightK > 0.3) {
        ctx.fillStyle = `rgba(255,236,170,${0.25 * nightK})`;
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(10,20,30,0.25)';
      ctx.fillRect(px - (horizontal ? 5 : 3) + 1, py - (horizontal ? 3 : 5) + 1, horizontal ? 10 : 6, horizontal ? 6 : 10);
      ctx.fillStyle = m.color;
      ctx.fillRect(px - (horizontal ? 5 : 3), py - (horizontal ? 3 : 5), horizontal ? 10 : 6, horizontal ? 6 : 10);
    }
  }
}
