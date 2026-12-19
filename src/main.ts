import { inkIcon } from './ui/paper';
import { BUILDINGS, CONFIG, moneyText, type BuildingKind, type Pace } from './config';
import { audio } from './audio';
import { Game } from './sim/game';
import { tx, ty } from './sim/grid';
import { Camera } from './render/camera';
import { Effects } from './render/effects';
import { Citizens } from './render/citizens';
import { Birds } from './render/ambience';
import {
  drawBoard,
  drawBuildings,
  drawCursor,
  drawDayNight,
  drawLights,
  drawRoads,
  drawTerrain,
  type DrawState,
} from './render/draw';
import { clearRun, loadRun, peekRun, saveRun } from './sim/save';
import { Hud, type Tool } from './ui/hud';
import { closeModal, showEnd, showMorning, showReport, showStart } from './ui/modals';

const TS = CONFIG.tileSize;
const canvas = document.getElementById('map') as HTMLCanvasElement;
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

const camera = new Camera();
const effects = new Effects();
const citizens = new Citizens();
const birds = new Birds();
const hud = new Hud();

let game = new Game({ seed: Math.floor(Math.random() * 1_000_000), pace: 'calm' });
let built = new Map<number, number>();
let hover: number | null = null;
let nightK = 0.1;
let lastPhase = '';
let now = performance.now();
let lastSaveAt = 0;
let ambienceAt = 0;

// ----------------------------------------------------------------- canvas fit

function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  camera.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);

// ------------------------------------------------------------------ new games

/** False while the title screen is up, so the morning card waits its turn. */
let started = false;

function startGame(seed: number, pace: Pace, creative = false): void {
  started = true;
  game = new Game({ seed, pace, creative });
  built = new Map();
  lastPhase = '';
  camera.fit();
  hud.setTool('road');
  citizens.sync(game);
}

// -------------------------------------------------------------------- actions

function tryPlace(i: number, kind: BuildingKind): void {
  const check = game.canPlace(i, kind);
  if (!check.ok) {
    audio.play('error');
    if (check.reason) hud.toast(check.reason);
    return;
  }
  game.place(i, kind);
  built.set(i, now);
  audio.play('place');
  const wx = tx(i) * TS + TS / 2;
  const wy = ty(i) * TS + TS / 2;
  effects.float(wx, wy, `−${moneyText(check.cost)}`, '#ffd166');
  effects.burst(wx, wy, '#e8e2d2', kind === 'road' ? 5 : 11, kind === 'road' ? 0.6 : 1.05);
  effects.ring(wx, wy, CONFIG.colors[kind], kind === 'road' ? 300 : 440);
  if (kind !== 'road') effects.kick(1.2);
}

function tryRemove(i: number): void {
  if (!game.canRemove(i)) {
    audio.play('error');
    return;
  }
  const kind = game.tiles[i].building as BuildingKind;
  const refund = game.remove(i);
  built.delete(i);
  audio.play('remove');
  const wx = tx(i) * TS + TS / 2;
  const wy = ty(i) * TS + TS / 2;
  if (refund !== null) effects.float(wx, wy, `+${moneyText(refund)}`, '#4ade80');
  effects.burst(wx, wy, '#b9c4d6', 10, 1.1);
  effects.ring(wx, wy, '#ff8a7e', 360);
  effects.kick(kind === 'road' ? 1 : 2.5);
}

function actOn(i: number): void {
  const tool = hud.tool;
  if (tool === 'erase') tryRemove(i);
  else if (tool) tryPlace(i, tool);
}

// ---------------------------------------------------------------- mouse input

interface Pointer {
  id: number;
  x: number;
  y: number;
}
let pointers: Pointer[] = [];
let dragging = false;
let panning = false;
let paintedTile: number | null = null;
let spaceDown = false;
let pinchDist = 0;
let longPressTimer = 0;
let downAt = { x: 0, y: 0, t: 0 };

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.push({ id: e.pointerId, x: e.clientX, y: e.clientY });
  downAt = { x: e.clientX, y: e.clientY, t: performance.now() };

  if (pointers.length === 2) {
    panning = true;
    pinchDist = Math.hypot(pointers[0].x - pointers[1].x, pointers[0].y - pointers[1].y);
    window.clearTimeout(longPressTimer);
    return;
  }

  dragging = true;
  const i = camera.tileAt(e.clientX, e.clientY);
  // Middle button, space, or no tool selected: the drag pans instead of building.
  panning = e.button === 1 || spaceDown || hud.tool === null;

  if (!panning && i !== null && e.button === 0) {
    if (e.pointerType === 'touch') {
      // On touch, hold to bulldoze.
      longPressTimer = window.setTimeout(() => {
        tryRemove(i);
        paintedTile = i;
      }, 480);
    } else {
      actOn(i);
      paintedTile = i;
    }
  }
  if (e.button === 2 && i !== null) tryRemove(i);
});

canvas.addEventListener('pointermove', (e) => {
  const p = pointers.find((q) => q.id === e.pointerId);
  if (p) {
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;

    if (pointers.length === 2) {
      const d = Math.hypot(pointers[0].x - pointers[1].x, pointers[0].y - pointers[1].y);
      if (pinchDist > 0 && Math.abs(d - pinchDist) > 1) {
        const mid = {
          x: (pointers[0].x + pointers[1].x) / 2,
          y: (pointers[0].y + pointers[1].y) / 2,
        };
        camera.zoomAt(d / pinchDist, mid.x, mid.y);
      }
      pinchDist = d;
      return;
    }

    if (dragging) {
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
      if (moved > 8) window.clearTimeout(longPressTimer);
      if (panning) {
        camera.panBy(dx, dy);
      } else if (e.pointerType !== 'touch' || moved > 8) {
        const i = camera.tileAt(e.clientX, e.clientY);
        if (i !== null && i !== paintedTile && hud.tool) {
          actOn(i);
          paintedTile = i;
        }
      }
    }
  }

  hover = camera.tileAt(e.clientX, e.clientY);
  if (hover !== null && !dragging) hud.showTileTip(game, hover, e.clientX, e.clientY);
  else if (dragging) hud.hideTooltip();
});

function endPointer(e: PointerEvent): void {
  window.clearTimeout(longPressTimer);
  pointers = pointers.filter((p) => p.id !== e.pointerId);
  if (pointers.length < 2) pinchDist = 0;
  if (pointers.length === 0) {
    // A quick touch tap with a tool selected builds.
    const quick = performance.now() - downAt.t < 420;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    if (e.pointerType === 'touch' && quick && moved < 10 && paintedTile === null && !panning) {
      const i = camera.tileAt(e.clientX, e.clientY);
      if (i !== null && hud.tool) actOn(i);
    }
    dragging = false;
    panning = false;
    paintedTile = null;
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => {
  hover = null;
  hud.hideTooltip();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    camera.zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
  },
  { passive: false },
);

// ------------------------------------------------------------- keyboard input

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    spaceDown = true;
    if (game.phase === 'build' || game.phase === 'rush') {
      game.paused = !game.paused;
      paintPause();
      audio.play('click');
    }
    return;
  }
  const tool = hud.toolByHotkey(e.key);
  if (tool !== undefined) {
    hud.setTool(tool);
    audio.play('click');
    return;
  }
  switch (e.key) {
    case 'Escape':
      hud.setTool(null);
      break;
    case 'm':
    case 'M':
      toggleMute();
      break;
    case 'f':
    case 'F':
      camera.fit();
      break;
    case '+':
    case '=':
      camera.zoomAt(1.2, window.innerWidth / 2, window.innerHeight / 2);
      break;
    case '-':
      camera.zoomAt(1 / 1.2, window.innerWidth / 2, window.innerHeight / 2);
      break;
    case 'Enter': {
      const btn = document.querySelector('#modalLayer .btn.primary') as HTMLElement | null;
      btn?.click();
      break;
    }
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') spaceDown = false;
});

const held = new Set<string>();
window.addEventListener('keydown', (e) => held.add(e.key.toLowerCase()));
window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));

function keyboardPan(dtMs: number): void {
  const step = (0.45 * dtMs) / camera.zoom;
  let dx = 0;
  let dy = 0;
  if (held.has('arrowleft') || held.has('a')) dx += step;
  if (held.has('arrowright') || held.has('d')) dx -= step;
  if (held.has('arrowup') || held.has('w')) dy += step;
  if (held.has('arrowdown') || held.has('s')) dy -= step;
  if (dx || dy) camera.panBy(dx * camera.zoom, dy * camera.zoom);
}

// -------------------------------------------------------------- HUD controls

function toggleMute(): void {
  const muted = audio.toggleMute();
  const btn = document.getElementById('muteBtn') as HTMLElement;
  btn.innerHTML = inkIcon(muted ? 'mute' : 'sound');
  btn.classList.toggle('on', !muted);
  if (!muted) audio.play('click');
}

document.getElementById('muteBtn')?.addEventListener('click', toggleMute);
document.getElementById('pauseBtn')?.addEventListener('click', () => {
  if (game.phase === 'build' || game.phase === 'rush') game.paused = !game.paused;
  paintPause();
  audio.play('click');
});
document.getElementById('zoomIn')?.addEventListener('click', () =>
  camera.zoomAt(1.25, window.innerWidth / 2, window.innerHeight / 2),
);
document.getElementById('zoomOut')?.addEventListener('click', () =>
  camera.zoomAt(1 / 1.25, window.innerWidth / 2, window.innerHeight / 2),
);
document.getElementById('zoomFit')?.addEventListener('click', () => camera.fit());
document.getElementById('seedChip')?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(String(game.seed));
    hud.toast(`Seed ${game.seed} copied`);
  } catch {
    hud.toast(`Seed ${game.seed}`);
  }
});

// ------------------------------------------------------------------ main loop

const tickMs = 1000 / CONFIG.ticksPerSecond;
let acc = 0;

function phaseWatch(): void {
  if (!started || game.phase === lastPhase) return;
  lastPhase = game.phase;
  if (game.phase === 'morning') {
    showMorning(game, () => game.advance());
  } else if (game.phase === 'night') {
    audio.play('dayEnd');
    hud.setDiary(game.diary);
    showReport(game, () => game.advance());
  } else if (game.phase === 'over') {
    clearRun();
    audio.play(game.endReason === 'finished' ? 'win' : 'warn');
    showEnd(game, (sameSeed) => {
      if (sameSeed) startGame(game.seed, game.pace, game.creative);
      else titleScreen();
    });
  } else if (game.phase === 'rush') {
    hud.toast('Rush hour — watch the roads');
    audio.play('warn');
  }
}

/** How dark it is, read straight off the in-game clock. */
function targetNight(): number {
  if (game.phase === 'night') return 0.94;
  if (game.phase === 'over') return 0.7;
  const h = game.hour;
  if (h <= 9) return 0.42 + ((h - 6.5) / 2.5) * (0.05 - 0.42);
  if (h <= 15.5) return 0.05;
  return Math.min(0.95, 0.05 + ((h - 15.5) / 5) * 0.9);
}

/** Rolling frame cost, so performance can be checked from the console. */
let frameMs = 16;

function frame(t: number): void {
  render(t);
  requestAnimationFrame(frame);
}

function render(t: number): void {
  const frameStart = performance.now();
  const dt = Math.min(64, t - now);
  now = t;
  acc += dt;
  while (acc >= tickMs) {
    game.tick();
    acc -= tickMs;
  }

  phaseWatch();
  keyboardPan(dt);
  if (started && t - lastSaveAt > 4000) {
    lastSaveAt = t;
    saveRun(game);
  }
  camera.update();
  effects.update(dt);
  citizens.sync(game);
  if (!game.paused) citizens.update(game, dt);
  birds.update(dt, nightK);
  nightK += (targetNight() - nightK) * 0.035;
  hud.update(game);

  // The soundscape follows the clock and how many people are out.
  ambienceAt -= dt;
  if (ambienceAt <= 0) {
    const activity = Math.min(1, citizens.outside / 26);
    audio.scene(game.hour, game.paused ? 0 : activity, 420);
    ambienceAt = 420;
  }

  const state: DrawState = {
    timeMs: t,
    hour: game.hour,
    nightK,
    hover,
    built,
    selected: hud.tool === 'erase' ? null : hud.tool,
    showAura: true,
    erasing: hud.tool === 'erase',
  };

  // Backdrop beyond the map edge.
  const g = ctx.createLinearGradient(0, 0, 0, window.innerHeight);
  g.addColorStop(0, '#0d1420');
  g.addColorStop(1, '#101b2b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

  ctx.save();
  const shake = effects.shakeOffset;
  ctx.translate(shake.x, shake.y);
  camera.applyTo(ctx);

  drawBoard(ctx);
  drawTerrain(ctx, game, state);
  drawRoads(ctx, game, state);
  citizens.draw(ctx, game, nightK, t);
  drawBuildings(ctx, game, state);
  birds.draw(ctx, nightK);
  drawCursor(ctx, game, state);
  effects.draw(ctx);
  ctx.restore();

  drawDayNight(ctx, nightK, window.innerWidth, window.innerHeight);

  // Lamps and lit windows go on top of the night, not under it: a light that
  // has the dark painted over it is not a light.
  ctx.save();
  ctx.translate(shake.x, shake.y);
  camera.applyTo(ctx);
  drawLights(ctx, game, state);
  ctx.restore();
  frameMs += (performance.now() - frameStart - frameMs) * 0.05;
}

// --------------------------------------------------------------------- start

resize();
camera.fit();
const muteBtn = document.getElementById('muteBtn') as HTMLElement;
muteBtn.innerHTML = inkIcon(audio.muted ? 'mute' : 'sound');
muteBtn.classList.toggle('on', !audio.muted);

/** Pick up where the player left off, if a run is saved. */
function resumeSavedRun(): void {
  const loaded = loadRun();
  if (!loaded) return;
  game = loaded;
  built = new Map();
  started = true;
  // Leave lastPhase empty so a run saved mid-card shows that card again.
  lastPhase = '';
  camera.fit();
  hud.setTool('road');
  citizens.sync(game);
  hud.toast(`Picked up on day ${game.day}`);
}

function titleScreen(): void {
  started = false;
  const saved = peekRun();
  showStart(
    {
      seed: saved?.seed ?? Math.floor(Math.random() * 1_000_000),
      pace: saved?.pace ?? 'normal',
      creative: saved?.creative ?? false,
      saved: saved ? { day: saved.day, seed: saved.seed } : null,
    },
    (seed, pace, creative) => {
      clearRun();
      startGame(seed, pace, creative);
    },
    resumeSavedRun,
  );
}

window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && started) saveRun(game);
});
window.addEventListener('pagehide', () => {
  if (started) saveRun(game);
});

closeModal();
titleScreen();
requestAnimationFrame(frame);

// Tell the player what the keys do, once the first city is up.
window.setTimeout(() => {
  if (game.day === 1) hud.toast('Drag to lay roads · right-click to bulldoze · space to pause');
}, 2600);

/**
 * Debug hook: lets the console inspect the run and jump the clock.
 * Handy for testing rush hour and the night report without waiting.
 */
(window as unknown as { city: unknown }).city = {
  get game() {
    return game;
  },
  get citizens() {
    return citizens;
  },
  /** How dark it is right now: 0 is noon, 1 is the middle of the night. */
  get nightK() {
    return Math.round(nightK * 1000) / 1000;
  },
  /** Average work per frame in milliseconds; 16.7 is a full frame at 60 fps. */
  get frameMs() {
    return Math.round(frameMs * 100) / 100;
  },
  /** Advance the world by hand and repaint once: for checking the view without waiting. */
  step(hours = 0.5) {
    const until = game.hour + hours;
    let n = 0;
    while (game.hour < until && game.isPlaying() && n < 20000) {
      game.tick();
      citizens.sync(game);
      citizens.update(game, 1000 / CONFIG.ticksPerSecond);
      n++;
    }
    render(performance.now());
    return { hour: game.hour, census: citizens.census() };
  },
  redraw() {
    render(performance.now());
  },
  skipToRush() {
    if (game.phase === 'morning') game.advance();
    while (game.phase === 'build') game.tick();
  },
  skipDay() {
    if (game.phase === 'morning') game.advance();
    while (game.phase === 'build' || game.phase === 'rush') game.tick();
  },
};

export { game, BUILDINGS };


/** The pause button shows what pressing it will do. */
function paintPause(): void {
  const b = document.getElementById('pauseBtn');
  if (b) {
    b.innerHTML = inkIcon(game.paused ? 'play' : 'pause');
    b.classList.toggle('on', game.paused);
  }
}
paintPause();
for (const [id, icon] of [['zoomIn', 'plus'], ['zoomOut', 'minus'], ['zoomFit', 'fit']] as const) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = inkIcon(icon, id.length * 13);
}
