import { list, type Definition, type DerivedHandle } from '@proto.ui/core/authoring';
import type { DrawerExtentLength, DrawerExtentUnit, DrawerSide } from './types';

/** How a Drawer lies on its edge, read from its props. */
export type DrawerExtent = {
  /** Every value is one that a layout can take. The others are only used when it is true. */
  valid: boolean;
  side: DrawerSide;
  /** The content gives the size. Otherwise `points` divide the largest one. */
  intrinsic: boolean;
  /** Where the panel rests, from the lowest on, each once. */
  points: readonly number[];
  controlled: boolean;
  /** The point that the props name, or the largest one. */
  selection: number;
  minimumUnit: DrawerExtentUnit;
  minimumValue: number;
  maximumUnit: DrawerExtentUnit;
  maximumValue: number;
};

function smallestAbove(
  points: readonly number[],
  limit: number,
  index: number,
  best: number
): number {
  if (index === points.length) return best;
  const point = list.at(points, index, 0);
  return smallestAbove(
    points,
    limit,
    index + 1,
    point > limit && (best === 0 || point < best) ? point : best
  );
}

/** `sorted` with the points above its last one, in order, each once. */
function restPoints(points: readonly number[], sorted: readonly number[]): readonly number[] {
  const next = smallestAbove(points, list.at(sorted, sorted.length - 1, 0), 0, 0);
  return next === 0 ? sorted : restPoints(points, list.append(sorted, next));
}

function everyPointFits(points: readonly number[], index: number): boolean {
  if (index === points.length) return true;
  const point = list.at(points, index, 0);
  return point > 0 && point <= 1 && everyPointFits(points, index + 1);
}

function distance(a: number, b: number): number {
  return a < b ? b - a : a - b;
}

function nearestFrom(
  points: readonly number[],
  value: number,
  index: number,
  best: number
): number {
  if (index === points.length) return best;
  const point = list.at(points, index, best);
  return nearestFrom(
    points,
    value,
    index + 1,
    distance(point, value) <= distance(best, value) ? point : best
  );
}

/** The rest place next to `value`. Halfway between two it is the larger one. */
export function nearestPoint(points: readonly number[], value: number): number {
  return nearestFrom(points, value, 0, list.at(points, 0, 1));
}

function unitOf(name: string): DrawerExtentUnit {
  if (name === 'root-text') return 'root-text';
  if (name === 'available') return 'available';
  if (name === 'available-minus-root-text') return 'available-minus-root-text';
  return 'logical';
}

function lengthFits(unit: string, value: number): boolean {
  return unit === unitOf(unit) && value >= 0 && (unit !== 'available' || value <= 1);
}

function sideOf(name: string): DrawerSide {
  if (name === 'top') return 'top';
  if (name === 'left') return 'left';
  if (name === 'right') return 'right';
  return 'bottom';
}

type Given<T> = { kind: 'present'; value: T } | { kind: 'omitted' };

export type DrawerExtentRequest = {
  side: string;
  snapPoints: Given<readonly number[]>;
  snapPoint: Given<number>;
  defaultSnapPoint: Given<number>;
  minExtent: Given<{ unit: string; value: number }>;
  maxExtent: Given<{ unit: string; value: number }>;
};

/** `maximum` caps a panel at the top or the bottom that names no length of its own. */
export function drawerExtent(
  asked: DrawerExtentRequest,
  maximum: DrawerExtentLength
): DrawerExtent {
  const named = asked.side;
  const snapPoint = asked.snapPoint;
  const defaultSnapPoint = asked.defaultSnapPoint;
  const minExtent = asked.minExtent;
  const maxExtent = asked.maxExtent;
  const side = sideOf(named);
  const upright = side === 'top' || side === 'bottom';
  const given = asked.snapPoints.kind === 'present' ? asked.snapPoints.value : [];
  const intrinsic = upright && given.length === 0;
  const points = given.length === 0 ? [1] : restPoints(given, list.take(given, 0));
  const minimumFits =
    minExtent.kind === 'omitted' || lengthFits(minExtent.value.unit, minExtent.value.value);
  const maximumFits =
    maxExtent.kind === 'omitted' || lengthFits(maxExtent.value.unit, maxExtent.value.value);
  const largest = list.at(points, points.length - 1, 1);
  return {
    valid: side === named && everyPointFits(given, 0) && minimumFits && maximumFits,
    side,
    intrinsic,
    points,
    controlled: !intrinsic && snapPoint.kind === 'present',
    selection: nearestPoint(
      points,
      snapPoint.kind === 'present'
        ? snapPoint.value
        : defaultSnapPoint.kind === 'present'
          ? defaultSnapPoint.value
          : largest
    ),
    // A panel that rests at parts of its largest size has no smallest one.
    minimumUnit:
      intrinsic && minExtent.kind === 'present' ? unitOf(minExtent.value.unit) : 'logical',
    minimumValue: intrinsic && minExtent.kind === 'present' ? minExtent.value.value : 0,
    maximumUnit:
      maxExtent.kind === 'present'
        ? unitOf(maxExtent.value.unit)
        : upright
          ? maximum.unit
          : 'root-text',
    maximumValue:
      maxExtent.kind === 'present' ? maxExtent.value.value : upright ? maximum.value : 20,
  };
}

export function setupDrawerExtent(
  def: Definition,
  maximum: DrawerExtentLength
): DerivedHandle<DrawerExtent> {
  // The types stay open, so that a value which no layout can take is seen here and not dropped.
  const length = { unit: { type: 'string' }, value: { type: 'number' } } as const;
  const props = def.props.define({
    side: { type: 'string', default: 'bottom', empty: 'fallback' },
    snapPoints: { type: 'number-list', optional: true, empty: 'fallback' },
    snapPoint: { type: 'number', optional: true, empty: 'fallback' },
    defaultSnapPoint: { type: 'number', optional: true, empty: 'fallback' },
    minExtent: { type: 'object', optional: true, empty: 'fallback', fields: length },
    maxExtent: { type: 'object', optional: true, empty: 'fallback', fields: length },
  });
  const unit = maximum.unit;
  const value = maximum.value;
  return def.derive<DrawerExtent>('requestedExtent', (read) =>
    drawerExtent(
      {
        side: read.get(props.side),
        snapPoints: read.get(props.snapPoints),
        snapPoint: read.get(props.snapPoint),
        defaultSnapPoint: read.get(props.defaultSnapPoint),
        minExtent: read.get(props.minExtent),
        maxExtent: read.get(props.maxExtent),
      },
      { unit, value }
    )
  );
}
