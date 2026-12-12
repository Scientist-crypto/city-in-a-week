# HANDOFF — City in a Week

A new chat should be able to continue from this file alone. No secrets live here.

**Last updated:** after M1–M6. All six milestones are in and committed; the game is playable end to end.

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
| M5 events, 7-day run, score, ratings, save/load | **done** | 14 data-driven cards, one a day with no repeats; run saved to localStorage and offered on the title screen; score, ratings, best run |
| M6 polish, balancing, README | **done** | sounds, day/night wash, touch controls, README, and a balancing pass driven by a headless auto-player |
| Visual polish pass | **done** | board slab, cased roads, buildings with depth, night lamps and lit windows |
| Calm, lived-in city | **done** | in-game clock, daily routines, ambience, city diary, Calm pace |

## Next steps, if the work continues

Nothing is half-finished. Good next moves, in rough order of value:

1. **More event art and reactions.** Flood tiles are a blue wash today; rain particles, a flood toast and
   a card-flip animation on the morning modal would sell the events harder.
2. **A tutorial first minute.** Day 1 could nudge: "lay a road, then a home beside it".
3. **More replay hooks.** A daily seed, a run history list, or sharing a seed with its score.
4. **More ratings and events.** Both are data (`src/sim/rating.ts`, `src/data/events.ts`); adding to them
   needs no new logic.
5. **Balance follow-up.** `npx vitest run tests/balance.test.ts` prints the five-strategy table; re-run it
   after any change to `src/config.ts` — the assertions there are what keeps the game fair.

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
    events.ts        picks one card a day and turns its data into the day's effects
    save.ts          the run in localStorage (save, peek, load, clear)
    autoplay.ts      headless planner used by the balancing test
  data/events.ts     the event cards themselves: effects as data, not logic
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
Pause works in build and rush. One day is 300 s on Calm (the default), 180 s on Normal, 90 s on Quick;
the sim ticks 10×/s and rendering is separate, interpolating between ticks.

The phases also map onto an in-game wall clock, `game.hour` (`CONFIG.clock`): the build phase runs
06:30 → 16:30 and rush hour 16:30 → 21:00. That one number drives the people's routines, the light,
the soundscape and the clock in the top bar, so they can never drift apart.

### Key rules

- A building joins the network through any orthogonally adjacent **road** tile. No road, no workers, no tax.
- Each home's workers walk a BFS over road tiles to the nearest workplace with a free slot; ties go to the
  lowest tile index, which is what keeps a seed reproducible.
- Traffic = trip-weighted average of (load ÷ road capacity) × 100, so it measures the jam people sit in.
- Transit multiplies a building's trips by (1 − share); the best stop in range wins, floored by
  `CONFIG.traffic.minReliefFactor`.
- Each night: homes whose residents all have work **grow**; homes with jobless residents **shrink**
  (the user asked for move-outs rather than idle unhappiness).
- Happiness drifts 30% of the way to its target each night, so mood eases rather than swings.
- Move-ins ramp over the week (`CONFIG.population.moveInByDay`): word gets around slowly at first.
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

## Balance, as it stands

`tests/balance.test.ts` plays five strategies over five seeds with the auto-player in
`src/sim/autoplay.ts`. Latest run, averaged:

| strategy | score | happiness | traffic | people | survived |
|---|---|---|---|---|---|
| careful | ~2,350 | 72 | 44 | 71 | 5/5 |
| office-rush | ~2,930 | 65 | 49 | 101 | 5/5 |
| garden | ~2,140 | 73 | 46 | 67 | 5/5 |
| sprawl | ~2,370 | 54 | 79 | 120 | 5/5 |
| careless | ~390 | 16 | 0 | 12 | 2/5 |

So: several strategies are viable and score differently, growth without transit wrecks traffic, and a
careless player usually goes bankrupt. Road capacity was softened from 28 to 34 after this table, because
a hand-built single-corridor city hit 100 traffic too easily — re-run the table after further tuning.

## The people

`src/render/citizens.ts` owns everyone you can see. Each resident belongs to a home, has the job the
sim gave them, and keeps a timetable of their own: leave home between 07:00 and 08:50, work until
some time after 16:00, and head back — with a 46% chance of stopping at the nearest shop or park
first. Short hops are walked, longer ones driven.

Routes come from `src/sim/paths.ts` (`roadRouteBetween`, `nearestReachable`), are cached per
origin-destination pair, and are turned into a drivable line by offsetting each road centre to the
right-hand side of travel and rounding the corners with two Chaikin passes. Cars ease up to speed,
brake into their destination, crawl where the road is over capacity, and keep a gap from the car in
front (`gapAhead`, a per-tile bucket rebuilt each frame).

None of this feeds back into the simulation, so it cannot change a run's outcome — but it is testable:
`tests/citizens.test.ts` runs a whole day and checks the census (home / work / errand / travelling)
moves the way a day should.

`src/render/ambience.ts` holds the rest: one shared breeze for the trees, chimney smoke computed from
the clock rather than kept as state, and flocks of birds. `audio.ts` keeps a quiet bed under it all —
air, a low pad, a traffic hum that follows how many people are out, birds in the morning, crickets
after dark.

## The city diary

`src/sim/diary.ts` writes two calm sentences each night from the day's own numbers (who arrived, who
left, how the roads held up, how the mood moved), using the run's seeded RNG so a seed replays the
same. It shows under the night report and as a strip above the build bar.

## The look

The map is drawn in `src/render/draw.ts`, in this order: board slab → terrain (three close grass
tones scattered by tile variant, animated water, sand where land meets water) → roads (a dark casing
pass, then a surface pass tinted by congestion, then markings, jam glows and night lamps) →
buildings → cursor → day/night wash and vignette.

Buildings are drawn by `drawBuilding()`, which the build menu uses too, so the icons always match the
city. Each one gets a ground shadow, a dark plate underneath and the art lifted three pixels, which
fakes just enough height to read from above; the tile's `variant` tints it a few degrees so a row of
houses is not a row of clones. Windows light up at night in proportion to how full a home is.

The HUD takes its accent colours from `CONFIG.colors`: build cards carry their building's colour as a
top stripe and as their active glow, set from `hud.ts` as a `--tint` custom property.

## Known gaps and rough edges

- Flooding shows as a shimmering blue wash only; no rain particles.
- Resuming a saved run re-shows the morning or night card for the phase it was saved in (deliberate).
- The auto-player is for balancing, not a demo mode; it is not wired to any button.
- `git` writes needed `dangerouslyDisableSandbox: true` in this environment; `npm` needs
  `--cache "$TMPDIR/npm-cache"` because the default npm cache is not writable here.
