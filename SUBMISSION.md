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

It is drawn by hand, and every mark is code. No art files, no fonts, no engine. Each edge is bowed
rather than ruled, each colour sits a hair off its outline the way it does when somebody colours in,
and the ink is warm charcoal mixed with whatever it is outlining. Shading is pen strokes; there is
paper grain over the whole board.

No two neighbours are the same building. A house picks its own roof shape, its own number of floors,
its own walls — brick with courses, timber with boards, render with grit — its own fence, its own
door, what is growing in the window box and what is leaning against the wall. Shops sell different
things out front. Apartments differ by height and by whether the ground floor is a shop.

At dusk the lamps come on and the windows light one at a time, each at its own moment, and the
shadows swing east as the day goes. There is chimney smoke, there are birds, and the evening report
ends with a line the city writes about the day it just had.

## How it's built

- `sim/` — the simulation. Deterministic (seeded, no wall-clock reads), and it never touches a
  screen, which is what makes a whole simulated day testable without a browser.
- `render/` — everything drawn to canvas: a small toolkit of hand-drawn marks, a sprite baker that
  draws each building once and reuses it, the ground and roads, and the people.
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
anyone is ever left stuck. All that drawn detail is affordable because it is baked: each building and
the whole ground are drawn once into their own canvas and reused, so a city of nearly 500 buildings
and 1,400 people still renders in a few milliseconds a frame — comfortably inside the budget for 60
frames a second.
