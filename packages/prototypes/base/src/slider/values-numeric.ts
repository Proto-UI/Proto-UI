import { list, text } from '@proto.ui/core/authoring';
import { clamp, isFiniteNumber, percentage, snapToGrid } from '../progress/range';

/**
 * The arithmetic of a list of slider values. Each function is pure and repeats itself instead of
 * looping, so that an authored action and a derived value can call it on every target.
 */

export type SliderValuesCollisionBehavior = 'push' | 'swap' | 'none';

/** What a slot of the list may become. `gap` is the smallest distance of two neighbours. */
export interface SliderValuesLimits {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly gap: number;
}

/** `problem` is '' or says why no list meets the limits. The list is then the one that was given. */
export interface SliderValuesProposal {
  readonly problem: string;
  readonly values: number[];
  readonly index: number;
}

export function sameValues(
  left: readonly number[],
  right: readonly number[],
  index: number = 0
): boolean {
  if (list.length(left) !== list.length(right)) return false;
  if (index >= list.length(left)) return true;
  if (list.at(left, index, 0) !== list.at(right, index, 0)) return false;
  return sameValues(left, right, index + 1);
}

export function finiteValues(values: readonly number[], index: number = 0): boolean {
  if (index >= list.length(values)) return true;
  return isFiniteNumber(list.at(values, index, 0)) && finiteValues(values, index + 1);
}

/** Moves the item at `index` down until the one before it is not greater. */
function settle(values: readonly number[], index: number): number[] {
  if (index < 1) return list.copy(values);
  const before = list.at(values, index - 1, 0);
  const item = list.at(values, index, 0);
  if (before <= item) return list.copy(values);
  return settle(list.with(list.with(values, index, before), index - 1, item), index - 1);
}

export function sortedValues(values: readonly number[], index: number = 1): number[] {
  if (index >= list.length(values)) return list.copy(values);
  return sortedValues(settle(values, index), index + 1);
}

/** Each pair of neighbours has to keep its distance. */
function gapProblem(values: readonly number[], gap: number, index: number = 1): string {
  if (index >= list.length(values)) return '';
  const distance = list.at(values, index, 0) - list.at(values, index - 1, 0);
  if (!isFiniteNumber(distance)) return 'nonfinite-intermediate';
  return distance < gap ? 'minimum-distance' : gapProblem(values, gap, index + 1);
}

function boundsProblem(
  values: readonly number[],
  limits: SliderValuesLimits,
  index: number = 0
): string {
  if (index >= list.length(values)) return '';
  const item = list.at(values, index, 0);
  if (!isFiniteNumber(item)) return 'nonfinite-intermediate';
  if (item < limits.min || item > limits.max) return 'invalid-bounds';
  return boundsProblem(values, limits, index + 1);
}

/** `proposed`, unless it breaks a limit. `given` is the list from before. */
function within(
  given: readonly number[],
  proposed: readonly number[],
  from: number,
  to: number,
  limits: SliderValuesLimits
): SliderValuesProposal {
  const outside = boundsProblem(proposed, limits);
  const problem = outside === '' ? gapProblem(proposed, limits.gap) : outside;
  if (problem === '') return { problem, values: list.copy(proposed), index: to };
  return { problem, values: list.copy(given), index: from };
}

/** One slot moves between its neighbours. They never give way. */
export function constrainSlot(
  values: readonly number[],
  index: number,
  wanted: number,
  limits: SliderValuesLimits
): SliderValuesProposal {
  const count = list.length(values);
  if (!isFiniteNumber(wanted))
    return { problem: 'nonfinite-request', values: list.copy(values), index };
  if (index < 0 || index >= count || index % 1 !== 0)
    return { problem: 'invalid-index', values: list.copy(values), index };
  const bounded = clamp(wanted, limits.min, limits.max);
  const before = index > 0 ? list.at(values, index - 1, 0) : bounded;
  const raised = bounded < before ? before : bounded;
  const after = index + 1 < count ? list.at(values, index + 1, 0) : raised;
  const next = list.with(values, index, raised > after ? after : raised);
  const problem = gapProblem(next, limits.gap);
  return { problem, values: problem === '' ? next : list.copy(values), index };
}

/** The lowest and highest place of a slot that leaves room for all the others. */
function lowest(index: number, limits: SliderValuesLimits): number {
  return limits.min + index * limits.gap;
}
function highest(index: number, count: number, limits: SliderValuesLimits): number {
  return limits.max - (count - 1 - index) * limits.gap;
}

function pushUp(
  values: readonly number[],
  history: readonly number[],
  index: number,
  limits: SliderValuesLimits
): number[] {
  if (index >= list.length(values)) return list.copy(values);
  const low = list.at(values, index - 1, 0) + limits.gap;
  const now = list.at(values, index, 0);
  const then = list.at(history, index, 0);
  const restored = now < then ? now : then;
  const next = clamp(restored, low, highest(index, list.length(values), limits));
  return pushUp(list.with(values, index, next), history, index + 1, limits);
}

function pushDown(
  values: readonly number[],
  history: readonly number[],
  index: number,
  limits: SliderValuesLimits
): number[] {
  if (index < 0) return list.copy(values);
  const high = list.at(values, index + 1, 0) - limits.gap;
  const now = list.at(values, index, 0);
  const then = list.at(history, index, 0);
  const restored = now > then ? now : then;
  const next = clamp(restored, lowest(index, limits), high);
  return pushDown(list.with(values, index, next), history, index - 1, limits);
}

/** One slot moves and the others make room. They go back at most to where `history` has them. */
function push(
  values: readonly number[],
  history: readonly number[],
  index: number,
  wanted: number,
  limits: SliderValuesLimits
): number[] {
  const count = list.length(values);
  const placed = list.with(
    values,
    index,
    clamp(wanted, lowest(index, limits), highest(index, count, limits))
  );
  return pushDown(pushUp(placed, history, index + 1, limits), history, index - 1, limits);
}

/** What a drag of one slot asks for. `start` is the list from before the drag. */
export function collide(
  behavior: SliderValuesCollisionBehavior,
  values: readonly number[],
  start: readonly number[],
  index: number,
  wanted: number,
  limits: SliderValuesLimits
): SliderValuesProposal {
  const count = list.length(values);
  const room = limits.max - limits.min;
  const given = list.copy(values);
  if (!isFiniteNumber(wanted)) return { problem: 'nonfinite-request', values: given, index };
  if (index < 0 || index >= count || index % 1 !== 0)
    return { problem: 'invalid-index', values: given, index };
  if (list.length(start) !== count)
    return { problem: 'invalid-session-start', values: given, index };
  if (!isFiniteNumber(room) || !isFiniteNumber((count - 1) * limits.gap))
    return { problem: 'nonfinite-intermediate', values: given, index };
  if ((count - 1) * limits.gap > room)
    return { problem: 'insufficient-range', values: given, index };
  if (behavior === 'push')
    return within(given, push(values, values, index, wanted, limits), index, index, limits);
  const before = list.at(values, index, 0);
  const previous = list.at(values, index - 1, 0);
  const next = list.at(values, index + 1, 0);
  const low = index > 0 ? previous + limits.gap : limits.min;
  const high = index + 1 < count ? next - limits.gap : limits.max;
  if (low > high) return { problem: 'insufficient-range', values: given, index };
  const departing = clamp(wanted, low, high);
  const held = list.with(values, index, departing);
  const forward = behavior === 'swap' && wanted > before && index + 1 < count && wanted >= next;
  const backward = behavior === 'swap' && wanted < before && index > 0 && wanted <= previous;
  if (!forward && !backward) return within(given, held, index, index, limits);
  const target = forward ? index + 1 : index - 1;
  const crossed = push(held, list.with(start, index, departing), target, wanted, limits);
  const below = index > 0 ? list.at(crossed, index - 1, 0) + limits.gap : limits.min;
  const above = index + 1 < count ? list.at(crossed, index + 1, 0) - limits.gap : limits.max;
  if (below > above) return { problem: 'insufficient-range', values: given, index };
  const swapped = list.with(crossed, index, clamp(departing, below, above));
  return within(given, swapped, index, target, limits);
}

export function isStepKey(key: string): boolean {
  return key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';
}
export function isValuesKey(key: string): boolean {
  return (
    isStepKey(key) || key === 'PageUp' || key === 'PageDown' || key === 'Home' || key === 'End'
  );
}

/** The value that a key asks for. Home and End go to the neighbour where there is one. */
export function keyValue(
  values: readonly number[],
  index: number,
  key: string,
  large: number,
  rtl: boolean,
  limits: SliderValuesLimits
): number {
  const count = list.length(values);
  if (key === 'Home') return index > 0 ? list.at(values, index - 1, 0) + limits.gap : limits.min;
  if (key === 'End')
    return index + 1 < count ? list.at(values, index + 1, 0) - limits.gap : limits.max;
  const current = snapToGrid(list.at(values, index, 0), limits.min, limits.step);
  const up = key === 'ArrowUp' || key === 'PageUp' || key === (rtl ? 'ArrowLeft' : 'ArrowRight');
  const moved = up ? current + large : current - large;
  if (!isFiniteNumber(moved)) return up ? limits.max : limits.min;
  // This only takes binary noise away: 0.3 and 0.1 make 0.4.
  return snapToGrid(moved, current, large);
}

/** The slot nearest to a place from 0 to 1, among those that `names` holds. The lower one wins. */
export function nearestSlot(
  values: readonly number[],
  names: readonly string[],
  place: number,
  limits: SliderValuesLimits,
  index: number = 0,
  best: number = -1,
  distance: number = 0
): number {
  if (index >= list.length(values)) return best;
  const offset = place - percentage(list.at(values, index, 0), limits.min, limits.max) / 100;
  const away = offset < 0 ? -offset : offset;
  const nearer = list.contains(names, text.fromNumber(index)) && (best < 0 || away < distance);
  return nearestSlot(
    values,
    names,
    place,
    limits,
    index + 1,
    nearer ? index : best,
    nearer ? away : distance
  );
}

/** Each slot of the list has one Thumb, and no Thumb is left over. */
export function slotsMapped(names: readonly string[], count: number, index: number = 0): boolean {
  if (list.length(names) !== count) return false;
  if (index >= count) return true;
  return list.contains(names, text.fromNumber(index)) && slotsMapped(names, count, index + 1);
}

export function valuesText(values: readonly number[], index: number = 0): string {
  const count = list.length(values);
  if (index >= count) return '';
  const item = text.fromNumber(list.at(values, index, 0));
  return index + 1 < count ? item + ', ' + valuesText(values, index + 1) : item;
}
