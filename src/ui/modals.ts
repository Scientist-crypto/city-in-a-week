import { BUILDINGS, BUILD_ORDER, CONFIG, moneyText, type BuildingKind, type Pace } from '../config';
import type { Game } from '../sim/game';
import { buildingCounts, loadBest, rateCity, saveBest } from '../sim/rating';
import { paperize, ruleHeadings } from './paper';
import { drawMasthead } from './masthead';

const layer = () => document.getElementById('modalLayer') as HTMLElement;

export function closeModal(): void {
  const l = layer();
  l.classList.remove('show');
  l.innerHTML = '';
}

function open(html: string, extraClass = ''): HTMLElement {
  const l = layer();
  l.innerHTML = `<div class="modal ${extraClass}">${html}</div>`;
  l.classList.add('show');
  const modal = l.querySelector('.modal') as HTMLElement;
  // Drawn edges, not CSS boxes: the card, every ledger on it, and a pen rule
  // under each heading.
  paperize(modal, { seed: hashOf(extraClass + html.length), rough: 1.5, line: 2.3, shadow: 5 });
  modal.querySelectorAll<HTMLElement>('.ledger, .delta, .best, .field input, .notes li').forEach((el, i) => {
    paperize(el, {
      seed: 900 + i * 131,
      rough: 0.9,
      line: 1.6,
      shadow: el.classList.contains('delta') ? 2.2 : 0,
      fill: 'deep',
      fibre: false,
    });
  });
  // Buttons are drawn too: a button that is a rounded rectangle with a
  // gradient on it is the most anonymous thing an interface can own.
  modal.querySelectorAll<HTMLElement>('.btn, .toggle').forEach((el, i) => {
    const primary = el.classList.contains('primary');
    paperize(el, {
      seed: 1700 + i * 217,
      rough: 1.1,
      line: 2,
      shadow: 3,
      fibre: !primary,
      fill: primary ? 'tint' : 'paper',
      tint: primary ? '#b05a3a' : '',
    });
  });
  requestAnimationFrame(() => ruleHeadings(modal));
  return modal;
}

/** A seed from anything, so a card's wobble is its own. */
function hashOf(v: string | number): number {
  const s = String(v);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const sign = (n: number): string => (n > 0 ? `+${Math.round(n)}` : String(Math.round(n)));
const cls = (n: number): string => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted');

/** Title screen: seed, pace, and the best run so far. */
export function showStart(
  defaults: {
    seed: number;
    pace: Pace;
    creative?: boolean;
    saved?: { day: number; seed: number } | null;
  },
  onStart: (seed: number, pace: Pace, creative: boolean) => void,
  onContinue?: () => void,
): void {
  const best = loadBest();
  const saved = defaults.saved;
  const modal = open(
    `
    <div class="masthead" id="masthead"></div>
    <div class="kicker">Seven mornings, seven nights</div>
    <h2>City in a Week</h2>
    <p class="lede">A field, a small grant, and seven days. Lay the roads, raise the homes, find
    people work and somewhere to buy their milk. Nothing here is free, and every fix pulls on
    something else.</p>
    <h3>How a day goes</h3>
    <p><strong>Morning</strong> hands you money and the day's news. <strong>Build</strong> is yours
    to spend it. <strong>Rush hour</strong> is the town telling you what you actually built.
    <strong>Night</strong> adds it up, and the city writes a line about the day it just had.</p>
    <div class="field">
      <label for="seedInput">Seed — the same number draws the same valley</label>
      <input id="seedInput" value="${defaults.seed}" inputmode="numeric" />
    </div>
    <div class="toggle-row" id="modeRow">
      <button class="toggle ${defaults.creative ? '' : 'on'}" data-mode="week">The week<small>seven days, real money</small></button>
      <button class="toggle ${defaults.creative ? 'on' : ''}" data-mode="creative">Creative<small>build what you like</small></button>
    </div>
    <div class="toggle-row">
      <button class="toggle ${defaults.pace === 'calm' ? 'on' : ''}" data-pace="calm">Calm<small>five minutes a day</small></button>
      <button class="toggle ${defaults.pace === 'normal' ? 'on' : ''}" data-pace="normal">Steady<small>three minutes a day</small></button>
      <button class="toggle ${defaults.pace === 'quick' ? 'on' : ''}" data-pace="quick">Quick<small>ninety seconds</small></button>
    </div>
    ${best ? `<div class="best">Best so far: <strong>${best.score.toLocaleString()}</strong> — ${best.rating}, on seed ${best.seed}</div>` : ''}
    <div class="btn-row">
      ${saved ? `<button class="btn primary" id="continueBtn">Back to day ${saved.day}</button>` : ''}
      <button class="btn ${saved ? '' : 'primary'}" id="startBtn">${saved ? 'Start over' : 'Break ground'}</button>
      <button class="btn" id="randomBtn">Another valley</button>
    </div>
  `,
    'title-card',
  );

  // The cover art: the game draws a little street of its own buildings.
  const slot = modal.querySelector('#masthead') as HTMLElement | null;
  if (slot) {
    const paint = (): void => {
      const w = Math.round(slot.offsetWidth);
      if (w < 40) return;
      const art = drawMasthead(w, 104, defaults.seed);
      if (art) {
        slot.innerHTML = '';
        slot.append(art);
      }
    };
    requestAnimationFrame(paint);
  }

  modal.querySelector('#continueBtn')?.addEventListener('click', () => {
    closeModal();
    onContinue?.();
  });

  let pace: Pace = defaults.pace;
  const paceCards = [...modal.querySelectorAll<HTMLElement>('.toggle[data-pace]')];
  const drawPaces = (): void => {
    paceCards.forEach((el, i) => {
      const on = el.classList.contains('on');
      paperize(el, {
        seed: 1700 + i * 217,
        rough: on ? 1.4 : 1.1,
        line: on ? 2.4 : 1.7,
        shadow: on ? 4 : 2,
        fibre: true,
        fill: on ? 'deep' : 'paper',
        tint: on ? '#d8a74e' : '',
        wash: 0.3,
      });
    });
  };
  drawPaces();
  paceCards.forEach((el) => {
    el.addEventListener('click', () => {
      pace = el.dataset.pace as Pace;
      paceCards.forEach((o) => o.classList.toggle('on', o === el));
      drawPaces();
    });
  });

  let creative = defaults.creative ?? false;
  const modeCards = [...modal.querySelectorAll<HTMLElement>('.toggle[data-mode]')];
  const note = document.createElement('p');
  note.className = 'mode-note';
  modal.querySelector('#modeRow')?.after(note);
  const drawModes = (): void => {
    modeCards.forEach((el, i) => {
      const on = el.classList.contains('on');
      paperize(el, {
        seed: 2600 + i * 331,
        rough: on ? 1.4 : 1.1,
        line: on ? 2.4 : 1.7,
        shadow: on ? 4 : 2,
        fibre: true,
        fill: on ? 'deep' : 'paper',
        tint: on ? '#7d9a5e' : '',
        wash: 0.3,
      });
    });
    note.textContent = creative
      ? 'No budget, nothing locked, and the week never ends. Roads, jobs and shops still work the way they do — the city can still be a bad one, it just cannot bankrupt you. Creative runs are not scored.'
      : 'Seven days, one grant each morning, and a score at the end.';
  };
  drawModes();
  modeCards.forEach((el) => {
    el.addEventListener('click', () => {
      creative = el.dataset.mode === 'creative';
      modeCards.forEach((o) => o.classList.toggle('on', o === el));
      drawModes();
    });
  });

  const seedInput = modal.querySelector('#seedInput') as HTMLInputElement;
  modal.querySelector('#randomBtn')?.addEventListener('click', () => {
    seedInput.value = String(Math.floor(Math.random() * 1_000_000));
  });
  const go = () => {
    const seed = Number(seedInput.value.replace(/\D/g, '')) || Math.floor(Math.random() * 1_000_000);
    closeModal();
    onStart(seed, pace, creative);
  };
  modal.querySelector('#startBtn')?.addEventListener('click', go);
  seedInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
}

/** Morning card: the grant, anything newly unlocked, and today's event. */
export function showMorning(game: Game, onContinue: () => void): void {
  const unlocked = game.creative ? [] : BUILD_ORDER.filter((k) => BUILDINGS[k].unlockDay === game.day);
  const modal = open(`
    <div class="kicker">${game.creative ? `Day ${game.day}` : `Day ${game.day} of ${CONFIG.days}`} · Morning</div>
    <h2>${game.eventTitle ?? dayHeadline(game)}</h2>
    <p class="lede">${game.eventLine ?? ''}</p>
    ${
      game.creative
        ? ''
        : `<div class="ledger">
      <div class="row"><span>Morning grant</span><span class="pos">${moneyText(game.lastGrant)}</span></div>
      <div class="row total"><span>In the treasury</span><span>${moneyText(game.money)}</span></div>
    </div>`
    }
    ${
      unlocked.length > 0
        ? `<h3>Unlocked today</h3><div class="ledger">${unlocked
            .map(
              (k) =>
                `<div class="row"><span>${BUILDINGS[k].label}</span><span class="muted">${BUILDINGS[k].blurb}</span></div>`,
            )
            .join('')}</div>`
        : ''
    }
    <div class="btn-row"><button class="btn primary" id="goBtn">Start the day</button></div>
  `);
  modal.querySelector('#goBtn')?.addEventListener('click', () => {
    closeModal();
    onContinue();
  });
}

function dayHeadline(game: Game): string {
  if (game.day === 1) return 'A field and a plan';
  if (game.day === CONFIG.days && !game.creative) return 'The last day';
  if (game.happiness < 40) return 'The mood is turning';
  if (game.traffic > 60) return 'The roads are full';
  return `Day ${game.day} begins`;
}

/** Night report: the day's money, the day's stats, and why they moved. */
export function showReport(game: Game, onContinue: () => void): void {
  const r = game.report;
  if (!r) return onContinue();

  const income = r.income
    .map((e) => `<div class="row"><span>${e.label}</span><span class="pos">${moneyText(e.amount)}</span></div>`)
    .join('');

  const modal = open(`
    <div class="kicker">Day ${r.day} · Night report${r.eventTitle ? ` · ${r.eventTitle}` : ''}</div>
    <h2>${r.net >= 0 ? 'A day in the black' : 'A day in the red'}</h2>
    ${r.diary ? `<p class="diary-quote">${r.diary}</p>` : ''}

    <h3>Money</h3>
    <div class="ledger">
      ${income || '<div class="row"><span>No income yet</span><span class="muted">$0</span></div>'}
      <div class="row"><span>Building upkeep</span><span class="neg">−${moneyText(r.buildingUpkeep)}</span></div>
      <div class="row"><span>City services</span><span class="neg">−${moneyText(r.baseCost)}</span></div>
      <div class="row total"><span>Net for the day</span><span class="${cls(r.net)}">${r.net >= 0 ? '+' : '−'}${moneyText(Math.abs(r.net))}</span></div>
    </div>

    <h3>Where the city stands</h3>
    <div class="delta-grid">
      ${delta('Money', moneyText(r.moneyAfter), r.moneyAfter - r.moneyBefore, true)}
      ${delta('Happiness', String(Math.round(r.happinessAfter)), r.happinessAfter - r.happinessBefore)}
      ${delta('Traffic', String(Math.round(r.trafficAfter)), r.trafficAfter - r.trafficBefore, false, true)}
      ${delta('People', String(r.populationAfter), r.populationAfter - r.populationBefore)}
    </div>

    ${r.notes.length > 0 ? `<h3>Why</h3><ul class="notes">${r.notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}

    <div class="btn-row"><button class="btn primary" id="nextBtn">${r.day >= CONFIG.days && !game.creative ? 'See the final city' : `On to day ${r.day + 1}`}</button></div>
  `);
  modal.querySelector('#nextBtn')?.addEventListener('click', () => {
    closeModal();
    onContinue();
  });
}

function delta(label: string, value: string, change: number, money = false, lowerBetter = false): string {
  const good = lowerBetter ? change < 0 : change > 0;
  const colour = Math.abs(change) < 0.5 ? 'muted' : good ? 'pos' : 'neg';
  const text = money ? `${change >= 0 ? '+' : '−'}${moneyText(Math.abs(change))}` : sign(change);
  return `<div class="delta"><div class="k">${label}</div><div class="v">${value}</div><div class="d ${colour}">${Math.abs(change) < 0.5 ? 'steady' : text}</div></div>`;
}

/** End screen: score, rating, what you built, and the replay buttons. */
export function showEnd(
  game: Game,
  onReplay: (sameSeed: boolean) => void,
): void {
  const rating = rateCity(game);
  const score = game.score;
  const isBest = game.creative
    ? false
    : saveBest({ score, rating: rating.title, seed: game.seed, day: game.day });
  const best = loadBest();
  const counts = buildingCounts(game);

  const reason =
    game.endReason === 'bankrupt'
      ? `The run ended on day ${game.day}: two days in the red.`
      : game.endReason === 'misery'
        ? `The run ended on day ${game.day}: happiness hit zero.`
        : `You made it through all ${CONFIG.days} days.`;

  const modal = open(`
    <div class="masthead" id="endMast"></div>
    <div class="kicker">${game.name} · seed ${game.seed}</div>
    <h2>${rating.title}</h2>
    <p class="lede">${rating.line}</p>
    <div class="score-big">${score.toLocaleString()}</div>
    <div class="best">${reason}${isBest ? ' · <strong>New best run</strong>' : best ? ` · best ${best.score.toLocaleString()}` : ''}</div>

    <h3>Final numbers</h3>
    <div class="delta-grid">
      <div class="delta"><div class="k">Happiness</div><div class="v">${Math.round(game.happiness)}</div></div>
      <div class="delta"><div class="k">Traffic</div><div class="v">${Math.round(game.traffic)}</div></div>
      <div class="delta"><div class="k">People</div><div class="v">${game.metrics.population}</div></div>
      <div class="delta"><div class="k">Money</div><div class="v">${moneyText(game.money)}</div></div>
    </div>

    <h3>What you built</h3>
    <div class="ledger">
      ${counts.map((c) => `<div class="row"><span>${c.label}</span><span>${c.count}</span></div>`).join('') || '<div class="row"><span>Nothing at all</span><span>0</span></div>'}
    </div>

    <div class="btn-row">
      <button class="btn primary" id="againBtn">This valley again</button>
      <button class="btn" id="newBtn">Another valley</button>
    </div>
  `);
  // The cover for the end card is the city they actually built: a street made
  // from their own mix of buildings, in the proportions they chose.
  const slot = modal.querySelector('#endMast') as HTMLElement | null;
  if (slot) {
    const street: BuildingKind[] = [];
    const built = counts.filter((c) => c.kind !== 'road');
    const total = built.reduce((n, c) => n + c.count, 0);
    for (const c of built) {
      const share = total > 0 ? Math.max(1, Math.round((c.count / total) * 9)) : 1;
      for (let i = 0; i < share && street.length < 10; i++) street.push(c.kind);
    }
    // Shuffle them along the street, deterministically, so it is a street and
    // not a sorted list of buildings.
    for (let i = street.length - 1; i > 0; i--) {
      const j = (game.seed + i * 977) % (i + 1);
      [street[i], street[j]] = [street[j], street[i]];
    }
    requestAnimationFrame(() => {
      const w = Math.round(slot.offsetWidth);
      if (w < 40) return;
      const art = drawMasthead(w, 104, game.seed + game.day, 2, street.length > 0 ? street : undefined);
      if (art) {
        slot.innerHTML = '';
        slot.append(art);
      }
    });
  }

  modal.querySelector('#againBtn')?.addEventListener('click', () => {
    closeModal();
    onReplay(true);
  });
  modal.querySelector('#newBtn')?.addEventListener('click', () => {
    closeModal();
    onReplay(false);
  });
}
