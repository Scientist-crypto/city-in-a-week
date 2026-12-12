import { CONFIG } from '../config';
import type { CityMetrics } from './types';

export interface HappinessBreakdown {
  target: number;
  parts: { label: string; value: number }[];
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Where happiness is heading, given the city as it stands. Happiness itself
 * drifts toward this each night, so one bad afternoon does not wreck a city.
 */
export function happinessTarget(m: CityMetrics): HappinessBreakdown {
  const h = CONFIG.happiness;
  const parts: { label: string; value: number }[] = [];
  parts.push({ label: 'Baseline', value: h.base });

  const workers = m.employed + m.jobless;
  if (workers > 0) {
    // Full employment is a plus, mass joblessness is the same size of minus.
    const share = m.employed / workers;
    parts.push({ label: 'Jobs people can reach', value: (share - 0.5) * 2 * h.employment });
  }

  if (m.homeCount > 0) {
    parts.push({
      label: 'Shops near homes',
      value: (m.shopCovered / m.homeCount - 0.5) * 2 * h.shopCoverage,
    });
    parts.push({
      label: 'Parks and water near homes',
      value: (m.parkCovered / m.homeCount - 0.5) * 2 * h.parkCoverage,
    });
  }

  parts.push({ label: 'Traffic', value: -(m.traffic / 100) * h.trafficPenalty });

  const over = Math.max(0, m.avgCommute - h.commuteFree);
  if (over > 0) parts.push({ label: 'Long commutes', value: -over * h.commutePenaltyPerTile });

  if (m.floodedInUse > 0) parts.push({ label: 'Flooding', value: -m.floodedInUse * h.floodPenalty });
  if (m.stranded.length > 0) {
    parts.push({ label: 'Homes with no road', value: -m.stranded.length * h.strandedPenalty });
  }

  const raw = parts.reduce((sum, p) => sum + p.value, 0);
  return { target: clamp(raw, 0, 100), parts };
}

/** Move happiness part of the way to its target, so changes read as a trend. */
export function settleHappiness(current: number, target: number): number {
  return clamp(current + (target - current) * CONFIG.happiness.settle, 0, 100);
}
