# City in a Week — project report

A browser city-builder with a seven-day clock. You lay roads, raise homes, bring in work, and try to
keep the place liveable while Money, Happiness and Traffic pull against each other. Every run starts
from a seed, so the same number gives the same map and two people can compare cities fairly.

Written in TypeScript against Canvas 2D and plain DOM. No game engine, no backend, no external art,
no licensed fonts, no network calls. The built bundle is 85 KB of JavaScript and 11 KB of CSS, and it
runs offline from a static folder.

This report covers what is in the repository, how it is put together, what the numbers say, and what
is still rough. If you only want to play it, the README is shorter.

---

## 1. What a run feels like

A day runs in four beats, and the whole week is seven of them.

| Beat | What happens |
|---|---|
| **Morning** | A grant lands, and you see what has unlocked today. |
| **Build** | Yours to spend. The clock runs; space pauses it. |
| **Rush hour** | Everyone commutes. Roads turn orange, then red, where they cannot cope. |
| **Night** | A report, written from the day's own ledger, tells you what moved and why. |

A day is five minutes on Calm (the default), three on Normal, ninety seconds on Quick. Two days
running out of money, or happiness reaching zero, ends the run early. After day seven you get a score
and a rating for the city you actually built.

The city has an in-game wall clock underneath all of this. Build runs 06:30 to 16:30, rush hour 16:30
to 21:00, and that single number drives the light, the sound, the clock in the top bar, and what every
resident is doing. Mornings are busy, nights are quiet, and you can watch the difference.

---

## 2. How it is built

```
src/
  config.ts          every tunable number and the whole palette
  main.ts            the loop, input, and the wiring between the three layers
  sim/               the game, and nothing that knows about a screen
  render/            everything drawn to canvas
  ui/                top bar, build menu, modals, tooltips, toasts
tests/               71 unit tests over the sim and the people
```

The dependency arrows only point one way: `ui/` and `render/` both depend on `sim/`, and `sim/`
depends on neither. The simulation never touches the DOM or a canvas, which is what makes a whole
simulated day assertable in Node.

**Determinism was a design constraint, not an afterthought.** The sim never calls `Math.random` and
never reads the clock. All randomness comes from a seeded `mulberry32` generator, and every tie in
the pathfinder breaks on the lowest tile index. The same seed gives the same map, the same events and
the same city, which is what makes the seed on the title screen worth sharing.

The loop is a fixed-tick accumulator at ten ticks a second, driven inside `requestAnimationFrame`,
with the frame delta capped at 64 ms so a background tab cannot fast-forward the week.

### The simulation

| File | Responsibility |
|---|---|
| `game.ts` | The state machine: phases, days, placement, the nightly resolve |
| `grid.ts` | The 24×24 board, terrain generation, the seeded city name |
| `pathfinding.ts` | BFS from homes to workplaces over road tiles |
| `paths.ts` | Road routes between two tiles, for the people you can see |
| `traffic.ts` | Trips per tile, congestion, transit relief, the colour bands |
| `economy.ts` | Grants, income, upkeep, the daily ledger |
| `happiness.ts` | The mood target, and the slow settle toward it |
| `metrics.ts` | Population, jobs, coverage — recomputed, never accumulated |
| `events.ts`, `data/events.ts` | The event deck and its conditions |
| `rating.ts` | The end-of-week score and what to call the city |
| `autoplay.ts` | A planner that plays the game on its own, for balancing |
| `diary.ts` | Two sentences about the day, built from the day's numbers |

### The people

`render/citizens.ts` owns everyone you can see, and it is the part I would show first.

Each resident belongs to a home, holds the job the simulation gave them, and keeps a timetable of
their own: leave home between 07:00 and 08:50, leave work after 16:00, and head back — with a 46%
chance of stopping at the nearest shop or park on the way. Short trips are walked, longer ones driven.

Routes are real. A BFS over road tiles gives the tile path, the points are offset to the right-hand
side of travel, two passes of Chaikin smoothing round the corners, and the result is sampled by arc
length so a car moves at a speed rather than a tile-per-tick. Routes are cached per origin-destination
pair and thrown away when the road network changes.

Cars accelerate gently and brake hard (42 against 150 units/s²), slow into their destination over the
last 26 px, and keep their distance using a per-tile bucket lookup. Brake lights come on when a car is
actually slowing, not on a timer.

Because none of this touches a canvas, a whole day of it runs in a unit test.

---

## 3. The art

The city is drawn as if by hand, and that is mostly a technical claim. Three rules do the work.

**Nothing is straight.** The path tracer bows every edge out along its own normal before it draws it.
This matters more than it sounds: a straight line with jittered endpoints still reads as
machine-made, because the straightness is in the middle, not the ends.

**The colour sits off its line.** Every shape is filled about half a pixel off register and then
outlined over the top — pen over paint, the way a person colouring in misses by a hair. It is the
single strongest cue that a picture was made by somebody.

**Outlines are warm, not black.** The ink is `#33281f`, and each fill gets its own dark relative, so
a brick roof is outlined in deep brick rather than in the same grey as the sky. Shading is parallel
pen strokes rather than a wash of black alpha, and one 128-pixel tile of paper grain lies over the
whole board.

All of the wobble is deterministic — it comes from an integer seed — which is what makes the next
part possible.

### Baking is what pays for it

Hand-drawn detail costs path operations, and a tile of brick courses is hundreds of them. So
everything heavy is drawn once and reused. Each building is rendered at 3× into its own canvas, keyed
by kind and variant. Grass, water, shoreline, the entire road network and the lamp posts go into one
cached map canvas, rebuilt only when the city changes. What is left live each frame is only what has
to move: congestion colour, water, smoke, the shadow swinging with the sun, and the lights.

### A variant is not a hue shift

For a house, the variant picks the roof shape (gable, hip or mansard), one or two storeys, the wall
material — plaster, brick, timber, render or stone, each with its own courses, boards or grit — the
roof colour, the fence (picket, hedge, low wall or none), whether there is a dormer, which side the
chimney is on, the door colour, what is growing in the window box and what is leaning against the
wall. Apartments vary by storey count, balcony pattern, and whether the ground floor is a shop. Shops
vary by trade and sell different things out front. Eight variants per kind, chosen from the tile, so a
terrace of eight houses is eight houses rather than one house eight times.

### The light goes on top of the night

The day/night wash is a dark screen-space gradient over the whole view. For a while the lit windows
were painted before it, which meant the dark was laid over the lights and every window came out
muddy. They are now a separate pass that runs after the wash, with the camera re-applied: lamps get
an additive pool from a cached gradient, and each window gets an additive bloom plus a warm pane, and
comes on at its own moment in the dusk — so a street lights up unevenly, as a street does. How many
windows are lit follows how full the building is and what time it is.

Building shadows swing with the hour: long to the west at dawn, short at noon, long to the east by
evening. It is the clearest sign on the board that the day is passing.

### Drawing order

1. **Board** — a sheet of paper with a drawn edge.
2. **Ground** (cached) — grass with soft patches, grain, clumps of blades, bare earth, pebbles,
   wildflowers, tracks worn across the open; water in three depth bands with ripple marks; a wobbly
   sand shoreline with pebbles and reeds.
3. **Roads** (cached) — kerb casing, pavement with slab joints and grit, asphalt with patches and
   cracks, markings whose dashes wander, zebra crossings at dead ends, drains, lamp posts.
4. **Water and woods** — the moving light, and trees leaning in one shared breeze.
5. **Roads, live** — congestion colour, eased so a jam spreads along a street over seconds.
6. **People**, then **buildings** with their shadows, then the cursor.
7. **The light of the hour**, then **the lights**.

The quieter details are the ones that make it feel inhabited: chimney smoke in the evening, birds
crossing in the morning, crickets at night, an audio bed that follows how many people are outdoors,
and a packing crate by the door of a home that cannot find work — a warning you can see a day before
anyone actually leaves.

The furniture follows the same hand: cream paper with a fibre texture, warm ink borders, every box
with four different corner radii, hard offset shadows instead of soft blur, and build cards pinned on
slightly crooked.

---

## 4. Balance

`tests/balance.test.ts` plays five strategies over five seeds with the planner in `sim/autoplay.ts`
and prints the table. Averaged, as it stands:

| strategy | score | happiness | traffic | people | money left | survived |
|---|---|---|---|---|---|---|
| garden | ~2,740 | 73 | 42 | 89 | $3,950 | 5/5 |
| office-rush | ~2,510 | 59 | 55 | 111 | $4,200 | 5/5 |
| careful | ~2,370 | 68 | 42 | 81 | $3,960 | 5/5 |
| sprawl | ~1,680 | 52 | 82 | 127 | $4,980 | 5/5 |
| careless | ~470 | 20 | 0 | 20 | −$715 | 2/5 |

What that shape is meant to say, and what the tests now hold it to:

- **Several ways to play are worth playing.** Garden, office-rush and careful land within 1.16× of
  each other and get there differently: a small contented town, a big busy one, or a balance.
- **Growth costs mood.** Office-rush finishes with thirty more people than careful and nine points
  less happiness, because jams and long commutes both feed the mood target.
- **Sprawl is the cautionary tale that survives.** Most people, most money, a third less score —
  82 traffic is squared into the score penalty and drags the mood multiplier down with it. Big is not
  the same as good.
- **Careless usually goes broke**, on three seeds in five.

Two findings from the last pass worth keeping:

The planner builds a dozen bus stops in a careful run, which looked like a bug. Capping it at one stop
per five homes made the policy measurably **worse** — traffic went 42 to 62 — so peppering cheap stops
is correct play, not a planner flaw.

Garden leads not because parks are overpowered but because mood multiplies across everyone:
73 happiness over 89 people beats 59 over 111. That is the whole argument of the game in one line.

---

## 5. Testing

71 unit tests, all passing, and the suite runs in under half a second.

| File | Tests | Covers |
|---|---|---|
| `game.test.ts` | 14 | Phases, placement rules, save and load, determinism |
| `events.test.ts` | 12 | Event conditions, effects, the deck |
| `economy.test.ts` | 10 | Grants, income, upkeep, the failure states |
| `balance.test.ts` | 8 | The five-strategy table and the shape it must keep |
| `world.test.ts` | 8 | Route finding, the diary, the day clock |
| `pathfinding.test.ts` | 7 | Home-to-work BFS, unreachable cases, tie-breaking |
| `traffic.test.ts` | 7 | Trips per tile, congestion, transit relief |
| `traffic-flow.test.ts` | 3 | A full day of traffic with nobody left standing |
| `citizens.test.ts` | 2 | A simulated day of routines, and a cut-off street |

The tests that earned their keep are the behavioural ones. `citizens.test.ts` builds a one-street town
and drives a whole day through it, asserting the census moves home → travelling → work → errand →
home. `traffic-flow.test.ts` runs a 220-person grid city for a day and fails if any traveller stands
still for more than 2.5 seconds.

---

## 6. Performance

The budget was 60 fps, and there is a lot of room under it.

| City | Frame cost |
|---|---|
| 467 buildings, 505 people, 220 of them moving, at night | ~1.6 ms |
| 527 buildings, 1,457 people, rush hour in daylight | ~4.1 ms |
| A normal week's city, 36 buildings | ~0.5 ms |

What bought that is baking. Every building is a canvas drawn once; the ground, the water and the
whole road network are one canvas drawn once; the lamp glow and the window bloom are single cached
gradients. There are no per-tile gradients or clipping paths in the per-frame path at all. A rolling
average is kept at `frameMs` so the cost is measured rather than guessed at.

---

## 7. Four bugs worth writing down

**Black masses under every building.** The shading helper parsed `#rrggbb` only, but it was being
handed its own `rgb(...)` output for the second shade, which produced `rgb(NaN,NaN,NaN)`. Canvas
ignores an invalid fill style and silently keeps the previous one, so half the city was painted with
whatever colour happened to be set. The parser takes both forms now. The lesson is that canvas fails
quietly — an invalid colour is not an error, it is last frame's colour.

**Traffic deadlocking at junctions.** The follow-distance check asked only "is there a car ahead of
me?" by position. At a crossroads, two cars crossing at right angles each satisfied that test for the
other, both braked to zero, and neither ever started again — one locked junction backed a queue down
the street for the rest of the day. A car now only counts as being in front if it is travelling
roughly the same way, which took the worst standstill in a grid city from 71 seconds to 1. Two guards
make a permanent stop impossible whatever else goes wrong: a car stopped for over a second creeps
forward regardless of the gap, and one stopped for eight seconds is moved to its destination.

**Every building three tiles wide.** Sprites are drawn at 3× into a canvas whose context is scaled,
so the canvas is 180 pixels across for 60 pixels of art. `drawImage(canvas, x, y)` uses the *pixel*
size, not the logical one — so every baked building came out three tiles wide and quietly swallowed
the streets behind it. The city still drew, and looked almost plausible; it just had no roads. The
fix is to always pass an explicit width and height. The lesson is that an API which defaults to the
backing-store size is a trap the moment you scale a context.

**Apartments nobody should have built.** Move-ins arrived per *home*, so a sixteen-resident apartment
filled at the same rate as a five-resident house. Density cost the same per head and took the whole
week to pay off, which quietly made one of the nine buildings a trap. A home's share of the day's
arrivals now scales with how many it holds. This one is worth noting because nothing was broken —
every test passed, the game ran fine, and the only symptom was a building that never made sense to
build. It took running five strategies over five seeds to see it.

---

## 8. What is still rough

- Flooding is a shimmering blue wash. It reads, but there is no rain and no debris.
- The auto-player is a balancing tool and is not wired to any button, so there is no demo mode.
- Resuming a saved run re-shows the card for the phase it was saved in. That is deliberate, but it
  looks like a glitch the first time.
- The balance table is measured by a planner, not by people. How the week actually *feels* to play is
  the one thing none of these numbers covers.

## 9. Running it

```bash
npm install
npm run dev     # then open the address Vite prints
npm test        # 71 unit tests
npm run build   # static bundle, hostable anywhere
```
