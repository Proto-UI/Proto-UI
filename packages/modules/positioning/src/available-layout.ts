import type {
  AvailableLayoutFrame,
  AvailableLayoutLength,
  AvailableLayoutSnapshot,
  AvailableLayoutValues,
} from '@proto.ui/core';

const units = ['logical', 'root-text', 'available', 'available-minus-root-text'];
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const ratio = (value: unknown): value is number => finite(value) && value >= 0 && value <= 1;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object';
function validLength(value: unknown): value is AvailableLayoutLength {
  return (
    record(value) &&
    units.includes(value.unit as string) &&
    finite(value.value) &&
    value.value >= 0 &&
    (value.unit !== 'available' || value.value <= 1)
  );
}
function validSpring(value: unknown): boolean {
  return (
    record(value) &&
    finite(value.response) &&
    value.response > 0 &&
    finite(value.damping) &&
    value.damping > 0
  );
}
export function validAvailableLayout(value: unknown): value is AvailableLayoutSnapshot {
  return (
    record(value) &&
    ['top', 'right', 'bottom', 'left'].includes(value.edge as string) &&
    ['intrinsic', 'fraction'].includes(value.extent as string) &&
    ratio(value.fraction) &&
    validLength(value.minimum) &&
    validLength(value.maximum) &&
    ratio(value.displacement) &&
    (value.inset == null ||
      (record(value.inset) &&
        finite(value.inset.size) &&
        value.inset.size >= 0 &&
        ratio(value.inset.until))) &&
    (value.settle == null || validSpring(value.settle))
  );
}
export function readAvailableLayout(values: AvailableLayoutValues): AvailableLayoutFrame {
  const { settle } = values;
  const value = {
    edge: values.edge,
    extent: values.extent,
    fraction: values.fraction ?? 1,
    minimum: values.minimum ?? { unit: 'logical', value: 0 },
    maximum: values.maximum ?? { unit: 'available', value: 1 },
    displacement: values.displacement ?? 0,
    inset: values.inset ?? null,
    settle: settle?.when ? { response: settle.response, damping: settle.damping } : null,
  };
  return validAvailableLayout(value) ? { status: 'ready', value } : { status: 'invalid' };
}
/** The room that is left around a panel at this fraction. */
export function insetAt({ inset, extent }: AvailableLayoutSnapshot, fraction: number): number {
  if (!inset) return 0;
  if (extent === 'intrinsic') return inset.size;
  if (fraction >= 1) return 0;
  return inset.size * Math.min(1, (1 - fraction) / (1 - inset.until));
}
function length(value: AvailableLayoutLength, available: number, rootText: number): number {
  switch (value.unit) {
    case 'logical':
      return value.value;
    case 'root-text':
      return value.value * rootText;
    case 'available':
      return value.value * available;
    case 'available-minus-root-text':
      return Math.max(0, available - value.value * rootText);
  }
}
/** Pure host-internal algebra; natural/available/rootText facts are not prototype State. */
export function resolveAvailableExtent(
  input: unknown,
  available: number,
  rootText: number,
  natural: number
) {
  if (
    !validAvailableLayout(input) ||
    !finite(available) ||
    available < 0 ||
    !finite(natural) ||
    natural < 0
  )
    return null;
  const needsRoot = [input.minimum, input.maximum].some(
    (value) => value.unit === 'root-text' || value.unit === 'available-minus-root-text'
  );
  if (needsRoot && (!finite(rootText) || rootText <= 0)) return null;
  const maximum = length(input.maximum, available, rootText);
  const requestedMinimum = length(input.minimum, available, rootText);
  if (!finite(maximum) || !finite(requestedMinimum)) return null;
  const cap = Math.max(0, Math.min(available, maximum));
  const minimum = input.extent === 'intrinsic' ? Math.min(requestedMinimum, cap) : 0;
  const extent =
    input.extent === 'intrinsic' ? Math.min(cap, Math.max(natural, minimum)) : input.fraction * cap;
  return { cap, minimum, extent };
}
