# City in a Week

**A seven-day city-builder, played entirely in the browser.**

Lay roads, raise homes, bring in work, and keep the place liveable, while Money, Happiness and
Traffic pull against each other. Every run starts from a seed, so the same number gives the same
map — a good city can be replayed, and beaten.

---

## Try it

```bash
npm install
npm run dev
```

Open the address it prints. `npm test` runs the test suite, `npm run build` produces a static
bundle that can be hosted anywhere — no server, no account, no network calls once it's loaded.

Built with TypeScript and Canvas 2D. No game engine, no backend, no third-party art or fonts. The
whole game ships as roughly 85 KB of JavaScript.

---

## What it is

A day runs in four beats — morning brings a grant, build is yours to spend, rush hour shows you what
you actually built, and night tells you why the numbers moved — and the whole week is seven of them.
Afterwards you get a score and a rating for the city you built.

Underneath, the city runs on its own in-game clock: mornings are busy, nights are quiet, and every
resident keeps a timetable of their own — home, to work, to a shop or a park, and back — walking the
short trips and driving the long ones along real routes, in lanes, with brake lights and queues that
actually clear.

The whole thing is one hand-drawn art style built from a single colour palette: painterly ground,
distinct silhouettes for every building, lane markings and rounded junctions, shimmering water with a
shoreline, lit windows at night, chimney smoke, birds, and a short line in the evening report about
the day the city just had.

## How it's built

- `sim/` — the simulation. Deterministic (seeded, no wall-clock reads), and it never touches a
  screen, which is what makes a whole simulated day testable without a browser.
- `render/` — everything drawn to canvas: the ground, the roads, the buildings, the people.
- `ui/` — the top bar, the build menu, the modals.

The dependency only runs one way — the interface and the renderer both depend on the simulation, and
the simulation depends on neither — which keeps the rules of the game separate from how it looks.

## Balance

A small planner plays the game under five different strategies and the results are pinned down by
tests, not just eyeballed: several sensible ways to play land within a close range of each other,
growing carelessly costs more in mood than it earns in people, and playing recklessly usually ends
the week bankrupt.

## Testing and performance

71 automated tests cover the simulation, the pathing, the economy and a full simulated day of city
life — including a test that runs an entire day of traffic across a 220-person city and fails if
anyone is ever left stuck. A city of over 700 people renders in about 4 milliseconds a frame, well
inside the budget for 60 frames a second.
