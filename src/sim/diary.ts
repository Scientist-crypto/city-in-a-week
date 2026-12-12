/**
 * The city diary: two calm sentences at the end of each day, written from the
 * numbers the sim actually used. No judgement, no scolding — just what the day
 * looked like from a window in the city.
 */

import type { Rng } from './rng';

export interface DiaryInput {
  day: number;
  population: number;
  movedIn: number;
  movedOut: number;
  employed: number;
  jobless: number;
  jobs: number;
  traffic: number;
  happiness: number;
  happinessBefore: number;
  shopCovered: number;
  parkCovered: number;
  homeCount: number;
  jammed: number;
  eventTitle: string | null;
  net: number;
}

const pick = (rng: Rng, list: string[]): string => list[Math.floor(rng.next() * list.length)] ?? list[0];

/** What happened today, in one sentence. */
function opening(d: DiaryInput, rng: Rng): string {
  if (d.homeCount === 0) {
    return pick(rng, [
      'Quiet ground, open sky, and nobody here yet.',
      'The surveyors left their pegs in the grass and went home.',
      'Nothing stood here today but weather.',
    ]);
  }
  if (d.movedIn > 0 && d.movedOut === 0) {
    return pick(rng, [
      `${d.movedIn} new neighbour${d.movedIn === 1 ? '' : 's'} arrived, boxes and all.`,
      `${d.movedIn} more ${d.movedIn === 1 ? 'person' : 'people'} picked up keys today.`,
      `Removal vans in the morning: ${d.movedIn} moved in.`,
    ]);
  }
  if (d.movedOut > 0) {
    return pick(rng, [
      `${d.movedOut} resident${d.movedOut === 1 ? '' : 's'} packed up and left for work elsewhere.`,
      `Curtains came down on ${d.movedOut} window${d.movedOut === 1 ? '' : 's'} tonight.`,
      `${d.movedOut} of our neighbours moved on, looking for work.`,
    ]);
  }
  return pick(rng, [
    'An ordinary day: the same faces, the same route to work.',
    'Nothing much changed, and nobody minded.',
    'A still day. The town kept its shape.',
  ]);
}

/** How it felt, in one sentence. */
function closing(d: DiaryInput, rng: Rng): string {
  if (d.jammed > 2 || d.traffic > 75) {
    return pick(rng, [
      'The evening traffic sat still long enough for people to turn their engines off.',
      'Tail lights backed up past the junction again.',
      'Everyone was late home; the roads are at their limit.',
    ]);
  }
  if (d.jobless > d.employed && d.jobless > 2) {
    return pick(rng, [
      'Too many people had nowhere to be this morning.',
      'The buses out of town were busier than the ones coming in.',
      'There is work to be found, but not here yet.',
    ]);
  }
  if (d.homeCount > 0 && d.parkCovered / d.homeCount > 0.6) {
    return pick(rng, [
      'The park filled up slowly after five and emptied at dusk.',
      'Somebody fed the birds by the green until the light went.',
      'Children on the grass until the lamps came on.',
    ]);
  }
  if (d.homeCount > 0 && d.shopCovered / d.homeCount < 0.4) {
    return pick(rng, [
      'The nearest shop is a long walk, and people say so.',
      'Half the city carries its groceries a good distance home.',
    ]);
  }
  if (d.happiness > d.happinessBefore + 1.5) {
    return pick(rng, [
      'Windows open, music somewhere, a good mood on the street.',
      'People stayed out talking after dark.',
      'A warm evening, and the city seemed pleased with itself.',
    ]);
  }
  if (d.happiness < d.happinessBefore - 1.5) {
    return pick(rng, [
      'The mood is thinner than it was. People notice these things.',
      'Shorter conversations at the bus stop tonight.',
    ]);
  }
  if (d.net < 0) {
    return pick(rng, [
      'The accounts went out in the evening post, and they do not read well.',
      'More went out of the treasury than came in.',
    ]);
  }
  return pick(rng, [
    'Lights on one by one, then off again.',
    'The last bus went through at nine and the streets emptied.',
    'A calm night, and the lamps did their work.',
  ]);
}

export function writeDiary(d: DiaryInput, rng: Rng): string {
  return `${opening(d, rng)} ${closing(d, rng)}`;
}
