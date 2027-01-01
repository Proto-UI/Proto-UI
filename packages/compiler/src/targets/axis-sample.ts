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
  layoutProgress: 'number',
  originIndex: 'number',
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

/** Whether `type` resolves to a record of exactly these `fields`. */
export function isRecordOf(
  types: readonly DataType[],
  type: ValueType,
  fields: Readonly<Record<string, ValueType>>
): boolean {
  const record = lookupDataType(types, type);
  const count = Object.keys(fields).length;
  return (
    record?.kind === 'record' &&
    record.fields.length === count &&
    new Set(record.fields.map((field) => field.name)).size === count &&
    record.fields.every(
      (field) => Object.hasOwn(fields, field.name) && field.type === fields[field.name]
    )
  );
}

/** Whether `type` resolves to an exact AxisSample record that an axis callback takes. */
export const isAxisSampleRecord = (types: readonly DataType[], type: ValueType): boolean =>
  isRecordOf(types, type, AXIS_SAMPLE_FIELDS);
