/**
 * Shared GPUI capability, expression-operation, event, and geometry-sample allowlists.
 * Both GPUI admission (`gpui-admission.ts`) and native Rust lowering (`rust-local.ts`,
 * `hosts/gpui.ts`) consume these tables so admitted and lowered sets cannot drift.
 */
import type { CapabilityKind } from '../capabilities.ts';
import { lookupDataType, type Behavior, type DataType, type ValueType } from '../ir.ts';

/** Capability realizations supported by the native GPUI Rust backend. */
export const GPUI_CAPABILITIES: ReadonlySet<CapabilityKind> = new Set<CapabilityKind>([
  'focus',
  'focusRoving',
  'positioning',
  'accessible',
  'style-rule',
  'overlay',
  'boundary',
  'presence',
  'geometry',
  'axis',
  'control-label',
  'trigger',
  'preferences',
  'anatomy',
  'material',
  'material-rule',
  'text-control',
  'scroll',
  'image-view',
  'file-picker',
]);

/** Expression capability operations with a native GPUI Rust binding. */
export const GPUI_CAP_OPS: ReadonlySet<string> = new Set([
  'text.contains',
  'text.utf16Length',
  'text.sliceUtf16',
  'text.trim',
  'text.fromNumber',
  'list.contains',
  'list.length',
  'list.copy',
  'list.unique',
  'list.without',
  'list.append',
  'list.take',
  'list.concat',
  'list.retain',
  'list.withoutAll',
  'clock.now',
]);

/** Roving capability calls delivered as committed effects with a native GPUI binding. */
export const GPUI_ROVING_CAP_OPS: ReadonlySet<string> = new Set([
  'focusRoving.focusFirst',
  'focusRoving.focusLast',
  'focusRoving.focusNext',
  'focusRoving.focusPrev',
  'focusRoving.focusSelected',
]);

/** Window-scoped pointer phases with a native GPUI global boundary route. */
export const GPUI_GLOBAL_POINTER_EVENTS: ReadonlySet<string> = new Set([
  'pointer.down',
  'pointer.move',
  'pointer.up',
]);

/** Local pointer events a native GPUI host binds through mouse listeners. */
export const GPUI_POINTER_EVENTS: ReadonlySet<string> = new Set([
  ...GPUI_GLOBAL_POINTER_EVENTS,
  'pointer.enter',
  'pointer.leave',
  'pointer.cancel',
]);

/** Press outcomes a native GPUI host reports without facts. */
export const GPUI_PRESS_EVENTS: ReadonlySet<string> = new Set(['press.commit', 'press.cancel']);

/** Local key events a native GPUI host binds through key listeners. */
export const GPUI_KEY_EVENTS: ReadonlySet<string> = new Set(['key.down', 'key.up']);

/** Local event lifecycles admitted and lowered by GPUI. */
export const GPUI_LOCAL_EVENTS: ReadonlySet<string> = new Set([
  ...GPUI_PRESS_EVENTS,
  ...GPUI_KEY_EVENTS,
  ...GPUI_POINTER_EVENTS,
]);

const GEOMETRY_SAMPLE_FIELDS: Readonly<Record<string, ValueType>> = {
  generation: 'number',
  revision: 'number',
  requested: 'number',
  status: 'text',
  measurable: 'bool',
  width: 'number',
  height: 'number',
};
const GEOMETRY_SAMPLE_FIELD_COUNT = Object.keys(GEOMETRY_SAMPLE_FIELDS).length;

/** Whether `type` resolves to an exact GeometrySample record accepted by GPUI geometry callbacks. */
export function isGpuiGeometrySampleRecord(types: readonly DataType[], type: ValueType): boolean {
  const payload = lookupDataType(types, type);
  return (
    payload?.kind === 'record' &&
    payload.fields.length === GEOMETRY_SAMPLE_FIELD_COUNT &&
    new Set(payload.fields.map((field) => field.name)).size === GEOMETRY_SAMPLE_FIELD_COUNT &&
    payload.fields.every(
      (field) =>
        Object.hasOwn(GEOMETRY_SAMPLE_FIELDS, field.name) &&
        field.type === GEOMETRY_SAMPLE_FIELDS[field.name]
    )
  );
}

const AXIS_SAMPLE_FIELDS: Readonly<Record<string, ValueType>> = {
  generation: 'number',
  revision: 'number',
  phase: 'text',
  reason: 'text',
  ratioX: 'number',
  ratioY: 'number',
  deltaX: 'number',
  deltaY: 'number',
  totalX: 'number',
  totalY: 'number',
};
const AXIS_SAMPLE_FIELD_COUNT = Object.keys(AXIS_SAMPLE_FIELDS).length;

/** Whether `type` resolves to an exact AxisSample record accepted by GPUI axis callbacks. */
export function isGpuiAxisSampleRecord(types: readonly DataType[], type: ValueType): boolean {
  const payload = lookupDataType(types, type);
  return (
    payload?.kind === 'record' &&
    payload.fields.length === AXIS_SAMPLE_FIELD_COUNT &&
    new Set(payload.fields.map((field) => field.name)).size === AXIS_SAMPLE_FIELD_COUNT &&
    payload.fields.every(
      (field) =>
        Object.hasOwn(AXIS_SAMPLE_FIELDS, field.name) &&
        field.type === AXIS_SAMPLE_FIELDS[field.name]
    )
  );
}

const SCROLL_SAMPLE_FIELDS: Readonly<Record<string, ValueType>> = {
  generation: 'number',
  revision: 'number',
  position: 'number',
  viewportRatio: 'number',
  atStart: 'bool',
  atEnd: 'bool',
};
const SCROLL_SAMPLE_FIELD_COUNT = Object.keys(SCROLL_SAMPLE_FIELDS).length;

/** Whether `type` resolves to an exact ScrollSample record accepted by GPUI scroll callbacks. */
export function isGpuiScrollSampleRecord(types: readonly DataType[], type: ValueType): boolean {
  const payload = lookupDataType(types, type);
  return (
    payload?.kind === 'record' &&
    payload.fields.length === SCROLL_SAMPLE_FIELD_COUNT &&
    new Set(payload.fields.map((field) => field.name)).size === SCROLL_SAMPLE_FIELD_COUNT &&
    payload.fields.every(
      (field) =>
        Object.hasOwn(SCROLL_SAMPLE_FIELDS, field.name) &&
        field.type === SCROLL_SAMPLE_FIELDS[field.name]
    )
  );
}

function isGpuiOptionOf(
  types: readonly DataType[],
  type: ValueType,
  checkSome: (inner: ValueType) => boolean
): boolean {
  const tagged = lookupDataType(types, type);
  if (tagged?.kind !== 'tagged' || tagged.cases.length !== 2) return false;
  const none = tagged.cases.find((arm) => arm.tag === 'none');
  const some = tagged.cases.find((arm) => arm.tag === 'some');
  if (!none || !some) return false;
  const nonePayload = lookupDataType(types, none.payload);
  const somePayload = lookupDataType(types, some.payload);
  if (!nonePayload || nonePayload.kind !== 'record' || nonePayload.fields.length !== 0)
    return false;
  if (!somePayload || somePayload.kind !== 'record' || somePayload.fields.length !== 1)
    return false;
  return checkSome(somePayload.fields[0]!.type);
}

const TEXT_SELECTION_FIELDS: Readonly<Record<string, ValueType>> = {
  start: 'number',
  end: 'number',
  direction: 'text',
};
const TEXT_SELECTION_FIELD_COUNT = Object.keys(TEXT_SELECTION_FIELDS).length;

function isGpuiTextSelectionRecord(types: readonly DataType[], type: ValueType): boolean {
  const payload = lookupDataType(types, type);
  return (
    payload?.kind === 'record' &&
    payload.fields.length === TEXT_SELECTION_FIELD_COUNT &&
    new Set(payload.fields.map((field) => field.name)).size === TEXT_SELECTION_FIELD_COUNT &&
    payload.fields.every(
      (field) =>
        Object.hasOwn(TEXT_SELECTION_FIELDS, field.name) &&
        field.type === TEXT_SELECTION_FIELDS[field.name]
    )
  );
}

/** Whether `type` resolves to an exact TextEditFacts record accepted by GPUI text-control callbacks. */
export function isGpuiTextEditFactsRecord(types: readonly DataType[], type: ValueType): boolean {
  const payload = lookupDataType(types, type);
  if (payload?.kind !== 'record' || payload.fields.length !== 6) return false;
  const byName = new Map(payload.fields.map((field) => [field.name, field.type]));
  if (byName.size !== 6) return false;
  return (
    byName.get('type') === 'text' &&
    byName.get('value') === 'text' &&
    byName.get('composing') === 'bool' &&
    isGpuiOptionOf(types, byName.get('data')!, (inner) => inner === 'text') &&
    isGpuiOptionOf(types, byName.get('inputType')!, (inner) => inner === 'text') &&
    isGpuiOptionOf(types, byName.get('selection')!, (inner) =>
      isGpuiTextSelectionRecord(types, inner)
    )
  );
}

export function isGpuiMediaCallback(
  types: readonly DataType[],
  kind: 'image-view' | 'file-picker',
  fn: Behavior,
  serialized: boolean
): boolean {
  if (fn.params.length !== 1 || (serialized && fn.binding.type !== 'unit')) return false;
  const type = fn.params[0]!.type;
  if (kind === 'image-view') return type === 'text';
  const record = lookupDataType(types, type);
  if (record?.kind !== 'record' || record.fields.length !== 3) return false;
  const fields = new Map(record.fields.map((field) => [field.name, field.type]));
  const names = fields.get('names');
  return (
    fields.get('count') === 'number' &&
    fields.get('totalBytes') === 'number' &&
    names !== undefined &&
    lookupDataType(types, names)?.kind === 'text-list'
  );
}
