import { lookupDataType, type DataType, type ValueType } from '../ir.ts';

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
  velocityX: 'number',
  velocityY: 'number',
  x: 'number',
  y: 'number',
  distanceX: 'number',
  distanceY: 'number',
  pointerType: 'text',
  pressCount: 'number',
  altKey: 'bool',
  ctrlKey: 'bool',
  metaKey: 'bool',
  shiftKey: 'bool',
};
const AXIS_SAMPLE_FIELD_COUNT = Object.keys(AXIS_SAMPLE_FIELDS).length;

/** Whether `type` resolves to an exact AxisSample record that an axis callback takes. */
export function isAxisSampleRecord(types: readonly DataType[], type: ValueType): boolean {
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
