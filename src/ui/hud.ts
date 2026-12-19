import { BUILDINGS, BUILD_ORDER, CONFIG, moneyText, type BuildingKind } from '../config';
import { drawBuilding } from '../render/draw';
import { roadBand } from '../sim/traffic';
import { tileDist } from '../sim/grid';
import type { Game } from '../sim/game';
import { paperize } from './paper';
import { ink, INK, inkBlob, alpha } from '../render/ink';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export type Tool = BuildingKind | 'erase' | null;

/** Top bar, build menu, tooltip and toasts. */
export class Hud {
  tool: Tool = 'road';
  onToolChange?: (tool: Tool) => void;

  private cards = new Map<string, HTMLElement>();
  private lastMoney = 0;
  private lastPop = 0;
  /** Displayed figures chase the real ones, so nothing in the bar ever jumps. */
  private shown = { money: 0, happy: 0, traffic: 0, pop: 0 };
  private diaryTimer = 0;

  constructor() {
    this.buildMenu();
    // Every panel gets a drawn edge rather than a CSS rectangle. The top bar
    // is a torn strip of paper; the rest are cards.
    paperize($('topbar'), { seed: 11, edge: 'torn', rough: 1.5, line: 2.1, shadow: 4 });
    paperize($('buildbar'), { seed: 29, edge: 'torn', rough: 1.4, line: 2.1, shadow: 4 });
    paperize($('tooltip'), { seed: 47, rough: 1.1, line: 1.9, shadow: 3 });
    paperize($('diary'), { seed: 63, edge: 'torn', rough: 1.6, line: 1.8, shadow: 3, fill: 'deep' });
    // The four figures sit in their own ruled boxes on the strip.
    document.querySelectorAll<HTMLElement>('.stat').forEach((el, i) => {
      paperize(el, { seed: 300 + i * 191, rough: 0.8, line: 1.5, shadow: 0, fill: 'deep', fibre: false });
    });
    for (const id of ['zoomIn', 'zoomOut', 'zoomFit', 'pauseBtn', 'muteBtn']) {
      const el = document.getElementById(id);
      if (el) paperize(el, { seed: id.length * 97 + id.charCodeAt(0), rough: 0.9, line: 1.8, shadow: 2.4, fibre: false });
    }
  }

  // ------------------------------------------------------------- build menu

  private buildMenu(): void {
    const bar = $('buildbar');
    bar.innerHTML = '';

    for (const kind of BUILD_ORDER) {
      const def = BUILDINGS[kind];
      const card = document.createElement('div');
      card.className = 'build-card';
      card.dataset.kind = kind;
      // The card wears the building's own colour, so the menu is scannable.
      card.style.setProperty('--tint', CONFIG.colors[kind]);

      const canvas = document.createElement('canvas');
      canvas.width = 80;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(80 / 44, 80 / 44);
        drawBuilding(ctx, kind, 44, { occupancy: 4, capacity: 5, flat: true });
      }

      card.append(canvas);
      const name = document.createElement('div');
      name.className = 'card-name';
      name.textContent = def.label;
      const cost = document.createElement('div');
      cost.className = 'card-cost';
      cost.textContent = moneyText(def.cost);
      const key = document.createElement('div');
      key.className = 'card-key';
      key.textContent = def.hotkey;
      card.append(name, cost, key);

      if (def.unlockDay > 1) {
        const lock = document.createElement('div');
        lock.className = 'card-lock';
        lock.textContent = `D${def.unlockDay}`;
        card.append(lock);
      }

      // Each card is its own piece of card stock, with its own wobble and a
      // wash of the building's colour.
      paperize(card, {
        seed: kind.length * 311 + kind.charCodeAt(0) * 17,
        rough: 1.1,
        line: 2,
        shadow: 3,
        tint: CONFIG.colors[kind],
        wash: 0.14,
      });

      card.addEventListener('click', () => this.setTool(kind, true));
      card.addEventListener('pointerenter', () => this.showCardTip(card, kind));
      card.addEventListener('pointerleave', () => this.hideTooltip());
      bar.append(card);
      this.cards.set(kind, card);
    }

    const erase = document.createElement('div');
    erase.className = 'build-card erase';
    erase.dataset.kind = 'erase';
    erase.innerHTML =
      '<canvas width="80" height="80"></canvas><div class="card-name">Bulldoze</div><div class="card-cost">+50% back</div><div class="card-key">X</div>';
    const ec = erase.querySelector('canvas')?.getContext('2d');
    if (ec) drawWreckingBall(ec);
    paperize(erase, { seed: 7731, rough: 1.1, line: 2, shadow: 3, tint: '#c2503c', wash: 0.14 });
    erase.addEventListener('click', () => this.setTool('erase', true));
    bar.append(erase);
    this.cards.set('erase', erase);
  }

  /** Clicking the active card clears it; pressing its hotkey just keeps it. */
  setTool(tool: Tool, toggle = false): void {
    if (tool && tool !== 'erase' && !this.creative && BUILDINGS[tool].unlockDay > this.currentDay) return;
    this.tool = toggle && this.tool === tool ? null : tool;
    for (const [kind, card] of this.cards) {
      card.classList.toggle('active', kind === this.tool);
    }
    this.onToolChange?.(this.tool);
  }

  private currentDay = 1;
  private creative = false;

  toolByHotkey(key: string): Tool | undefined {
    if (key.toLowerCase() === 'x') return 'erase';
    for (const kind of BUILD_ORDER) if (BUILDINGS[kind].hotkey === key) return kind;
    return undefined;
  }

  // ---------------------------------------------------------------- top bar

  update(game: Game): void {
    this.currentDay = game.day;
    this.creative = game.creative;

    $('cityName').textContent = game.name;
    $('seedChip').textContent = `seed ${game.seed} · ${game.pace}`;

    const money = Math.round(game.money);
    const upkeepToday = this.estimateUpkeep(game);
    if (game.creative) {
      $('statMoney').textContent = '∞';
      // The bill is still worth knowing, even when nobody is paying it. No
      // "· free" note here: the box ellipsises anything longer, and the ∞
      // above it has already said so.
      $('statMoneySub').textContent = `upkeep ${moneyText(upkeepToday)}/day`;
    } else {
      this.shown.money = approach(this.shown.money, money, 0.16, 1);
      $('statMoney').textContent = moneyText(Math.round(this.shown.money));
      $('statMoneySub').textContent = `upkeep ${moneyText(upkeepToday)}/day`;
      if (money !== this.lastMoney) {
        this.flash('money');
        this.lastMoney = money;
      }
    }

    this.shown.happy = approach(this.shown.happy, game.happiness, 0.05, 0.2);
    $('statHappy').textContent = String(Math.round(this.shown.happy));
    ($('meterHappy') as HTMLElement).style.width = `${this.shown.happy}%`;

    // Congestion eases in and out, so a jam builds on the meter the way it builds on the road.
    this.shown.traffic = approach(this.shown.traffic, game.traffic, 0.035, 0.2);
    $('statTraffic').textContent = String(Math.round(this.shown.traffic));
    ($('meterTraffic') as HTMLElement).style.width = `${this.shown.traffic}%`;

    const pop = game.metrics.population;
    this.shown.pop = approach(this.shown.pop, pop, 0.1, 0.4);
    $('statPop').textContent = String(Math.round(this.shown.pop));
    $('statPopSub').textContent = `${game.metrics.employed} working · ${game.metrics.jobs} jobs`;
    if (pop !== this.lastPop) {
      this.flash('pop');
      this.lastPop = pop;
    }

    $('clockTime').textContent = clockText(game.hour);

    $('dayLabel').textContent = game.creative ? `Day ${game.day}` : `Day ${game.day} of ${CONFIG.days}`;
    const pill = $('phasePill');
    pill.textContent = game.paused && game.phase === 'build' ? 'Paused' : phaseLabel(game);
    pill.dataset.phase = game.phase;
    const progress = Math.min(1, game.dayTick / game.ticksThisDay);
    ($('dayProgress') as HTMLElement).style.width = `${progress * 100}%`;
    const left = Math.ceil(game.secondsLeft);
    $('timer').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

    for (const [kind, card] of this.cards) {
      if (kind === 'erase') continue;
      const def = BUILDINGS[kind as BuildingKind];
      const locked = !game.creative && def.unlockDay > game.day;
      card.classList.toggle('locked', locked);
      card.classList.toggle('unaffordable', !game.creative && !locked && def.cost > game.money);
      const lock = card.querySelector('.card-lock');
      if (lock) lock.textContent = locked ? `D${def.unlockDay}` : '';
    }
  }

  /** Buildings plus the city services bill: what tonight will cost. */
  private estimateUpkeep(game: Game): number {
    let sum = game.baseCostToday;
    for (const t of game.tiles) if (t.building) sum += BUILDINGS[t.building].upkeep;
    return sum;
  }

  private flash(stat: string): void {
    const el = document.querySelector(`.stat[data-stat="${stat}"]`);
    if (!el) return;
    el.classList.add('flash');
    window.setTimeout(() => el.classList.remove('flash'), 260);
  }

  /** Put the night's diary line on screen for a while. */
  setDiary(text: string): void {
    if (!text) return;
    $('diaryText').textContent = text;
    $('diary').classList.add('show');
    window.clearTimeout(this.diaryTimer);
    this.diaryTimer = window.setTimeout(() => $('diary').classList.remove('show'), 13000);
  }

  // ---------------------------------------------------------------- tooltip

  private showCardTip(card: HTMLElement, kind: BuildingKind): void {
    const def = BUILDINGS[kind];
    const rect = card.getBoundingClientRect();
    const rows: string[] = [];
    if (def.residents) rows.push(row('Residents', `up to ${def.residents}`));
    if (def.jobs) rows.push(row('Jobs', String(def.jobs)));
    if (def.income) rows.push(row('Trade income', `${moneyText(def.income)}/day`));
    if (def.taxPerWorker) rows.push(row('Tax per worker', `${moneyText(def.taxPerWorker)}/day`));
    if (def.capacity) rows.push(row('Road capacity', `${def.capacity} trips`));
    if (def.auraRadius) rows.push(row('Happiness aura', `+${def.auraBonus} within ${def.auraRadius}`));
    if (def.reliefRadius) rows.push(row('Traffic relief', `−${Math.round((def.reliefShare ?? 0) * 100)}% within ${def.reliefRadius}`));
    rows.push(row('Upkeep', `${moneyText(def.upkeep)}/day`));

    this.setTooltip(
      `<h4>${def.label} · ${moneyText(def.cost)}</h4><div class="muted">${def.blurb}</div>${rows.join('')}`,
      rect.left + rect.width / 2,
      rect.top - 10,
      true,
    );
  }

  /** Live tooltip for a map tile: what it is, and what it is doing to the city. */
  showTileTip(game: Game, i: number, sx: number, sy: number): void {
    const t = game.tiles[i];
    const m = game.metrics;
    const rows: string[] = [];
    let title: string;
    let blurb = '';

    if (t.building) {
      const def = BUILDINGS[t.building];
      title = def.label;
      if (t.building === 'road') {
        const load = m.load[i] ?? 0;
        const cap = def.capacity ?? 1;
        const band = roadBand(m.util[i] ?? 0);
        rows.push(row('Traffic on this tile', `${load.toFixed(0)} / ${cap} trips`));
        rows.push(
          row(
            'Status',
            band === 'jam' ? '<span class="warn">Jammed</span>' : band === 'busy' ? 'Busy' : 'Clear',
          ),
        );
        if (game.blocked.has(i)) rows.push(row('Closed', 'Roadworks today'));
      } else if (def.residents) {
        const commutes = m.commutes.filter((c) => c.home === i);
        const employed = commutes.reduce((s, c) => s + c.workers, 0);
        rows.push(row('Residents', `${t.occupancy} / ${def.residents}`));
        rows.push(
          row(
            'With a job',
            employed === t.occupancy && employed > 0
              ? `${employed} (all of them)`
              : `<span class="${employed < t.occupancy ? 'warn' : ''}">${employed}</span>`,
          ),
        );
        if (commutes.length > 0) {
          const avg = commutes.reduce((s, c) => s + c.dist * c.workers, 0) / Math.max(1, employed);
          rows.push(row('Average commute', `${avg.toFixed(0)} tiles`));
        }
        if (!game.hasRoadAccess(i)) rows.push(row('Road', '<span class="warn">None next door</span>'));
      } else if (def.jobs) {
        const taken = m.commutes.filter((c) => c.job === i).reduce((s, c) => s + c.workers, 0);
        rows.push(row('Jobs filled', `${taken} / ${def.jobs}`));
        if (def.income) rows.push(row('Trade income', `${moneyText(def.income)}/day`));
        if (def.taxPerWorker) rows.push(row('Tax today', `${moneyText(taken * def.taxPerWorker)}`));
        if (!game.hasRoadAccess(i)) rows.push(row('Road', '<span class="warn">None next door</span>'));
      } else {
        if (def.auraRadius) {
          const homes = countHomesInRange(game, i, def.auraRadius);
          rows.push(row('Homes it lifts', `${homes} within ${def.auraRadius} tiles`));
        }
        if (def.reliefRadius) {
          rows.push(row('Trips lifted', `${Math.round((def.reliefShare ?? 0) * 100)}% within ${def.reliefRadius}`));
        }
      }
      rows.push(row('Upkeep', `${moneyText(def.upkeep)}/day`));
      rows.push(row('Bulldoze refund', moneyText(Math.round(def.cost * CONFIG.money.refundRate))));
    } else {
      const names: Record<string, string> = {
        grass: 'Open ground',
        water: 'Water',
        tree: 'Woodland',
        ruin: 'Derelict building',
      };
      title = names[t.terrain] ?? 'Ground';
      if (t.terrain === 'water') blurb = 'Nothing can be built here, but the shoreline is valuable.';
      if (t.terrain === 'tree') blurb = 'Clearing the trees costs a little extra.';
      if (t.terrain === 'ruin') blurb = 'Pulling this down is expensive.';
      if (t.lowLying) rows.push(row('Low ground', 'Floods first in heavy rain'));
      const clear = CONFIG.money.clearCost[t.terrain];
      if (clear) rows.push(row('Clearing cost', moneyText(clear)));
      if (this.tool && this.tool !== 'erase') {
        const check = game.canPlace(i, this.tool);
        rows.push(
          row(
            `Place ${BUILDINGS[this.tool].label}`,
            check.ok ? moneyText(check.cost) : `<span class="warn">${check.reason}</span>`,
          ),
        );
      }
    }

    this.setTooltip(
      `<h4>${title}</h4>${blurb ? `<div class="muted">${blurb}</div>` : ''}${rows.join('')}`,
      sx,
      sy,
      false,
    );
  }

  private setTooltip(html: string, sx: number, sy: number, above: boolean): void {
    const tip = $('tooltip');
    tip.innerHTML = html;
    tip.classList.add('show');
    const r = tip.getBoundingClientRect();
    let x = sx + 16;
    let y = above ? sy - r.height - 6 : sy + 16;
    if (above) x = sx - r.width / 2;
    x = Math.max(10, Math.min(window.innerWidth - r.width - 10, x));
    y = Math.max(10, Math.min(window.innerHeight - r.height - 10, y));
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  hideTooltip(): void {
    $('tooltip').classList.remove('show');
  }

  // ----------------------------------------------------------------- toasts

  toast(text: string): void {
    const layer = $('toastLayer');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    layer.append(el);
    window.setTimeout(() => el.remove(), 2600);
  }
}

/** Move a displayed number toward the real one, snapping when it is close enough. */
function approach(shown: number, target: number, rate: number, snap: number): number {
  const next = shown + (target - shown) * rate;
  return Math.abs(target - next) < snap ? target : next;
}

/** The in-game wall clock, as people would say it. */
function clockText(hour: number): string {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function row(k: string, v: string): string {
  return `<div class="row"><span class="muted">${k}</span><span>${v}</span></div>`;
}

function countHomesInRange(game: Game, i: number, r: number): number {
  let n = 0;
  for (let j = 0; j < game.tiles.length; j++) {
    const k = game.tiles[j].building;
    if (k && BUILDINGS[k].residents && tileDist(i, j) <= r) n++;
  }
  return n;
}

function phaseLabel(game: Game): string {
  switch (game.phase) {
    case 'morning':
      return 'Morning';
    case 'build':
      return 'Build';
    case 'rush':
      return 'Rush hour';
    case 'night':
      return 'Night';
    default:
      return 'Over';
  }
}


/**
 * The bulldoze icon: a wrecking ball on its chain, swung at a half-fallen
 * wall. Drawn with the same pen as the city, because a flat red disc with a
 * white cross in it is the one thing on screen that could have come from
 * anywhere.
 */
function drawWreckingBall(g: CanvasRenderingContext2D): void {
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // The wall, mid-collapse: three courses, the top one coming apart.
  const brick = '#b4705a';
  ink(g, [[14, 64], [40, 64], [40, 44], [14, 44]], 9001, { fill: brick, lw: 1.8, amp: 0.8 });
  g.strokeStyle = alpha(INK, 0.45);
  g.lineWidth = 1.4;
  for (let i = 1; i < 3; i++) {
    g.beginPath();
    g.moveTo(14, 44 + i * 6.6);
    g.lineTo(40, 44 + i * 6.6);
    g.stroke();
  }
  // Bricks knocked loose, tumbling off the top.
  ink(g, [[42, 40], [51, 37], [53, 43], [44, 46]], 9002, { fill: brick, lw: 1.5, amp: 0.6 });
  ink(g, [[20, 33], [29, 31], [30, 37], [21, 39]], 9003, { fill: brick, lw: 1.5, amp: 0.6 });

  // Dust, in little puffs.
  for (let i = 0; i < 3; i++) {
    inkBlob(g, 18 + i * 9, 68 - i * 2, 5 - i * 0.6, 3.4 - i * 0.4, 9100 + i, {
      fill: 'rgba(216,206,182,0.9)',
      ink: alpha(INK, 0.3),
      lw: 1.1,
    });
  }

  // The chain, then the ball.
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(63, 8);
  g.quadraticCurveTo(61, 20, 57, 29);
  g.stroke();
  inkBlob(g, 54, 38, 11, 11, 9200, { fill: '#6f6a63', lw: 2 });
  // A highlight on the ball, so it reads as iron rather than a circle.
  g.fillStyle = 'rgba(255,255,255,0.3)';
  g.beginPath();
  g.ellipse(50, 34, 3.4, 2.4, -0.5, 0, Math.PI * 2);
  g.fill();
}
