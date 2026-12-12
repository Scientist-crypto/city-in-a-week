# HANDOFF — City in a Week

A new chat should be able to continue from this file alone. No secrets live here.

**Last updated:** after M1–M4 (grid, buildings, traffic, economy, day cycle) landed and were committed.

## What this is

A browser city-builder: seven in-game days to grow a small **fictional** city on a 24×24 grid,
balancing Money, Happiness and Traffic. TypeScript + Vite + Canvas 2D, no engine, no backend.
The setting is deliberately generic — no real city, no real places.

Run it:

```bash
npm install
npm run dev
```

Tests: `npm test` (Vitest). Typecheck: `npm run typecheck`.

## Status

| Milestone | State | Notes |
|---|---|---|
| M1 grid, camera, place/remove, money | **done** | pan, zoom, drag-to-paint, hover ghost |
| M2 all buildings, unlock days, menu, tooltips | **done** | 9 buildings + bulldoze, live tile tooltips |
| M3 pathfinding, traffic, coloured roads, cars | **done** | BFS per home, trip-weighted congestion, animated cars and people |
| M4 happiness, economy, day cycle, night report | **done** | morning → build → rush → night, itemised report with plain-words reasons |
| M5 events, 7-day run, score, ratings, save/load | **partly** | run length, score, ratings and the end screen are in; **event cards and save/load are not written yet** |
| M6 polish, balancing, README | **partly** | sounds, day/night, touch and the README are in; **the 5-run balancing pass has not been done** |

## Next steps, in order

1. **Event cards (M5).** The plumbing is already there: `Game.mods` (`EconomyMods`), `Game.eventTitle`,
   `Game.eventLine`, `Game.blocked` (road tiles closed today) and `Tile.flooded` are all read by the sim
   and the UI, and cleared each morning in `Game.clearDailyEffects()`. What is missing:
   - `src/data/events.ts` — at least 10 `EventDef` objects, effects as **data**, each with a short funny line
     (generic voice, no real places).
   - `src/sim/events.ts` — pick one unused event per day with the seeded `Rng` (never repeat within a run)
     and apply its effects to `mods`/`blocked`/`flooded`.
   - Call it from `Game.advance()` where the new day starts, right before `applyGrant()`.
   - The morning modal already renders `eventTitle` and `eventLine`.
2. **Save and load (M5).** `localStorage`. The sim is deterministic, so either snapshot
   `{seed, pace, day, phase, money, happiness, tiles}` or replay an action log. Best score is already
   saved by `src/sim/rating.ts` (`ciaw.best`).
3. **Balancing pass (M6).** Write a headless runner under `tests/` that plays scripted strategies
   (careful, office-heavy, park-heavy, careless) across several seeds and prints the end state, then tune
   `src/config.ts` so a careful player can win and a careless one struggles.

## Architecture

One-way dependencies: `ui/` → `sim/` ← `render/`. The sim never touches the DOM or the canvas.

```
src/
  main.ts            boot, fixed-tick loop, all input (mouse, keyboard, touch), debug hook `window.city`
  config.ts          EVERY tunable number and the palette
  styles.css         the whole HUD look
  audio.ts           Web Audio blips, mute flag in localStorage
  sim/
    rng.ts           mulberry32 seeded RNG (the sim never calls Math.random)
    types.ts         Tile, Commute, CityMetrics, DayReport
    grid.ts          map generation, tile maths, city-name generator
    pathfinding.ts   assignJobs(): BFS per home over roads to the nearest free job
    traffic.ts       trips per road tile, congestion score, transit relief, road colour bands
    metrics.ts       computeMetrics(): one pass giving everything the UI and economy need
    economy.ts       computeFinance(): itemised day money; place/refund costs
    happiness.ts     happinessTarget() + settleHappiness()
    game.ts          state machine: phases, commands, day resolution, score
    rating.ts        city ratings, best run in localStorage, building counts
  render/
    camera.ts        pan, zoom, screen↔world, tileAt
    draw.ts          terrain, roads, buildings, hover ghost, day/night wash
    vehicles.ts      cars and people following the sim's commutes
    effects.ts       floating text, puffs, screen shake
  ui/
    hud.ts           top bar, build menu, tile tooltips, toasts
    modals.ts        title screen, morning card, night report, end screen
tests/               pathfinding, traffic, economy + happiness, game/day-cycle/determinism (38 tests)
```

### How a day runs

`morning` (paused, modal) → `build` (72% of the clock) → `rush` (28%) → `night` (paused, report) → next day.
Pause works in build and rush. One day is 180 s normally, 90 s in Quick mode; the sim ticks 10×/s
and rendering is separate, interpolating between ticks.

### Key rules

- A building joins the network through any orthogonally adjacent **road** tile. No road, no workers, no tax.
- Each home's workers walk a BFS over road tiles to the nearest workplace with a free slot; ties go to the
  lowest tile index, which is what keeps a seed reproducible.
- Traffic = trip-weighted average of (load ÷ road capacity) × 100, so it measures the jam people sit in.
- Transit multiplies a building's trips by (1 − share); the best stop in range wins, floored by
  `CONFIG.traffic.minReliefFactor`.
- Each night: homes whose residents all have work **grow**; homes with jobless residents **shrink**
  (the user asked for move-outs rather than idle unhappiness).
- Happiness drifts halfway to its target each night, so one bad day is survivable.
- Two consecutive days with money below zero, or happiness at 0, ends the run early.

## Decisions made, and why

- **Fictional setting.** Names come from a seeded word list in `grid.ts` (`cityName`). Nothing references a
  real place. Currency is a plain `$`.
- **Quick mode (90 s days)** sits on the title screen next to Normal, as asked.
- **Generous start, tight finish.** `CONFIG.money.grants` falls from 4,800 on day 1 to 1,400 on day 7.
- **A home starts with one household** the moment it is built, so it commutes and shows life immediately.
- **The night report is built from the ledger**, not from hand-written guesses: every line the player reads
  comes from the numbers the sim used that day.
- **UI is DOM, map is canvas.** Crisper text, easy styling, and the canvas stays about the map.
- Fewer UI files than the original plan (`ui/hud.ts` holds the top bar, build menu, tooltips and toasts;
  `ui/modals.ts` holds all four modals). Simpler to follow than six tiny files.
- `window.city` in `main.ts` is a debug hook (`city.game`, `city.skipToRush()`, `city.skipDay()`). Keep it;
  it makes manual testing much faster.

## Controls

Keys `1`–`9` pick a building, `X` bulldozes, `Esc` clears the tool, `Space` pauses, `M` mutes,
`F` fits the map, `+`/`−` zoom, arrows/WASD pan, `Enter` confirms the open modal.
Mouse: drag to paint, right-click to bulldoze, wheel to zoom, drag with no tool selected to pan.
Touch: tap to place, long-press to bulldoze, one finger drags to paint, two fingers pan and pinch.

## Known gaps and rough edges

- No event cards yet, so every day is weather-free and the morning card shows a generic headline.
- No save/load of a run in progress (best score is saved).
- Balance is a first pass only: it has not been played through five full runs and tuned.
- `git` writes needed `dangerouslyDisableSandbox: true` in this environment; `npm` needs
  `--cache "$TMPDIR/npm-cache"` because the default npm cache is not writable here.
