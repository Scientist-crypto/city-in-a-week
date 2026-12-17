/**
 * The people of the city.
 *
 * Every resident on screen belongs to a home and keeps a day: they wake, leave
 * for work, and come back — some by way of a shop or the park. They drive on
 * the right, ease into corners, brake behind whoever is in front, and give up
 * and go home when night falls. None of this feeds back into the simulation:
 * the sim decides who works where, and these people act it out.
 */

import { BUILDINGS, CONFIG } from '../config';
import { tx, ty } from '../sim/grid';
import { nearestReachable, roadRouteBetween } from '../sim/paths';
import type { Game } from '../sim/game';

const TS = CONFIG.tileSize;
const MAX_AGENTS = 220;

/** Where a person can be. */
type Place = 'home' | 'work' | 'errand';

interface Route {
  /** Smoothed polyline, flattened x,y. */
  pts: Float64Array;
  /** Cumulative length at each point. */
  cum: Float64Array;
  /** The tile each point sits on, for congestion lookups. */
  tile: Int32Array;
  len: number;
}

interface Agent {
  home: number;
  job: number;
  /** Where this person is heading or resting. */
  at: Place;
  dest: Place;
  errand: number;
  errandIsPark: boolean;
  drives: boolean;
  /** Personal timetable, in hours. */
  leaveHome: number;
  leaveWork: number;
  errandUntil: number;
  /** Travel state. */
  route: Route | null;
  s: number;
  v: number;
  topSpeed: number;
  /** Looks. */
  color: string;
  body: number;
  /** True while slowing: the brake lights come on. */
  braking: boolean;
  /** How long this one has been at a standstill while on a trip. */
  stillMs: number;
  jitter: number;
  /** Current position and heading, kept for drawing. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  tile: number;
}

const CAR_COLORS = [
  '#e6e4da', '#c6cbd2', '#333b48', '#a83d35', '#cf7f2e',
  '#2f7769', '#3d6a9c', '#dcb23c', '#80589f', '#bc5c3e',
  '#5d6b53', '#8d9aa6',
];
const COAT_COLORS = [
  '#e8dcc0', '#d8908e', '#8fb3d4', '#b9a2d4', '#e5bf6c',
  '#95c6ac', '#c67f5e', '#6f7f96',
];
const HAIR_COLORS = ['#2f2620', '#5d3a22', '#8d6436', '#c9a86a', '#7b7169', '#3d2f3a'];
const SKIN_COLORS = ['#f0d2ae', '#dcae80', '#b87f52', '#8a5a37', '#f6e0c4', '#6d4428'];
/** Warm charcoal: the same ink the rest of the city is drawn in. */
const INK = '#33281f';

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const cx = (i: number): number => tx(i) * TS + TS / 2;
const cy = (i: number): number => ty(i) * TS + TS / 2;

/** Stable pseudo-random from two integers: the same person keeps the same habits. */
function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x165667b1, 0xc2b2ae35);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Corner rounding: two Chaikin passes turn a tile path into something drivable. */
function chaikin(points: number[][], passes: number): number[][] {
  let pts = points;
  for (let p = 0; p < passes; p++) {
    if (pts.length < 3) break;
    const out: number[][] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      out.push([lerp(ax, bx, 0.25), lerp(ay, by, 0.25)]);
      out.push([lerp(ax, bx, 0.75), lerp(ay, by, 0.75)]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

/**
 * Turn a tile route into a drivable line: centre of the road, shifted to the
 * right-hand side of the direction of travel, with the corners rounded off.
 */
function makeRoute(from: number, road: number[], to: number, offset: number): Route | null {
  if (road.length === 0) return null;
  const raw: number[][] = [];
  const first = [cx(road[0]), cy(road[0])];
  raw.push([lerp(cx(from), first[0], 0.55), lerp(cy(from), first[1], 0.55)]);

  for (let k = 0; k < road.length; k++) {
    const prev = k > 0 ? road[k - 1] : from;
    const next = k < road.length - 1 ? road[k + 1] : to;
    let dx = cx(next) - cx(prev);
    let dy = cy(next) - cy(prev);
    const m = Math.hypot(dx, dy) || 1;
    dx /= m;
    dy /= m;
    // Right of travel, with y pointing down the screen.
    raw.push([cx(road[k]) - dy * offset, cy(road[k]) + dx * offset]);
  }

  const last = raw[raw.length - 1];
  raw.push([lerp(cx(to), last[0], 0.55), lerp(cy(to), last[1], 0.55)]);

  const smooth = chaikin(raw, road.length > 1 ? 2 : 1);
  const n = smooth.length;
  const pts = new Float64Array(n * 2);
  const cum = new Float64Array(n);
  const tile = new Int32Array(n);
  let len = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = smooth[i];
    pts[i * 2] = x;
    pts[i * 2 + 1] = y;
    if (i > 0) len += Math.hypot(x - pts[i * 2 - 2], y - pts[i * 2 - 1]);
    cum[i] = len;
    const gx = Math.max(0, Math.min(CONFIG.grid.w - 1, Math.floor(x / TS)));
    const gy = Math.max(0, Math.min(CONFIG.grid.h - 1, Math.floor(y / TS)));
    tile[i] = gy * CONFIG.grid.w + gx;
  }
  return { pts, cum, tile, len };
}

/** Position, heading and tile at an arc-length along a route. */
function sample(r: Route, s: number): { x: number; y: number; hx: number; hy: number; tile: number } {
  const n = r.cum.length;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (r.cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const seg = Math.max(1e-6, r.cum[hi] - r.cum[lo]);
  const k = Math.max(0, Math.min(1, (s - r.cum[lo]) / seg));
  const ax = r.pts[lo * 2];
  const ay = r.pts[lo * 2 + 1];
  const bx = r.pts[hi * 2];
  const by = r.pts[hi * 2 + 1];
  let hx = bx - ax;
  let hy = by - ay;
  const m = Math.hypot(hx, hy) || 1;
  hx /= m;
  hy /= m;
  return { x: lerp(ax, bx, k), y: lerp(ay, by, k), hx, hy, tile: r.tile[k > 0.5 ? hi : lo] };
}

export class Citizens {
  private agents: Agent[] = [];
  private routes = new Map<number, Route | null>();
  private builtVersion = -1;
  /** Agents standing in each tile, rebuilt each frame so cars can see the car ahead. */
  private buckets = new Map<number, Agent[]>();

  get count(): number {
    return this.agents.length;
  }

  /** How many people are out and about: the HUD and the ambience follow this. */
  get outside(): number {
    let n = 0;
    for (const a of this.agents) if (a.route) n++;
    return n;
  }

  /** The longest any traveller has been standing still, in milliseconds. */
  longestStill(): number {
    let worst = 0;
    for (const a of this.agents) if (a.route && a.stillMs > worst) worst = a.stillMs;
    return worst;
  }

  /** How many people are at home, at work, out on an errand, or on the road. */
  census(): { home: number; work: number; errand: number; travelling: number } {
    const out = { home: 0, work: 0, errand: 0, travelling: 0 };
    for (const a of this.agents) {
      if (a.route) out.travelling++;
      else out[a.at]++;
    }
    return out;
  }

  sync(game: Game): void {
    if (game.version === this.builtVersion) return;
    this.builtVersion = game.version;
    this.routes.clear();

    const jobOf = new Map<number, number[]>();
    for (const c of game.metrics.commutes) {
      const list = jobOf.get(c.home) ?? [];
      for (let k = 0; k < c.workers; k++) list.push(c.job);
      jobOf.set(c.home, list);
    }

    const keep = new Map<string, Agent>();
    for (const a of this.agents) keep.set(`${a.home}:${a.job}`, a);

    const next: Agent[] = [];
    for (let i = 0; i < game.tiles.length && next.length < MAX_AGENTS; i++) {
      const kind = game.tiles[i].building;
      if (!kind || !BUILDINGS[kind].residents) continue;
      const jobs = jobOf.get(i) ?? [];
      const people = game.tiles[i].occupancy;
      for (let k = 0; k < people && next.length < MAX_AGENTS; k++) {
        const job = jobs[k] ?? -1;
        const old = keep.get(`${i}:${job}`);
        if (old && old.job === job) {
          next.push(old);
          keep.delete(`${i}:${job}`);
          continue;
        }
        next.push(this.makeAgent(game, i, job, k));
      }
    }
    this.agents = next;
  }

  private makeAgent(game: Game, home: number, job: number, k: number): Agent {
    const r1 = hash(home, k);
    const r2 = hash(home * 31 + 7, k * 17 + 3);
    const r3 = hash(home * 101 + 13, k * 57 + 29);
    const dist = job >= 0 ? Math.abs(tx(job) - tx(home)) + Math.abs(ty(job) - ty(home)) : 0;
    // Short hops are walked; longer ones are driven.
    const drives = job >= 0 && dist > 3 && r3 > 0.22;
    return {
      home,
      job,
      at: 'home',
      dest: 'home',
      errand: -1,
      errandIsPark: r2 > 0.55,
      drives,
      leaveHome: 7 + r1 * 1.8,
      leaveWork: 16.2 + r2 * 1.6,
      errandUntil: 19 + r3 * 1.4,
      route: null,
      s: 0,
      v: 0,
      topSpeed: drives ? 52 + r1 * 26 : 17 + r2 * 7,
      color: drives
        ? CAR_COLORS[Math.floor(r1 * CAR_COLORS.length)]
        : COAT_COLORS[Math.floor(r2 * COAT_COLORS.length)],
      body: Math.floor(r3 * 5),
      braking: false,
      stillMs: 0,
      jitter: r1,
      x: cx(home),
      y: cy(home),
      hx: 1,
      hy: 0,
      tile: home,
    };
  }

  /** Cached routes, so a street everyone uses is only solved once. */
  private routeFor(game: Game, from: number, to: number, walk: boolean): Route | null {
    const key = (from * 4096 + to) * 2 + (walk ? 1 : 0);
    const hit = this.routes.get(key);
    if (hit !== undefined) return hit;
    const road = roadRouteBetween(game.tiles, from, to, game.blocked);
    const built = road ? makeRoute(from, road, to, walk ? 16.5 : 5.5) : null;
    this.routes.set(key, built);
    return built;
  }

  /** Where this person should be at this hour. */
  private want(a: Agent, hour: number): Place {
    if (a.job < 0) return 'home';
    if (hour < a.leaveHome) return 'home';
    if (hour < a.leaveWork) return 'work';
    if (a.errand >= 0 && hour < a.errandUntil) return 'errand';
    return 'home';
  }

  private tileOf(a: Agent, place: Place): number {
    if (place === 'work') return a.job;
    if (place === 'errand') return a.errand;
    return a.home;
  }

  update(game: Game, dtMs: number): void {
    const dt = Math.min(0.05, dtMs / 1000);
    const hour = game.hour;
    const quiet = game.phase === 'morning' || game.phase === 'night' || game.phase === 'over';

    // Who is where, so cars can keep their distance.
    this.buckets.clear();
    for (const a of this.agents) {
      if (!a.route || !a.drives) continue;
      const list = this.buckets.get(a.tile);
      if (list) list.push(a);
      else this.buckets.set(a.tile, [a]);
    }

    for (const a of this.agents) {
      if (!a.route) {
        if (quiet) continue;
        const want = this.want(a, hour);
        if (want === a.at) continue;
        this.depart(game, a, want);
        continue;
      }
      this.drive(game, a, dtMs, dt);
    }
  }

  /** Set off for somewhere, picking an errand on the way home if the mood takes them. */
  private depart(game: Game, a: Agent, want: Place): void {
    let target = want;
    if (want === 'home' && a.at === 'work' && a.errand < 0) {
      // After work, some people stop at the park or the shops.
      const r = hash(a.home * 7919 + a.job, game.day * 13 + 5);
      if (r < 0.46) {
        const wanted = new Set(a.errandIsPark ? ['park'] : ['shop']);
        const found = nearestReachable(game.tiles, a.job, wanted, 4);
        if (found) {
          a.errand = found.tile;
          target = 'errand';
        }
      }
    }

    const fromTile = this.tileOf(a, a.at);
    const toTile = this.tileOf(a, target);
    if (fromTile === toTile || toTile < 0) {
      a.at = target;
      return;
    }
    const route = this.routeFor(game, fromTile, toTile, !a.drives);
    if (!route) {
      // No way through: stay put rather than walk over the grass.
      a.at = want === 'errand' ? 'work' : a.at;
      if (want === 'home') a.at = 'home';
      return;
    }
    a.route = route;
    a.dest = target;
    a.s = 0;
    a.v = 0;
    const p = sample(route, 0);
    a.x = p.x;
    a.y = p.y;
    a.hx = p.hx;
    a.hy = p.hy;
    a.tile = p.tile;
  }

  /** One step along the road: congestion, the car in front, and the brakes. */
  private drive(game: Game, a: Agent, dtMs: number, dt: number): void {
    const route = a.route as Route;
    const util = game.metrics.util[a.tile] ?? 0;
    const T = CONFIG.traffic;
    // Crawl where the road is over capacity, ease off where it is merely busy.
    let factor = 1;
    if (util >= T.jamAt) factor = T.jamSpeedFactor;
    else if (util > T.warnAt) {
      const k = (util - T.warnAt) / (T.jamAt - T.warnAt);
      factor = lerp(1, T.jamSpeedFactor + 0.18, k);
    }

    let target = a.topSpeed * factor;
    if (a.drives) {
      const gap = this.gapAhead(a);
      // Stopped for over a second: creep forward regardless of the car in front.
      // Nothing on these roads is ever allowed to wait for good.
      if (gap < 26 && a.stillMs < 1100) target = Math.min(target, Math.max(0, (gap - 9) * 4));
      else if (gap < 26) target = Math.min(target, 14);
    }
    // Slow into the last stretch so arrivals do not stop dead.
    const left = route.len - a.s;
    if (left < 26) target = Math.min(target, 10 + left * 1.4);

    a.braking = target < a.v - 2;
    const accel = target > a.v ? 42 : 150;
    a.v += Math.max(-accel * dt, Math.min(accel * dt, target - a.v));
    a.v = Math.max(0, a.v);
    a.s += a.v * dt;
    // Standstill, tracked so a jam that never clears can be spotted.
    a.stillMs = a.v < 2 ? a.stillMs + dtMs : 0;
    // A last resort: if something has gone wrong and this one truly cannot
    // move, let it reach its destination rather than stand in the road all day.
    if (a.stillMs > 8000) a.s = route.len;

    if (a.s >= route.len) {
      a.at = a.dest;
      a.route = null;
      a.v = 0;
      a.stillMs = 0;
      const t = this.tileOf(a, a.at);
      a.x = cx(t);
      a.y = cy(t);
      a.tile = t;
      if (a.at === 'home') a.errand = -1;
      return;
    }
    const p = sample(route, a.s);
    a.x = p.x;
    a.y = p.y;
    // Ease the heading so bodies turn rather than snap.
    a.hx += (p.hx - a.hx) * 0.25;
    a.hy += (p.hy - a.hy) * 0.25;
    a.tile = p.tile;
  }

  /** Distance to the nearest car ahead on this tile or the next one. */
  private gapAhead(a: Agent): number {
    let best = 999;
    const here = this.buckets.get(a.tile);
    const ahead = this.buckets.get(a.tile + Math.round(a.hx) + Math.round(a.hy) * CONFIG.grid.w);
    for (const list of [here, ahead]) {
      if (!list) continue;
      for (const b of list) {
        if (b === a) continue;
        // Only a car going roughly my way is a car in front of me. Without this,
        // two cars crossing at a junction each brake for the other and neither
        // ever moves again.
        if (b.hx * a.hx + b.hy * a.hy < 0.35) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const along = dx * a.hx + dy * a.hy;
        if (along <= 0) continue;
        // Only cars roughly in the same lane count as "in front".
        const side = Math.abs(dx * -a.hy + dy * a.hx);
        if (side > 7) continue;
        if (along < best) best = along;
      }
    }
    return best;
  }

  // ----------------------------------------------------------------- drawing

  draw(ctx: CanvasRenderingContext2D, game: Game, nightK: number, timeMs: number): void {
    // People resting outdoors: the park slowly fills up after work.
    for (const a of this.agents) {
      if (a.route || a.at !== 'errand' || a.errand < 0) continue;
      const t = game.tiles[a.errand];
      if (!t.building) continue;
      const ox = (a.jitter - 0.5) * TS * 0.5;
      const oy = (hash(a.home, a.errand) - 0.5) * TS * 0.5;
      const bob = Math.sin(timeMs / 900 + a.jitter * 9) * 0.7;
      this.drawPerson(ctx, cx(a.errand) + ox, cy(a.errand) + oy + bob, 0, -1, a, nightK, true);
    }

    for (const a of this.agents) {
      if (!a.route) continue;
      if (a.drives) this.drawCar(ctx, a, nightK);
      else this.drawPerson(ctx, a.x, a.y, a.hx, a.hy, a, nightK, false, timeMs);
    }
  }

  /**
   * A car. Five silhouettes, each outlined in the same warm ink as the rest of
   * the city, with a windscreen you can see the driver is behind, wheels that
   * poke out, and lights that mean something — brake lights only when it is
   * actually braking, headlamps only once the light has gone.
   */
  private drawCar(ctx: CanvasRenderingContext2D, a: Agent, nightK: number): void {
    const ang = Math.atan2(a.hy, a.hx);
    const shape = a.body;
    const van = shape === 2;
    const pickup = shape === 3;
    const len = van ? 16.5 : pickup ? 15 : shape === 1 ? 13.5 : shape === 4 ? 10.5 : 12;
    const wid = van ? 7.6 : shape === 4 ? 6 : 6.6;

    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(ang);

    // The shadow it sits in.
    ctx.fillStyle = 'rgba(12,20,14,0.26)';
    roundRect(ctx, -len / 2 + 1.4, -wid / 2 + 2, len, wid, 2.6);
    ctx.fill();

    // Wheels, poking out either side.
    ctx.fillStyle = '#20232a';
    for (const dx of [-len * 0.29, len * 0.3]) {
      roundRect(ctx, dx - 1.7, -wid / 2 - 1, 3.4, 1.9, 0.8);
      ctx.fill();
      roundRect(ctx, dx - 1.7, wid / 2 - 0.9, 3.4, 1.9, 0.8);
      ctx.fill();
    }

    // The body, inked.
    ctx.fillStyle = a.color;
    roundRect(ctx, -len / 2, -wid / 2, len, wid, van ? 1.8 : shape === 4 ? 3 : 2.6);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // Sun along the near side.
    ctx.fillStyle = 'rgba(255,252,238,0.26)';
    ctx.fillRect(-len / 2 + 1.2, -wid / 2 + 0.6, len - 2.4, wid * 0.26);

    // Glass: a windscreen forward, a rear screen behind, a roof between.
    const glass = 'rgba(42,62,82,0.62)';
    if (van) {
      ctx.fillStyle = glass;
      roundRect(ctx, len * 0.16, -wid / 2 + 1, len * 0.26, wid - 2, 1.1);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      roundRect(ctx, -len * 0.42, -wid / 2 + 1, len * 0.52, wid - 2, 1.1);
      ctx.fill();
      ctx.strokeStyle = 'rgba(51,40,31,0.5)';
      ctx.lineWidth = 0.55;
      ctx.stroke();
    } else if (pickup) {
      ctx.fillStyle = glass;
      roundRect(ctx, len * 0.04, -wid / 2 + 1, len * 0.26, wid - 2, 1.1);
      ctx.fill();
      ctx.fillStyle = 'rgba(28,32,38,0.4)';
      roundRect(ctx, -len * 0.46, -wid / 2 + 1, len * 0.46, wid - 2, 1);
      ctx.fill();
    } else {
      ctx.fillStyle = glass;
      roundRect(ctx, len * 0.04, -wid / 2 + 1, len * 0.26, wid - 2.2, 1.2);
      ctx.fill();
      ctx.fillStyle = 'rgba(42,62,82,0.42)';
      roundRect(ctx, -len * 0.4, -wid / 2 + 1.2, len * 0.24, wid - 2.6, 1.1);
      ctx.fill();
      // The roof between the screens, in the body colour but lighter.
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(-len * 0.12, -wid / 2 + 1.3, len * 0.14, wid - 2.6);
    }

    // A few carry something on the roof; a few have a stripe down the side.
    if (van && a.jitter > 0.6) {
      ctx.fillStyle = 'rgba(51,40,31,0.55)';
      roundRect(ctx, -len * 0.3, -wid / 2 + 1.4, len * 0.4, wid - 2.8, 0.8);
      ctx.fill();
    } else if (a.jitter < 0.22) {
      ctx.fillStyle = 'rgba(255,250,238,0.5)';
      ctx.fillRect(-len / 2 + 1, -0.4, len - 2, 0.8);
    }

    if (a.braking) {
      ctx.fillStyle = 'rgba(255,74,52,0.95)';
      ctx.fillRect(-len / 2 - 0.7, -wid / 2 + 0.7, 1.8, 1.6);
      ctx.fillRect(-len / 2 - 0.7, wid / 2 - 2.3, 1.8, 1.6);
    }

    if (nightK > 0.25) {
      const k = Math.min(1, (nightK - 0.25) * 2);
      ctx.fillStyle = `rgba(255,236,170,${0.45 * k})`;
      ctx.beginPath();
      ctx.moveTo(len / 2, -wid / 2 + 0.6);
      ctx.lineTo(len / 2 + 24, -wid / 2 - 4.5);
      ctx.lineTo(len / 2 + 24, wid / 2 + 4.5);
      ctx.lineTo(len / 2, wid / 2 - 0.6);
      ctx.closePath();
      ctx.globalAlpha = 0.26;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(255,246,214,${0.92 * k})`;
      ctx.fillRect(len / 2 - 1, -wid / 2 + 0.6, 1.7, 1.7);
      ctx.fillRect(len / 2 - 1, wid / 2 - 2.3, 1.7, 1.7);
      ctx.fillStyle = `rgba(255,92,70,${0.8 * k})`;
      ctx.fillRect(-len / 2 - 0.4, -wid / 2 + 0.7, 1.4, 1.5);
      ctx.fillRect(-len / 2 - 0.4, wid / 2 - 2.2, 1.4, 1.5);
    }
    ctx.restore();
  }

  /**
   * A person. Small, but not a blob: legs that alternate, arms that swing, a
   * head with its own hair and its own skin, and about one in four carrying
   * something. At this size the ink outline is what makes them read at all.
   */
  private drawPerson(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    hx: number,
    hy: number,
    a: Agent,
    nightK: number,
    resting: boolean,
    timeMs = 0,
  ): void {
    const stride = resting ? 0 : Math.sin(timeMs / 115 + a.jitter * 17);
    const bob = resting ? 0 : Math.abs(stride) * 0.5;
    const hair = HAIR_COLORS[a.body % HAIR_COLORS.length];
    const skin = SKIN_COLORS[Math.floor(a.jitter * SKIN_COLORS.length) % SKIN_COLORS.length];
    const small = a.jitter > 0.86 ? 0.78 : 1;
    const top = y - bob;

    ctx.fillStyle = 'rgba(12,20,14,0.2)';
    ctx.beginPath();
    ctx.ellipse(x, y + 3.6, 3 * small, 1.3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs, one forward one back.
    ctx.strokeStyle = '#3b3a45';
    ctx.lineWidth = 1.2 * small;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 0.5, top + 1.2 * small);
    ctx.lineTo(x - 0.5 + stride * 1.3, top + 3.4 * small);
    ctx.moveTo(x + 0.5, top + 1.2 * small);
    ctx.lineTo(x + 0.5 - stride * 1.3, top + 3.4 * small);
    ctx.stroke();

    // Coat.
    ctx.fillStyle = a.color;
    roundRect(ctx, x - 1.9 * small, top - 3.4 * small, 3.8 * small, 5 * small, 1.5 * small);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,40,31,0.6)';
    ctx.lineWidth = 0.55;
    ctx.stroke();

    // Arms: a stroke each side, swinging against the legs.
    ctx.strokeStyle = a.color;
    ctx.lineWidth = 1 * small;
    ctx.beginPath();
    ctx.moveTo(x - 1.7 * small, top - 2.4 * small);
    ctx.lineTo(x - 2.2 * small - stride * 0.6, top + 0.6 * small);
    ctx.moveTo(x + 1.7 * small, top - 2.4 * small);
    ctx.lineTo(x + 2.2 * small + stride * 0.6, top + 0.6 * small);
    ctx.stroke();

    // Head, then hair over the top and back of it.
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(x + hx * 0.4, top - 4.6 * small, 1.75 * small, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(51,40,31,0.55)';
    ctx.lineWidth = 0.5;
    ctx.stroke();
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(x + hx * 0.4 - hx * 0.35, top - 5.1 * small, 1.6 * small, Math.PI * 0.9, Math.PI * 2.15);
    ctx.fill();

    // A bag, for about one in four.
    if (a.jitter > 0.55 && a.jitter < 0.8) {
      ctx.fillStyle = '#8a6a44';
      roundRect(ctx, x + 1.6 * small + stride * 0.4, top - 1.4 * small, 1.8 * small, 2.2 * small, 0.5);
      ctx.fill();
    }

    if (nightK > 0.5 && !resting) {
      ctx.fillStyle = `rgba(255,230,170,${0.09 * nightK})`;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
