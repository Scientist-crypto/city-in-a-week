/** Floating numbers and little puffs: the feedback that makes building feel good. */

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  max: number;
}

interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  max: number;
  color: string;
}

interface Ring {
  x: number;
  y: number;
  r: number;
  life: number;
  max: number;
  color: string;
}

export class Effects {
  private texts: FloatText[] = [];
  private puffs: Puff[] = [];
  private rings: Ring[] = [];
  /** Screen shake, in world units. */
  private shake = 0;

  float(x: number, y: number, text: string, color: string, ms = 900): void {
    this.texts.push({ x, y, text, color, life: ms, max: ms });
  }

  burst(x: number, y: number, color: string, count = 10, power = 1): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const sp = (0.6 + Math.random() * 1.4) * power;
      this.puffs.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.4,
        r: 3 + Math.random() * 4,
        life: 520,
        max: 520,
        color,
      });
    }
  }

  /** A ring that pushes out from a new building: the thump you can see. */
  ring(x: number, y: number, color = '#ffffff', max = 440): void {
    this.rings.push({ x, y, r: 6, life: max, max, color });
  }

  kick(amount: number): void {
    this.shake = Math.min(10, this.shake + amount);
  }

  get shakeOffset(): { x: number; y: number } {
    if (this.shake < 0.1) return { x: 0, y: 0 };
    return {
      x: (Math.random() - 0.5) * this.shake,
      y: (Math.random() - 0.5) * this.shake,
    };
  }

  update(dtMs: number): void {
    this.shake *= 0.88;
    for (const t of this.texts) t.life -= dtMs;
    for (const p of this.puffs) {
      p.life -= dtMs;
      p.x += p.vx * (dtMs / 16);
      p.y += p.vy * (dtMs / 16);
      p.vy += 0.05 * (dtMs / 16);
    }
    for (const r of this.rings) r.life -= dtMs;
    this.texts = this.texts.filter((t) => t.life > 0);
    this.puffs = this.puffs.filter((p) => p.life > 0);
    this.rings = this.rings.filter((r) => r.life > 0);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      ctx.globalAlpha = (1 - k) * 0.5;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r + k * 30, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const p of this.puffs) {
      const k = p.life / p.max;
      ctx.globalAlpha = k * 0.75;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.4 + k * 0.9), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = 'center';
    ctx.font = '700 15px ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif';
    for (const t of this.texts) {
      const k = t.life / t.max;
      const rise = (1 - k) * 26;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(8,14,26,0.55)';
      ctx.strokeText(t.text, t.x, t.y - rise);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y - rise);
    }
    ctx.globalAlpha = 1;
  }
}
