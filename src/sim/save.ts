import { Game, type SaveData } from './game';

const KEY = 'ciaw.run';

/** Keep the run in localStorage so a closed tab is not a lost city. */
export function saveRun(game: Game): void {
  if (game.phase === 'over') return clearRun();
  try {
    localStorage.setItem(KEY, JSON.stringify(game.toSave()));
  } catch {
    // Storage full or blocked: not worth interrupting the game over.
  }
}

export function peekRun(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    return data.v === 1 && Array.isArray(data.tiles) ? data : null;
  } catch {
    return null;
  }
}

export function loadRun(): Game | null {
  const data = peekRun();
  return data ? Game.fromSave(data) : null;
}

export function clearRun(): void {
  localStorage.removeItem(KEY);
}
