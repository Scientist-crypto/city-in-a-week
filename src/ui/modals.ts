import { BUILDINGS, BUILD_ORDER, CONFIG, moneyText, type Pace } from '../config';
import type { Game } from '../sim/game';
import { buildingCounts, loadBest, rateCity, saveBest } from '../sim/rating';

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
  return l.querySelector('.modal') as HTMLElement;
}

const sign = (n: number): string => (n > 0 ? `+${Math.round(n)}` : String(Math.round(n)));
const cls = (n: number): string => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted');

/** Title screen: seed, pace, and the best run so far. */
export function showStart(
  defaults: { seed: number; pace: Pace; saved?: { day: number; seed: number } | null },
  onStart: (seed: number, pace: Pace) => void,
  onContinue?: () => void,
): void {
  const best = loadBest();
  const saved = defaults.saved;
  const modal = open(
    `
    <div class="kicker">Seven days to build a city</div>
    <h2>City in a Week</h2>
    <p class="lede">You have seven days and a tight budget. Lay roads, raise homes, bring in work,
    and keep the place liveable. Every fix strains something else.</p>
    <h3>How a day goes</h3>
    <p><strong>Morning</strong> brings money. <strong>Build</strong> is yours to spend it.
    <strong>Rush hour</strong> shows you what you really built. <strong>Night</strong> tells you why the numbers moved.</p>
    <div class="field">
      <label for="seedInput">Seed — same seed, same map</label>
      <input id="seedInput" value="${defaults.seed}" inputmode="numeric" />
    </div>
    <div class="toggle-row">
      <button class="toggle ${defaults.pace === 'calm' ? 'on' : ''}" data-pace="calm">Calm · 5 min days</button>
      <button class="toggle ${defaults.pace === 'normal' ? 'on' : ''}" data-pace="normal">Normal · 3 min days</button>
      <button class="toggle ${defaults.pace === 'quick' ? 'on' : ''}" data-pace="quick">Quick · 90 sec days</button>
    </div>
    ${best ? `<div class="best">Best run: <strong>${best.score.toLocaleString()}</strong> — ${best.rating} (seed ${best.seed})</div>` : ''}
    <div class="btn-row">
      ${saved ? `<button class="btn primary" id="continueBtn">Continue day ${saved.day}</button>` : ''}
      <button class="btn ${saved ? '' : 'primary'}" id="startBtn">${saved ? 'New run' : 'Start building'}</button>
      <button class="btn" id="randomBtn">Random seed</button>
    </div>
  `,
    'title-card',
  );

  modal.querySelector('#continueBtn')?.addEventListener('click', () => {
    closeModal();
    onContinue?.();
  });

  let pace: Pace = defaults.pace;
  modal.querySelectorAll<HTMLElement>('.toggle').forEach((el) => {
    el.addEventListener('click', () => {
      pace = el.dataset.pace as Pace;
      modal.querySelectorAll('.toggle').forEach((o) => o.classList.toggle('on', o === el));
    });
  });

  const seedInput = modal.querySelector('#seedInput') as HTMLInputElement;
  modal.querySelector('#randomBtn')?.addEventListener('click', () => {
    seedInput.value = String(Math.floor(Math.random() * 1_000_000));
  });
  const go = () => {
    const seed = Number(seedInput.value.replace(/\D/g, '')) || Math.floor(Math.random() * 1_000_000);
    closeModal();
    onStart(seed, pace);
  };
  modal.querySelector('#startBtn')?.addEventListener('click', go);
  seedInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
}

/** Morning card: the grant, anything newly unlocked, and today's event. */
export function showMorning(game: Game, onContinue: () => void): void {
  const unlocked = BUILD_ORDER.filter((k) => BUILDINGS[k].unlockDay === game.day);
  const modal = open(`
    <div class="kicker">Day ${game.day} of ${CONFIG.days} · Morning</div>
    <h2>${game.eventTitle ?? dayHeadline(game)}</h2>
    <p class="lede">${game.eventLine ?? ''}</p>
    <div class="ledger">
      <div class="row"><span>Morning grant</span><span class="pos">${moneyText(game.lastGrant)}</span></div>
      <div class="row total"><span>In the treasury</span><span>${moneyText(game.money)}</span></div>
    </div>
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
  if (game.day === CONFIG.days) return 'The last day';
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

    <div class="btn-row"><button class="btn primary" id="nextBtn">${r.day >= CONFIG.days ? 'See the final city' : `On to day ${r.day + 1}`}</button></div>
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
  const isBest = saveBest({ score, rating: rating.title, seed: game.seed, day: game.day });
  const best = loadBest();
  const counts = buildingCounts(game);

  const reason =
    game.endReason === 'bankrupt'
      ? `The run ended on day ${game.day}: two days in the red.`
      : game.endReason === 'misery'
        ? `The run ended on day ${game.day}: happiness hit zero.`
        : `You made it through all ${CONFIG.days} days.`;

  const modal = open(`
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
      <button class="btn primary" id="againBtn">Play this seed again</button>
      <button class="btn" id="newBtn">New city</button>
    </div>
  `);
  modal.querySelector('#againBtn')?.addEventListener('click', () => {
    closeModal();
    onReplay(true);
  });
  modal.querySelector('#newBtn')?.addEventListener('click', () => {
    closeModal();
    onReplay(false);
  });
}
