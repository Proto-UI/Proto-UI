import { list } from '@proto.ui/core/authoring';
import { isFiniteNumber } from '../progress/range';

/** Rounding of a sum of shares that is no gap. */
const EPSILON = 1e-7;

/**
 * What each Panel may take, by place, in percent of the whole group. A collapsible Panel is either
 * from `min` to `max` or exactly `stop`; the stop of every other Panel is -1.
 */
export interface PanelLimits {
  readonly min: readonly number[];
  readonly max: readonly number[];
  readonly stop: readonly number[];
}

const minAt = (limits: PanelLimits, index: number): number => list.at(limits.min, index, 0);
const maxAt = (limits: PanelLimits, index: number): number => list.at(limits.max, index, 100);
const stopAt = (limits: PanelLimits, index: number): number => list.at(limits.stop, index, -1);
const sumOf = (values: readonly number[]): number => list.sum(values, list.length(values));
const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

/** The limits of one Panel make sense. Text and number lists hold no broken entry after this. */
export function validLimits(min: number, max: number, stop: number): boolean {
  return (
    isFiniteNumber(min) &&
    isFiniteNumber(max) &&
    isFiniteNumber(stop) &&
    min >= 0 &&
    max <= 100 &&
    min <= max &&
    (stop === -1 || (stop >= 0 && stop <= min))
  );
}

function allValid(limits: PanelLimits, count: number, index: number): boolean {
  return (
    index >= count ||
    (validLimits(minAt(limits, index), maxAt(limits, index), stopAt(limits, index)) &&
      allValid(limits, count, index + 1))
  );
}

function allShares(values: readonly number[], index: number): boolean {
  if (index >= list.length(values)) return true;
  const value = list.at(values, index, -1);
  return isFiniteNumber(value) && value >= 0 && allShares(values, index + 1);
}

/** The Panel has a stop below its range, so it can be in one of two places. */
const canCollapse = (limits: PanelLimits, index: number): boolean =>
  stopAt(limits, index) >= 0 && stopAt(limits, index) < minAt(limits, index);
const lowestAt = (limits: PanelLimits, index: number): number =>
  canCollapse(limits, index) ? stopAt(limits, index) : minAt(limits, index);

function lowestFrom(limits: PanelLimits, count: number, index: number): number {
  return index >= count ? 0 : lowestAt(limits, index) + lowestFrom(limits, count, index + 1);
}
function highestFrom(limits: PanelLimits, count: number, index: number): number {
  return index >= count ? 0 : maxAt(limits, index) + highestFrom(limits, count, index + 1);
}

/**
 * Says for each Panel whether it is collapsed (1) or not (0), as near to what is wanted as the
 * whole of 100 allows. Empty when no choice fits.
 */
function chooseCollapsed(
  wanted: readonly number[],
  limits: PanelLimits,
  low: number,
  high: number,
  chosen: readonly number[]
): readonly number[] {
  const count = list.length(wanted);
  const index = list.length(chosen);
  if (
    low + lowestFrom(limits, count, index) > 100 + EPSILON ||
    high + highestFrom(limits, count, index) < 100 - EPSILON
  )
    return [];
  if (index === count) return chosen;
  const min = minAt(limits, index);
  const max = maxAt(limits, index);
  const stop = stopAt(limits, index);
  if (!canCollapse(limits, index))
    return chooseCollapsed(wanted, limits, low + min, high + max, list.append(chosen, 0));
  const collapsed = list.at(wanted, index, 0) < (min + stop) / 2;
  const preferred = chooseCollapsed(
    wanted,
    limits,
    low + (collapsed ? stop : min),
    high + (collapsed ? stop : max),
    list.append(chosen, collapsed ? 1 : 0)
  );
  if (list.length(preferred) > 0) return preferred;
  return chooseCollapsed(
    wanted,
    limits,
    low + (collapsed ? min : stop),
    high + (collapsed ? max : stop),
    list.append(chosen, collapsed ? 0 : 1)
  );
}

const lowAt = (limits: PanelLimits, collapsed: readonly number[], index: number): number =>
  list.at(collapsed, index, 0) === 1 ? stopAt(limits, index) : minAt(limits, index);
const highAt = (limits: PanelLimits, collapsed: readonly number[], index: number): number =>
  list.at(collapsed, index, 0) === 1 ? stopAt(limits, index) : maxAt(limits, index);

/** The values as parts of 100. */
function shares(
  values: readonly number[],
  total: number,
  done: readonly number[]
): readonly number[] {
  const index = list.length(done);
  if (index >= list.length(values)) return done;
  const value = list.at(values, index, 0);
  // What already is a part of 100 must not change by rounding.
  return shares(values, total, list.append(done, total === 100 ? value : (value / total) * 100));
}

/** Each size within its own limits. */
function limited(
  sizes: readonly number[],
  limits: PanelLimits,
  collapsed: readonly number[],
  done: readonly number[]
): readonly number[] {
  const index = list.length(done);
  if (index >= list.length(sizes)) return done;
  const next = clamp(
    list.at(sizes, index, 0),
    lowAt(limits, collapsed, index),
    highAt(limits, collapsed, index)
  );
  return limited(sizes, limits, collapsed, list.append(done, next));
}

const hasRoom = (
  sizes: readonly number[],
  limits: PanelLimits,
  collapsed: readonly number[],
  index: number,
  rest: number
): boolean =>
  rest > 0
    ? list.at(sizes, index, 0) < highAt(limits, collapsed, index)
    : list.at(sizes, index, 0) > lowAt(limits, collapsed, index);

function countRoom(
  sizes: readonly number[],
  limits: PanelLimits,
  collapsed: readonly number[],
  rest: number,
  index: number
): number {
  if (index >= list.length(sizes)) return 0;
  return (
    (hasRoom(sizes, limits, collapsed, index, rest) ? 1 : 0) +
    countRoom(sizes, limits, collapsed, rest, index + 1)
  );
}

function addEach(
  sizes: readonly number[],
  limits: PanelLimits,
  collapsed: readonly number[],
  rest: number,
  each: number,
  done: readonly number[]
): readonly number[] {
  const index = list.length(done);
  if (index >= list.length(sizes)) return done;
  const size = list.at(sizes, index, 0);
  const next = hasRoom(sizes, limits, collapsed, index, rest)
    ? clamp(size + each, lowAt(limits, collapsed, index), highAt(limits, collapsed, index))
    : size;
  return addEach(sizes, limits, collapsed, rest, each, list.append(done, next));
}

/** The last rounding goes to the first Panel that can take it. */
function settleRounding(
  sizes: readonly number[],
  limits: PanelLimits,
  collapsed: readonly number[],
  rest: number,
  index: number
): readonly number[] {
  if (index >= list.length(sizes)) return sizes;
  const next = list.at(sizes, index, 0) + rest;
  return next >= lowAt(limits, collapsed, index) && next <= highAt(limits, collapsed, index)
    ? list.with(sizes, index, next)
    : settleRounding(sizes, limits, collapsed, rest, index + 1);
}

/** Shares what is missing or too much among the Panels that still have room. */
function spread(
  sizes: readonly number[],
  limits: PanelLimits,
  collapsed: readonly number[],
  pass: number
): readonly number[] {
  const rest = 100 - sumOf(sizes);
  if (rest <= EPSILON && rest >= -EPSILON) return settleRounding(sizes, limits, collapsed, rest, 0);
  const room = countRoom(sizes, limits, collapsed, rest, 0);
  if (room === 0 || pass > list.length(sizes)) return [];
  return spread(
    addEach(sizes, limits, collapsed, rest, rest / room, list.take(sizes, 0)),
    limits,
    collapsed,
    pass + 1
  );
}

/**
 * The sizes of a whole group: parts of 100, each within its Panel's limits. Empty when the sizes
 * or limits make no sense, or when no sizes fit the limits.
 */
export function fitSizes(wanted: readonly number[], limits: PanelLimits): readonly number[] {
  const count = list.length(wanted);
  const total = sumOf(wanted);
  if (
    count < 2 ||
    !allShares(wanted, 0) ||
    !isFiniteNumber(total) ||
    total <= 0 ||
    !allValid(limits, count, 0)
  )
    return [];
  const parts = shares(wanted, total, list.take(wanted, 0));
  const collapsed = chooseCollapsed(parts, limits, 0, 0, list.take(wanted, 0));
  if (list.length(collapsed) === 0) return [];
  return spread(limited(parts, limits, collapsed, list.take(wanted, 0)), limits, collapsed, 0);
}

/** Where the edge between two Panels can be, as sizes of the first. */
interface EdgeRange {
  readonly low: number;
  readonly high: number;
}

/** What the first of two Panels can take while both keep their sum. Empty when low is above high. */
function edgeRange(
  sizes: readonly number[],
  limits: PanelLimits,
  index: number,
  firstCollapsed: boolean,
  secondCollapsed: boolean
): EdgeRange {
  const total = list.at(sizes, index, 0) + list.at(sizes, index + 1, 0);
  if (
    (firstCollapsed && stopAt(limits, index) < 0) ||
    (secondCollapsed && stopAt(limits, index + 1) < 0)
  )
    return { low: 1, high: 0 };
  const firstLow = firstCollapsed ? stopAt(limits, index) : minAt(limits, index);
  const firstHigh = firstCollapsed ? stopAt(limits, index) : maxAt(limits, index);
  const secondLow = secondCollapsed ? stopAt(limits, index + 1) : minAt(limits, index + 1);
  const secondHigh = secondCollapsed ? stopAt(limits, index + 1) : maxAt(limits, index + 1);
  return {
    low: firstLow > total - secondHigh ? firstLow : total - secondHigh,
    high: firstHigh < total - secondLow ? firstHigh : total - secondLow,
  };
}

const isEdge = (sizes: readonly number[], index: number): boolean =>
  index >= 0 && index % 1 === 0 && index < list.length(sizes) - 1;

const lower = (known: number, range: EdgeRange): number =>
  range.low <= range.high && (known < 0 || range.low < known) ? range.low : known;
const higher = (known: number, range: EdgeRange): number =>
  range.low <= range.high && range.high > known ? range.high : known;

/** The least that the Panel before a Handle can take; -1 when there is no such place. */
export function edgeMin(sizes: readonly number[], limits: PanelLimits, index: number): number {
  if (!isEdge(sizes, index)) return -1;
  return lower(
    lower(
      lower(
        lower(-1, edgeRange(sizes, limits, index, false, false)),
        edgeRange(sizes, limits, index, false, true)
      ),
      edgeRange(sizes, limits, index, true, false)
    ),
    edgeRange(sizes, limits, index, true, true)
  );
}

/** The most that the Panel before a Handle can take; -1 when there is no such place. */
export function edgeMax(sizes: readonly number[], limits: PanelLimits, index: number): number {
  if (!isEdge(sizes, index)) return -1;
  return higher(
    higher(
      higher(
        higher(-1, edgeRange(sizes, limits, index, false, false)),
        edgeRange(sizes, limits, index, false, true)
      ),
      edgeRange(sizes, limits, index, true, false)
    ),
    edgeRange(sizes, limits, index, true, true)
  );
}

const distance = (left: number, right: number): number =>
  left < right ? right - left : left - right;
/** An earlier place wins a tie, so the middle between a stop and a range stays open. */
function nearer(known: number, range: EdgeRange, wanted: number): number {
  if (range.low > range.high) return known;
  const place = clamp(wanted, range.low, range.high);
  return known < 0 || distance(place, wanted) < distance(known, wanted) ? place : known;
}

/** Moves the edge after the Panel at `index`. Only its two Panels change. Empty when it cannot. */
export function moveEdge(
  sizes: readonly number[],
  limits: PanelLimits,
  index: number,
  wanted: number
): readonly number[] {
  if (!isFiniteNumber(wanted) || !isEdge(sizes, index)) return [];
  const place = nearer(
    nearer(
      nearer(
        nearer(-1, edgeRange(sizes, limits, index, false, false), wanted),
        edgeRange(sizes, limits, index, false, true),
        wanted
      ),
      edgeRange(sizes, limits, index, true, false),
      wanted
    ),
    edgeRange(sizes, limits, index, true, true),
    wanted
  );
  if (place < 0) return [];
  const total = list.at(sizes, index, 0) + list.at(sizes, index + 1, 0);
  return list.with(list.with(sizes, index, place), index + 1, total - place);
}

/** As many items, each `value`. Call it with `index` 0. */
export function filledLike(
  values: readonly number[],
  value: number,
  index: number
): readonly number[] {
  return index >= list.length(values)
    ? values
    : filledLike(list.with(values, index, value), value, index + 1);
}

function sameFrom(left: readonly number[], right: readonly number[], index: number): boolean {
  return (
    index >= list.length(left) ||
    (list.at(left, index, 0) === list.at(right, index, 0) && sameFrom(left, right, index + 1))
  );
}
export function sameSizes(left: readonly number[], right: readonly number[]): boolean {
  return list.length(left) === list.length(right) && sameFrom(left, right, 0);
}
