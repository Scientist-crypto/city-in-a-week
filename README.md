# City in a Week

Seven days to turn a field into a city. Lay roads, raise homes, bring in work, and keep the place
liveable while Money, Happiness and Traffic pull against each other. Every run starts from a seed,
so a good city can be replayed — and beaten.

**[Play it in your browser](https://scientist-crypto.github.io/city-in-a-week/)** — no install, no
sign-in, no backend. Once the page has loaded, the whole game runs in your tab and your progress
stays in that browser.

Browser game. TypeScript, Vite, Canvas 2D. No engine, no backend, no external art or fonts.

## Run it locally

```bash
npm install
npm run dev
```

Then open the address Vite prints. `npm test` runs the unit tests, `npm run build` makes a static
bundle you can host anywhere — every push to `main` builds it and publishes it to the link above,
and the tests have to pass first.

## Two ways to play

**The week** is the game: seven days, a grant each morning, a score at the end.

**Creative** takes the budget away. Nothing costs anything, nothing is locked behind a day, and
the week never ends — day eight just follows day seven. Everything else holds: people still need
a road to their door, a job they can reach and a shop nearby, and traffic still jams, so a
creative city can still be a bad one. It just cannot bankrupt you. Creative runs are not scored.

Pick the mode on the title screen, next to the pace.

## How to play

A day is about three minutes (90 seconds in Quick mode) and runs in four beats:

1. **Morning** — a grant lands in the treasury, and you see what has unlocked.
2. **Build** — spend it. The clock runs; press space to pause whenever you like.
3. **Rush hour** — everyone commutes. Roads turn orange, then red, where they cannot cope.
4. **Night** — the report tells you what changed and, in plain words, why.

After day seven you get a score, a rating for the city you actually built, and a Play Again button.
Two days running out of money, or happiness hitting zero, ends the run early.

### The rules that matter

- Every building needs a **road** touching it. No road, no workers, no income.
- Residents walk to the **nearest workplace they can reach by road**. If they cannot reach one, they
  move out and your population shrinks.
- Homes want a **shop** within three tiles and a **park** or waterfront nearby, or happiness slides.
- Traffic is measured as congestion people actually sit in. A **bus stop** lifts a fifth of the trips
  near it off the roads; a **metro station** lifts over half.
- Bulldozing refunds half.

### What you can build

| | Unlocks | Does |
|---|---|---|
| Road | day 1 | Carries commuters; each tile has a capacity |
| House | day 1 | Five residents |
| Shop | day 1 | Income, four jobs, happier homes within 3 tiles |
| Park | day 1 | No income; happiness and flood protection |
| Office Park | day 2 | Eighteen jobs and the biggest tax income; heavy traffic |
| Bus Stop | day 2 | Cheap traffic relief within 2 tiles |
| Apartment | day 3 | Sixteen residents on one tile |
| Metro Station | day 4 | Expensive; strong traffic relief within 4 tiles |
| Water Restoration | day 2 | Built on the shore; lifts everything near the water |

### Controls

| | |
|---|---|
| `1`–`9` | pick a building |
| `X` | bulldoze · `Esc` clears the tool |
| drag | paint roads and buildings |
| right-click | bulldoze one tile |
| `Space` | pause · `M` mute · `F` fit the map |
| wheel, `+`/`−` | zoom · arrows or WASD pan |
| `Enter` | confirm the open card |

On a tablet: tap to place, long-press to bulldoze, drag with one finger to build, two fingers to pan
and pinch to zoom.

## Seeds

The seed is shown in the top left and sets the map, so the same seed always gives the same city to
build on. Click it to copy, type it on the title screen to replay it, and compare scores on equal ground.

## Project layout

```
src/config.ts    every tunable number in one file
src/sim/         grid, pathfinding, traffic, economy, happiness, the day cycle (no DOM in here)
src/render/      camera, canvas drawing, cars, effects
src/ui/          top bar, build menu, tooltips, modals
tests/           Vitest unit tests for pathfinding, traffic, economy, happiness and the day cycle
```

`HANDOFF.md` tracks what is done, what is next, and why the design is the way it is.
