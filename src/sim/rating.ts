import { BUILDINGS, type BuildingKind } from '../config';
import { TILE_COUNT } from './grid';
import type { Game } from './game';

export interface Rating {
  title: string;
  line: string;
}

/**
 * A name for the city the player actually built, picked from the shape of the
 * run rather than the score. Order matters: the first match wins.
 */
export function rateCity(game: Game): Rating {
  const m = game.metrics;
  const counts = new Map<string, number>();
  for (let i = 0; i < TILE_COUNT; i++) {
    const k = game.tiles[i].building;
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const n = (k: string) => counts.get(k) ?? 0;
  const transit = n('metro') + n('bus');
  const jobsFilled = m.jobs > 0 ? m.employed / m.jobs : 0;

  if (game.endReason === 'bankrupt') {
    return { title: 'Receivership', line: 'The books never balanced. The city is being run by accountants now.' };
  }
  if (game.endReason === 'misery') {
    return { title: 'Ghost District', line: 'Everyone who could leave, left. The lights are still on, though.' };
  }
  if (game.traffic >= 72) {
    return { title: 'Traffic Nightmare', line: 'A fine city, if you never need to be anywhere on time.' };
  }
  if (n('office') >= 4 && jobsFilled > 0.7 && game.money > 12000) {
    return { title: 'Boomtown', line: 'Glass towers, full desks, and a treasury that hums. Growth at all costs.' };
  }
  if (transit >= 5 && game.traffic < 45) {
    return { title: 'Transit Capital', line: 'Half the city rides, so the roads stay quiet. Planners will write about this one.' };
  }
  if (n('park') >= 6 && game.happiness >= 70) {
    return { title: 'Garden City', line: 'Green on every corner. People move here and never explain why they stay.' };
  }
  if (game.happiness >= 78) {
    return { title: 'Peaceful Layout', line: 'Nothing flashy. Everything within reach. Quietly, the best kind of city.' };
  }
  if (m.population >= 90) {
    return { title: 'Dense and Humming', line: 'Packed in tight and somehow working. The lifts are the real bottleneck.' };
  }
  if (m.population < 25) {
    return { title: 'Sleepy Township', line: 'A week in and it is still mostly fields. Pleasant, if you like fields.' };
  }
  return { title: 'Working Town', line: 'An honest city: a bit crowded, a bit green, and it pays its bills.' };
}

/** Best score per pace, kept locally. */
const BEST_KEY = 'ciaw.best';

export interface BestRun {
  score: number;
  rating: string;
  seed: number;
  day: number;
}

export function loadBest(): BestRun | null {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    return raw ? (JSON.parse(raw) as BestRun) : null;
  } catch {
    return null;
  }
}

export function saveBest(run: BestRun): boolean {
  const best = loadBest();
  if (best && best.score >= run.score) return false;
  localStorage.setItem(BEST_KEY, JSON.stringify(run));
  return true;
}

/** Count of each building kind, for the end screen. */
export function buildingCounts(game: Game): { kind: BuildingKind; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (let i = 0; i < TILE_COUNT; i++) {
    const k = game.tiles[i].building;
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .map(([k, count]) => ({
      kind: k as BuildingKind,
      label: BUILDINGS[k as keyof typeof BUILDINGS].label,
      count,
    }))
    .sort((a, b) => b.count - a.count);
}
