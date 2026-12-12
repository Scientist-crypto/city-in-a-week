import { CONFIG } from '../config';

const TS = CONFIG.tileSize;
const MAP_W = CONFIG.grid.w * TS;
const MAP_H = CONFIG.grid.h * TS;

/** Pan and zoom over the map, with smoothing so it never feels snappy-jerky. */
export class Camera {
  x = MAP_W / 2;
  y = MAP_H / 2;
  zoom = 1;

  private targetZoom = 1;
  private targetX = MAP_W / 2;
  private targetY = MAP_H / 2;

  viewW = 800;
  viewH = 600;

  resize(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    this.clamp();
  }

  /** Fit the whole map on screen, with a margin for the HUD. */
  fit(): void {
    const z = Math.min((this.viewW - 60) / MAP_W, (this.viewH - 170) / MAP_H);
    this.targetZoom = Math.max(0.35, Math.min(2.4, z));
    this.zoom = this.targetZoom;
    this.targetX = MAP_W / 2;
    this.targetY = MAP_H / 2;
    this.x = this.targetX;
    this.y = this.targetY;
  }

  panBy(dxScreen: number, dyScreen: number): void {
    this.targetX -= dxScreen / this.zoom;
    this.targetY -= dyScreen / this.zoom;
    this.x = this.targetX;
    this.y = this.targetY;
    this.clamp();
  }

  /** Zoom toward a screen point, so the tile under the cursor stays put. */
  zoomAt(factor: number, sx: number, sy: number): void {
    const before = this.screenToWorld(sx, sy);
    this.targetZoom = Math.max(0.4, Math.min(2.6, this.targetZoom * factor));
    this.zoom = this.targetZoom;
    const after = this.screenToWorld(sx, sy);
    this.targetX += before.x - after.x;
    this.targetY += before.y - after.y;
    this.x = this.targetX;
    this.y = this.targetY;
    this.clamp();
  }

  setZoom(z: number): void {
    this.targetZoom = Math.max(0.4, Math.min(2.6, z));
  }

  update(): void {
    this.zoom += (this.targetZoom - this.zoom) * 0.22;
    this.x += (this.targetX - this.x) * 0.35;
    this.y += (this.targetY - this.y) * 0.35;
    this.clamp();
  }

  /** Keep the map centre roughly on screen: the view can overshoot a little, never drift away. */
  private clamp(): void {
    this.targetX = Math.max(0, Math.min(MAP_W, this.targetX));
    this.targetY = Math.max(0, Math.min(MAP_H, this.targetY));
    this.x = Math.max(0, Math.min(MAP_W, this.x));
    this.y = Math.max(0, Math.min(MAP_H, this.y));
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.x) * this.zoom + this.viewW / 2,
      y: (wy - this.y) * this.zoom + this.viewH / 2,
    };
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.viewW / 2) / this.zoom + this.x,
      y: (sy - this.viewH / 2) / this.zoom + this.y,
    };
  }

  /** Tile under a screen point, or null if it is off the map. */
  tileAt(sx: number, sy: number): number | null {
    const w = this.screenToWorld(sx, sy);
    const x = Math.floor(w.x / TS);
    const y = Math.floor(w.y / TS);
    if (x < 0 || y < 0 || x >= CONFIG.grid.w || y >= CONFIG.grid.h) return null;
    return y * CONFIG.grid.w + x;
  }

  /** Apply the camera to a 2D context. */
  applyTo(ctx: CanvasRenderingContext2D): void {
    ctx.translate(this.viewW / 2, this.viewH / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.x, -this.y);
  }
}
