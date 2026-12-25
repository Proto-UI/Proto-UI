/**
 * Shared GPUI capability, expression-operation, event, and geometry-sample allowlists.
 * Both GPUI admission (`gpui-admission.ts`) and native Rust lowering (`rust-local.ts`,
 * `hosts/gpui.ts`) consume these tables so admitted and lowered sets cannot drift.
 */
import type { CapabilityKind } from '../capabilities.ts';
import { lookupDataType, type DataType, type ValueType } from '../ir.ts';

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
  'motion',
]);

/** Expression capability operations with a native GPUI Rust binding. */
export const GPUI_CAP_OPS: ReadonlySet<string> = new Set([
  'text.contains',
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
