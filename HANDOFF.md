# HANDOFF — City in a Week

A new chat should be able to continue from this file alone. No secrets live here.

**Last updated:** after M1–M6. All six milestones are in and committed; the game is playable end to end.

**Live:** <https://scientist-crypto.github.io/city-in-a-week/> — public repo
`Scientist-crypto/city-in-a-week`. `.github/workflows/pages.yml` runs the tests, builds, and
publishes `dist/` to GitHub Pages on every push to `main`; a failing test blocks the deploy.
`vite.config.ts` sets `base: './'`, which is what makes the bundle work from a repo subpath — do
not change it to an absolute base.

**A home needs a road before anyone moves in.** `movePeople` checks `hasRoadAccess(i)` before it
lets a home grow. Do not swap that for `m.stranded`: `assignJobs` walks `homeTiles`, which skips
homes with nobody in them, so a home that has just emptied is missing from that list — which is
exactly the moment the check has to catch. Without it, a roadless house sheds its jobless people,
then reads as empty-and-fine and refills, for ever. Covered by `tests/population.test.ts`.

**Creative mode:** `new Game({ seed, pace, creative: true })`. One flag on `Game`, read in five
places in `sim/game.ts` — `canPlace` (no unlock gate, no money gate), `place` / `remove` (no
charge, no refund), `applyGrant` (none), `resolveDay` (the ledger is still computed and reported,
it just is not applied, and the end rules are skipped) and `advance` (day 7 is not the last). The
sim is otherwise identical: movement, happiness, traffic and events are untouched, so a creative
city fails in all the ordinary ways. It is carried in the save as an optional field, so saves
written before it existed still load as normal runs. Covered by `tests/creative.test.ts`.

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
| Hand-drawn art pass | **done** | one palette, painterly ground, distinct silhouettes, lane traffic, restyled HUD |
| Full crafted art pass | **done** | inked everything, baked sprites, eight real variants per building, sun-swung shadows, a light pass over the night, paper-and-ink HUD |
| Drawn furniture | **done** | every panel's edge generated as SVG, drawn icons, cover art on the title and end cards, ruled ledgers, a phone header that fits |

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
    paths.ts         road routes between two tiles, for the people to walk and drive
    diary.ts         the two lines the city writes about itself each night
  render/
    camera.ts        pan, zoom, screen↔world, tileAt
    ink.ts           the hand-drawn toolkit: bowed lines, off-register fills, hatching, grain
    sprites.ts       every building and tree, drawn once into its own canvas and reused
    draw.ts          ground, roads, buildings, cursor, day/night wash, the light pass
    citizens.ts      the people: routines, routes, driving, and how they are drawn
    ambience.ts      birds, chimney smoke, the one breeze the whole map sways in
    effects.ts       floating text, puffs, screen shake
  ui/
    paper.ts         hand-drawn edges for the panels, and the little drawn icons
    masthead.ts      the street the title and end cards draw of themselves
    hud.ts           top bar, build menu, tile tooltips, toasts
    modals.ts        title screen, morning card, night report, end screen
tests/               pathfinding, traffic, traffic-flow, economy, happiness, events, world,
                     balance, game/day-cycle/determinism (71 tests)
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
  A home's share of the day's arrivals scales with how many it holds (`arrivals * capacity / 6`), so a
  tower fills about three times as fast as a house. Without that, density cost the same per head and
  took the whole week to pay off, and no sane player would ever have built an apartment.
- Two consecutive days with money below zero, or happiness at 0, ends the run early.

## Decisions made, and why

- **Fictional setting.** Names come from a seeded word list in `grid.ts` (`cityName`). Nothing references a
  real place. Currency is a plain `$`.
- **Quick mode (90 s days)** sits on the title screen next to Normal, as asked.
- **Generous start, tight finish.** `CONFIG.money.grants` falls from 4,200 on day 1 to 800 on day 7, while
  `CONFIG.money.baseCost` climbs from 250 to 3,200, so the last two days are spent on what already exists.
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

| strategy | score | happiness | traffic | people | money | survived |
|---|---|---|---|---|---|---|
| garden | ~2,740 | 73 | 42 | 89 | $3,950 | 5/5 |
| office-rush | ~2,510 | 59 | 55 | 111 | $4,200 | 5/5 |
| careful | ~2,370 | 68 | 42 | 81 | $3,960 | 5/5 |
| sprawl | ~1,680 | 52 | 82 | 127 | $4,980 | 5/5 |
| careless | ~470 | 20 | 0 | 20 | −$715 | 2/5 |

The shape that was aimed for, and what the tests now pin down:

- **Several ways to play are worth playing.** Garden, office-rush and careful sit within 1.16× of each
  other on score and get there differently — a small contented town, a big busy one, or a balance.
- **Chasing growth costs mood.** Office-rush ends with 30 more people than careful and 9 points less
  happiness, because jams and long commutes both feed the mood target.
- **Sprawl is the cautionary tale that still survives.** It finishes with the most people and the most
  money and scores a third less, because 82 traffic is squared into the score penalty and drags the
  mood multiplier down with it. Being big is not the same as being good.
- **Careless usually goes broke**, on three seeds in five.

What was changed to get there (all in `config.ts` unless noted):

- `money.grants` cut on days 4–7 and `money.baseCost` raised, so the late week is tight.
- `happiness.trafficPenalty` 42 → 50 and `happiness.commutePenaltyPerTile` 1.6 → 2, so a jammed,
  stretched-out city feels it.
- `score.trafficPenalty` 1,800 → 3,000 (squared, so light traffic is still forgiven),
  `score.happinessFloorShare` 0.45 → 0.40 and `score.happinessSwing` 1.1 → 1.2, widening the gap
  between a happy city and a miserable one.
- `happiness.parkCoverage` 14 → 12 and park upkeep 16 → 21, because parks were the one cheap answer.
- Move-ins scale with a home's size (see "Key rules"), which is what makes apartments worth building.

Two findings worth keeping in mind before the next pass. The auto-player builds a dozen bus stops in a
careful run and that is *correct play* — capping it at one stop per five homes was tried and made the
policy measurably worse (traffic 42 → 62). And garden leads not because parks are overpowered but
because mood is a multiplier on everyone: 73 happiness over 89 people beats 59 over 111.

## The people

`src/render/citizens.ts` owns everyone you can see. Each resident belongs to a home, has the job the
sim gave them, and keeps a timetable of their own: leave home between 07:00 and 08:50, work until
some time after 16:00, and head back — with a 46% chance of stopping at the nearest shop or park
first. Short hops are walked, longer ones driven.

Cars keep their distance with `gapAhead`, which only counts a car as being *in front* when it is
travelling roughly the same way (`dot(headings) >= 0.35`). That test matters: without it two cars
crossing at a junction each braked for the other and neither ever moved again, and a whole evening's
traffic locked solid. Two more guards make a standstill impossible by construction — a car stopped
for more than 1.1 s creeps forward regardless of the car ahead, and one stopped for 8 s is moved to
its destination. `citizens.longestStill()` reports the worst standstill, and
`tests/traffic-flow.test.ts` runs a whole day on a grid city (and a crossroads with two streams
meeting head-on) and fails if anyone waits longer than 2.5 s.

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

The city is drawn as if by hand. That is a technical decision as much as an artistic one, and it
rests on three ideas, all of them in `src/render/ink.ts`:

1. **Nothing is straight.** `trace()` draws a path by bowing every edge out along its own normal and
   nudging every vertex. A jittered straight line still reads as machine-made; a bowed one does not.
2. **The colour sits off its line.** `ink()` fills a shape about half a pixel off register, then
   draws the outline over it — pen over paint, the way a person colouring in misses by a hair.
3. **Outlines are warm, not black.** `INK` is `#33281f`, and `inkOf(colour)` gives each fill its own
   dark relative, so a brick roof is outlined in deep brick rather than in the same grey as the sky.

On top of that: `hatch()` shades with parallel pen strokes instead of a wash of black alpha,
`speckle()` and `tufts()` give grain and blades, and `grainTile()` lays one 128px noise tile over
the whole board in `overlay` mode. All of it is deterministic — the wobble comes from an integer
seed — so a building looks the same in every frame and every session.

### Why it is affordable

Hand-drawn detail costs path operations, and a tile of brick courses is hundreds of them. So
**everything heavy is baked once and blitted**:

- `src/render/sprites.ts` draws each building at 3× into its own canvas, keyed by `kind:variant`.
  A forty-building city holds forty little canvases. Same for wild ground and ruins.
- Grass, water, shoreline, **the whole road network** and the lamp posts are painted into one
  offscreen map canvas (`class Ground`), rebuilt only when `game.version` changes.

What stays live each frame is only what has to move: congestion colour, jam pulses, water shimmer,
smoke, the shadow swinging with the sun, and the light pass. A 467-building city with 220 people on
the move renders in **1.6 ms** a frame at night and about 4 ms in daylight, against a 16.7 ms budget.

**A sprite canvas must be blitted with explicit width and height.** `drawImage(canvas, x, y)` uses
the canvas's *pixel* size, and these are 3× — leave the size off and every building comes out three
tiles wide. `SPRITE_W_OUT` / `SPRITE_H_OUT` exist for this, and getting it wrong is subtle: the city
still draws, it just quietly swallows the streets.

### Variants are real

A variant is not a hue shift. For a house it picks the roof shape (gable, hip, mansard), one or two
storeys, the wall material (plaster, brick, timber, render, stone — each with its own courses,
boards or grit), the roof colour, the fence (picket, hedge, low wall, none), whether there is a
dormer, which side the chimney is on, the door colour, what is in the window box and what is leaning
against the wall. Apartments vary by storey count, balcony pattern and whether the ground floor is a
shop. Shops vary by trade, and sell different things out front. Eight variants per kind, chosen from
`tile.variant + tileIndex`, so a terrace of eight houses is eight houses.

### Draw order

1. **Board** — a sheet of paper with a drawn edge.
2. **Ground** (cached) — grass with soft patches, grain, two or three clumps of blades per tile,
   bare patches, pebbles, wildflowers, worn desire-lines across the open; water in three depth
   bands with ripple marks; a wobbly sand shoreline with pebbles and reeds; then the roads.
3. **Roads** (cached, in the same canvas) — kerb casing, pavement with slab joints and grit, a dark
   kerb line, asphalt with patches and cracks, hand-painted markings whose dashes wander, zebra
   crossings at dead ends, drains, junction boxes, lamp posts.
4. **Water and wild tiles** — the moving light on the water, and the woods, which lean in one shared
   breeze (a shear around the foot of the tile, so the baked sprite can still sway).
5. **Roads, live** — congestion colour and jam pulses, eased by `class RoadFeel` so a jam spreads
   across the colour of a street over a few seconds rather than appearing complete.
6. **People** — see "The people".
7. **Buildings** — the sun's shadow (long west at dawn, short at noon, long east at dusk), then the
   sprite, then smoke, unsettled-household signs and no-road warnings.
8. **Cursor**, then **the light of the hour**, then **the light pass**.

### The light pass

`drawLights()` runs **after** `drawDayNight()`, with the camera re-applied. This matters: a lit
window painted under the night wash comes out muddy, because the dark is laid on top of it. Painted
after, a window is a light. Lamps get an additive pool from one cached gradient; each window gets an
additive bloom and a solid warm pane, and comes on at its own moment in the dusk — so a street
lights up unevenly, as a street does. How many windows are lit follows occupancy and the hour.

`shade()` and `mix()` take either `#rrggbb` or `rgb(...)`, because shaded colours get shaded again —
an earlier version only parsed hex and silently painted black plates under half the city.

### The furniture

Everything outside the map is drawn by the same hand, and for the same reason: a panel with a CSS
border and a rounded corner is the one thing on the screen that could have come from anywhere.

`src/ui/paper.ts` is where that happens. `paperize(el)` measures an element and writes an SVG of its
exact box into its own background — the wandering outline, the paper fill, the fibres and the hard
shadow, all in one drawn line, with the shadow being the same wandering line printed again
underneath. A `ResizeObserver` redraws it when the element changes shape, and it skips a redraw when
the size has not actually changed, because an outline that is regenerated every frame shimmers,
which is the opposite of looking drawn. The wobble is seeded from the element, so a panel keeps its
own shape across a session. `.inked` in the stylesheet exists only to get the CSS box out of the
way: `border: none`, `box-shadow: none`, transparent background.

Paperized: the top bar and build bar (as torn strips, which use a shorter sample step and a varying
amplitude), the four stat boxes, every build card, the tooltip, the diary, the round buttons, every
modal, and inside them the ledgers, the delta boxes, the notes, the seed field and every button.
Primary buttons take their colour as the drawn fill rather than a CSS background.

`inkIcon()` draws the pause, play, sound, mute, zoom and fit glyphs. They used to be characters from
the font — `❚❚`, `♪`, `🔇` — which is both the one place a system typeface shows through and a
reliable way to render nothing at all on some machines.

`src/ui/masthead.ts` draws the cover art: a short street painted with the game's own building
sprites, under a sun, some clouds and a few birds. The title card gets a stock row of it; the end
card gets **the player's own buildings**, in the proportions they actually built, shuffled along the
street deterministically from the seed. The ledger in the night report is ruled lines with a total
ruled off above it, rather than a stack of little boxes, because that is what a ledger is.

On a phone the top strip becomes two rows — name and clock above, the figures below, scrolling
sideways if they must — since four figures, a name and a clock do not fit across 375px.

### Checking it

`window.city` exposes `game`, `citizens`, `frameMs`, `nightK`, `step(hours)`, `redraw()`,
`skipToRush()` and `skipDay()`. Note that `skipDay()` stops at the night card without dismissing it,
so a caller has to `game.advance()` out of `night` and then out of `morning`.

Screenshots of the preview pane come back brighter than the canvas really is — judge the night by
sampling pixels (`getImageData`) rather than by eye, or you will chase a darkness that is already
there.

## Known gaps and rough edges

- Flooding shows as a shimmering blue wash only; no rain particles.
- Resuming a saved run re-shows the morning or night card for the phase it was saved in (deliberate).
- The auto-player is for balancing, not a demo mode; it is not wired to any button.
- `git` writes needed `dangerouslyDisableSandbox: true` in this environment; `npm` needs
  `--cache "$TMPDIR/npm-cache"` because the default npm cache is not writable here.
