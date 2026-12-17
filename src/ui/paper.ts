/**
 * Paper: hand-drawn edges for the furniture around the map.
 *
 * The map is drawn by hand; the panels around it were still CSS rectangles
 * with rounded corners, which is exactly what makes an interface look
 * machine-made. So every panel's outline is drawn here instead — the same
 * bowed line, the same warm ink, the same off-register fill as the city —
 * generated as an SVG sized to the element and set as its background. A
 * ResizeObserver redraws it when the element changes shape, which for a panel
 * is a handful of times in a session.
 *
 * The wobble is seeded, so a panel keeps its own shape rather than shimmering
 * each time it is measured.
 */

import { nz } from '../render/ink';

const INK = '#33281f';

export interface PaperOpts {
  /** Keeps this element's wobble its own. Defaults to a number from its id. */
  seed?: number;
  /** 'paper' (cream), 'deep' (the warmer card stock), 'none' (outline only). */
  fill?: 'paper' | 'deep' | 'tint' | 'none';
  /** A colour wash over the paper, for the build cards. */
  tint?: string;
  /** How strong that wash is. */
  wash?: number;
  /** Pen width. */
  line?: number;
  /** How much the line wanders, in pixels. */
  rough?: number;
  /** Hard offset shadow, drawn as a second copy of the same wobbly outline. */
  shadow?: number;
  /** Rounded like a card, or a torn strip. */
  edge?: 'box' | 'torn';
  /** Paper fibres inside the fill. */
  fibre?: boolean;
  /** Degrees of tilt baked into the drawing, so stickers sit crooked. */
  tilt?: number;
}

/** A point on the outline. */
type Pt = [number, number];

/** Deterministic wander in [-amp, amp]. */
function jit(seed: number, amp: number): number {
  return (nz(seed) * 2 - 1) * amp;
}

/**
 * Samples the box's perimeter, pushing every sample off the true line. Corners
 * are sampled twice so they stay corners once the path is smoothed.
 */
function outline(w: number, h: number, pad: number, seed: number, rough: number, torn: boolean): Pt[] {
  const x0 = pad;
  const y0 = pad;
  const x1 = w - pad;
  const y1 = h - pad;
  const pts: Pt[] = [];
  let n = 0;

  // How far apart the samples sit. A long edge gets more of them, so a wide
  // panel wanders along its length instead of bowing once from end to end.
  const step = torn ? 17 : 46;

  const run = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number): void => {
    const len = Math.hypot(bx - ax, by - ay);
    const count = Math.max(1, Math.round(len / step));
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const amp = torn ? rough * (0.6 + nz(seed + n * 11) * 1.5) : rough;
      const off = jit(seed + n * 53, amp);
      // Ease the wander to nothing at the corners, so they stay put.
      const ease = Math.min(1, Math.min(t, 1 - t) * 4 + 0.15);
      pts.push([ax + (bx - ax) * t + nx * off * ease, ay + (by - ay) * t + ny * off * ease]);
      n++;
    }
  };

  // Corners, nudged a little, each visited twice to keep the corner sharp.
  const c = (x: number, y: number, k: number): Pt => [x + jit(seed + k, rough * 0.8), y + jit(seed + k + 7, rough * 0.8)];
  const tl = c(x0, y0, 101);
  const tr = c(x1, y0, 211);
  const br = c(x1, y1, 307);
  const bl = c(x0, y1, 401);

  pts.push(tl, tl);
  run(tl[0], tl[1], tr[0], tr[1], 0, -1);
  pts.push(tr, tr);
  run(tr[0], tr[1], br[0], br[1], 1, 0);
  pts.push(br, br);
  run(br[0], br[1], bl[0], bl[1], 0, 1);
  pts.push(bl, bl);
  run(bl[0], bl[1], tl[0], tl[1], -1, 0);
  return pts;
}

/** A closed path drawn smoothly through the samples. */
function toPath(pts: Pt[]): string {
  if (pts.length < 3) return '';
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const r = (n: number): string => Math.round(n * 10) / 10 + '';
  const first = mid(pts[0], pts[1]);
  let d = `M${r(first[0])} ${r(first[1])}`;
  for (let i = 1; i < pts.length; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const m = mid(cur, next);
    d += `Q${r(cur[0])} ${r(cur[1])} ${r(m[0])} ${r(m[1])}`;
  }
  return d + 'Z';
}

let uid = 0;

/** Builds the SVG for one panel at one size. */
function svgFor(w: number, h: number, o: Required<PaperOpts>): string {
  const pad = o.shadow + o.line + 1;
  const pts = outline(w, h, pad, o.seed, o.rough, o.edge === 'torn');
  const d = toPath(pts);
  const id = `p${uid++}`;
  const tilt = o.tilt ? `transform="rotate(${o.tilt} ${w / 2} ${h / 2})"` : '';

  const solid = o.fill === 'tint' && o.tint;
  const paper = solid ? o.tint : o.fill === 'deep' ? '#ece0c2' : '#f7f0de';
  const paperLow = solid ? mixHex(o.tint, '#000000', 0.12) : o.fill === 'deep' ? '#e0d2ae' : '#eee3c7';

  const defs = `
    <linearGradient id="g${id}" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="${paper}"/>
      <stop offset="1" stop-color="${paperLow}"/>
    </linearGradient>
    ${
      o.fibre
        ? `<pattern id="f${id}" width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
             <line x1="0" y1="0" x2="0" y2="13" stroke="${INK}" stroke-opacity="0.035" stroke-width="1.2"/>
             <line x1="6" y1="0" x2="6" y2="13" stroke="${INK}" stroke-opacity="0.022" stroke-width="0.7"/>
           </pattern>`
        : ''
    }`;

  // The shadow is the same wandering line, printed again underneath.
  const shadow = o.shadow
    ? `<path d="${d}" fill="rgba(51,40,31,0.82)" transform="translate(${o.shadow} ${o.shadow + 0.6})"/>`
    : '';

  const fill =
    o.fill === 'none'
      ? ''
      : `<path d="${d}" fill="url(#g${id})"/>` +
        (o.tint && !solid ? `<path d="${d}" fill="${o.tint}" opacity="${o.wash}"/>` : '') +
        (o.fibre ? `<path d="${d}" fill="url(#f${id})"/>` : '');

  // Two passes of the pen: the line proper, then a lighter one just inside it,
  // the way a drawn edge is never one stroke.
  const strokes =
    `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${o.line}" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${INK}" stroke-opacity="0.3" stroke-width="${o.line * 0.6}" stroke-linejoin="round" transform="translate(0.9 0.7)"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs><g ${tilt}>${shadow}${fill}${strokes}</g></svg>`;
}

function dataUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const observed = new WeakMap<HTMLElement, ResizeObserver>();

/** Gives an element a drawn edge, and keeps it as the element changes size. */
export function paperize(el: HTMLElement, opts: PaperOpts = {}): void {
  const o: Required<PaperOpts> = {
    seed: opts.seed ?? hash(el.id || el.className || 'panel'),
    fill: opts.fill ?? 'paper',
    tint: opts.tint ?? '',
    wash: opts.wash ?? 0.5,
    line: opts.line ?? 2,
    rough: opts.rough ?? 1.2,
    shadow: opts.shadow ?? 3,
    edge: opts.edge ?? 'box',
    fibre: opts.fibre ?? true,
    tilt: opts.tilt ?? 0,
  };

  el.classList.add('inked');
  let w = 0;
  let h = 0;
  const paint = (): void => {
    const rw = Math.max(8, Math.round(el.offsetWidth));
    const rh = Math.max(8, Math.round(el.offsetHeight));
    // Only redraw on a real change: an element that redraws every frame
    // shimmers, which is the opposite of looking drawn.
    if (rw === w && rh === h) return;
    w = rw;
    h = rh;
    el.style.backgroundImage = dataUri(svgFor(w, h, o));
    el.style.backgroundSize = '100% 100%';
    el.style.backgroundRepeat = 'no-repeat';
  };

  paint();
  observed.get(el)?.disconnect();
  const ro = new ResizeObserver(() => paint());
  ro.observe(el);
  observed.set(el, ro);
}

/** A drawn rule: the line you get under a heading, not a 1px border. */
export function inkRule(width: number, seed: number, colour = INK, weight = 2): string {
  const pts: Pt[] = [];
  const n = Math.max(2, Math.round(width / 26));
  for (let i = 0; i <= n; i++) {
    pts.push([(width * i) / n, 5 + jit(seed + i * 31, 1.5)]);
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const m: Pt = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    d += `Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="11" viewBox="0 0 ${width} 11"><path d="${d}" fill="none" stroke="${colour}" stroke-width="${weight}" stroke-linecap="round"/></svg>`;
  return dataUri(svg);
}

/** Blends two #rrggbb colours. */
function mixHex(a: string, b: string, k: number): string {
  const p = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [r1, g1, b1] = p(a);
  const [r2, g2, b2] = p(b);
  const h = (n: number): string => Math.round(n).toString(16).padStart(2, '0');
  return `#${h(r1 + (r2 - r1) * k)}${h(g1 + (g2 - g1) * k)}${h(b1 + (b2 - b1) * k)}`;
}

/** A seed from a string, so an element's wobble is its own and stays its own. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Draws rules under every heading inside a panel, sized to the heading. */
export function ruleHeadings(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('h3').forEach((h, i) => {
    const w = Math.max(40, Math.round(h.offsetWidth));
    h.style.backgroundImage = inkRule(w, hash(h.textContent ?? '') + i, 'rgba(51,40,31,0.45)', 1.6);
    h.style.backgroundRepeat = 'no-repeat';
    h.style.backgroundPosition = 'left bottom';
  });
}

/**
 * Small drawn icons for the little round buttons. Glyphs from the font are the
 * one place a system typeface shows through, and half of them do not render
 * at all — so these are drawn, wobble and all.
 */
export function inkIcon(name: 'pause' | 'play' | 'sound' | 'mute' | 'plus' | 'minus' | 'fit', seed = 5): string {
  const w = (k: number, a = 0.7): number => Math.round((jit(seed + k, a) + 11) * 10) / 10;
  const S = (body: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

  switch (name) {
    case 'pause':
      return S(`<path d="M7.6 5.2 Q7.1 11 7.5 16.8"/><path d="M14.6 5.1 Q15.1 11 14.4 16.9"/>`);
    case 'play':
      return S(`<path d="M7.5 5.4 Q7 11 7.6 16.6 Q12.6 13.6 16.8 11.1 Q12.4 8.2 7.5 5.4 Z" fill="${INK}"/>`);
    case 'sound':
      // A note: stem, flag, and the head leaning the way a hand draws it.
      return S(`<path d="M9.6 15.4 Q10.2 10 10 4.9 Q13.6 5.8 16.2 7.3"/><ellipse cx="7.7" cy="15.8" rx="2.9" ry="2.3" transform="rotate(-18 7.7 15.8)" fill="${INK}" stroke="none"/>`);
    case 'mute':
      return S(`<path d="M9.6 15.4 Q10.2 10 10 4.9 Q13.6 5.8 16.2 7.3"/><ellipse cx="7.7" cy="15.8" rx="2.9" ry="2.3" transform="rotate(-18 7.7 15.8)" fill="${INK}" stroke="none"/><path d="M4.4 4.2 Q11 11.2 17.6 17.8" stroke="#b8493a"/>`);
    case 'plus':
      return S(`<path d="M${w(1)} 5.2 Q${w(2)} 11 ${w(3)} 16.8"/><path d="M5.2 ${w(4)} Q11 ${w(5)} 16.8 ${w(6)}"/>`);
    case 'minus':
      return S(`<path d="M5.4 ${w(7)} Q11 ${w(8)} 16.6 ${w(9)}"/>`);
    case 'fit':
      return S(`<path d="M5.2 8.6 Q5 5.4 5.3 5.2 Q8 5 8.8 5.3"/><path d="M13.2 5.3 Q16.6 5 16.8 5.3 Q17 8 16.8 8.8"/><path d="M16.8 13.2 Q17 16.6 16.7 16.8 Q14 17 13.2 16.7"/><path d="M8.8 16.7 Q5.4 17 5.2 16.7 Q5 14 5.3 13.2"/>`);
  }
}
