import type { LiteralValue } from '../../ir.ts';
import { isScalarText, isStyleToken } from '@proto.ui/core/value-equality';
import { isObjectRecord, ownField } from './shape.ts';

const validBits = (bits: unknown): bits is string =>
  typeof bits === 'string' && /^[0-9a-f]{16}$/i.test(bits);

export function validSequence(values: unknown, valid = isScalarText): boolean {
  if (!Array.isArray(values)) return false;
  for (let i = 0, length = values.length; i < length; i++)
    if (!Object.hasOwn(values, i) || !valid(values[i])) return false;
  return true;
}

export function literalType(value: LiteralValue | undefined): LiteralValue['kind'] | undefined {
  if (!isObjectRecord(value) || !Object.hasOwn(value, 'kind')) return undefined;
  switch (value.kind) {
    case 'unit':
      return 'unit';
    case 'bool':
      return typeof ownField(value, 'value') === 'boolean' ? 'bool' : undefined;
    case 'number':
      return validBits(ownField(value, 'bits')) ? 'number' : undefined;
    case 'text':
      return isScalarText(ownField(value, 'value')) ? 'text' : undefined;
    case 'tokens':
      return validSequence(ownField(value, 'values'), isStyleToken) ? 'tokens' : undefined;
    case 'texts':
      return validSequence(ownField(value, 'values')) ? 'texts' : undefined;
    case 'numbers':
      return validSequence(ownField(value, 'values'), validBits) ? 'numbers' : undefined;
  }
}
