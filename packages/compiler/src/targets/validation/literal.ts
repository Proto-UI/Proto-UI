import type { LiteralValue } from '../../ir.ts';
import { isScalarText, isStyleToken } from '../../support/value-domain.ts';

export function validSequence(values: readonly string[], valid = isScalarText): boolean {
  if (!Array.isArray(values)) return false;
  for (let i = 0, length = values.length; i < length; i++)
    if (!Object.hasOwn(values, i) || !valid(values[i])) return false;
  return true;
}

export function literalType(value: LiteralValue): LiteralValue['kind'] | undefined {
  switch (value?.kind) {
    case 'unit':
      return 'unit';
    case 'bool':
      return typeof value.value === 'boolean' ? 'bool' : undefined;
    case 'number':
      return typeof value.bits === 'string' && /^[0-9a-f]{16}$/i.test(value.bits)
        ? 'number'
        : undefined;
    case 'text':
      return isScalarText(value.value) ? 'text' : undefined;
    case 'tokens':
      return validSequence(value.values, isStyleToken) ? 'tokens' : undefined;
    case 'texts':
      return validSequence(value.values, isScalarText) ? 'texts' : undefined;
    case 'numbers':
      return validSequence(
        value.values,
        (bits: unknown): bits is string => typeof bits === 'string' && /^[0-9a-f]{16}$/i.test(bits)
      )
        ? 'numbers'
        : undefined;
  }
}
