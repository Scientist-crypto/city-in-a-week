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

One palette, in `CONFIG.colors`, covers ground, water, streets and every building. Nothing in the
renderer invents a colour of its own. Light comes from the top-left, everything solid has a ground
shadow and a dark plate under art lifted a few pixels off it, and each building has a silhouette you
can name at a glance: a pitched roof and chimney, a parapet and water tank, glazing bands and a
setback top, an awning under a sign board, a park with a path, pond, trees and a bench. Parks have no
faces on them and nothing is a cartoon.

Drawing order, each frame:

1. **Board** — a slab with a soft shadow, so the map is a physical object.
2. **Ground** — painted once into an offscreen canvas and blitted. Grass with soft blobs over it that
   cross tile edges, which is what stops the map reading as a quilt of squares, plus tufts, bare
   patches, still water, and sand along every shoreline. Rebuilt only when the city changes.
3. **Water and planting** — the moving part: light bands, glints, shore foam, and three species of
   tree leaning in one shared breeze.
4. **Roads** — four passes of rounded pads bridged to their neighbours, so the network is one surface
   with rounded corners: casing, pavement, asphalt coloured by load, then dashed centre lines on
   through-roads and a dot at junctions. Load eases toward the simulation's figure, so a jam spreads
   along the colour of a street over a few seconds rather than snapping.
5. **People**, then **buildings**, then the cursor, then the light of the hour.

The quieter details are the ones that make it feel inhabited: lights coming on in windows, chimney
smoke in the evening, birds crossing in the morning, crickets at night, an audio bed that follows how
many people are outdoors, and a packing crate by the door of a home that cannot find work — a warning
you can see a day before anyone actually leaves.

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
| 312 buildings, 724 people, 220 of them moving | ~4.0 ms |
| 36 buildings, 515 people | ~1.7 ms |

What bought that: the ground is painted once into an offscreen canvas and blitted rather than redrawn
per tile; the street-lamp glow is one cached sprite instead of a gradient each; there are no per-tile
gradients or clipping paths in the per-frame path at all. A rolling average is kept at `frameMs` so
the cost is measurable rather than guessed at.

---

## 7. Three bugs worth writing down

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
