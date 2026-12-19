import type { Field, Presence } from './authoring-types.ts';
import {
  numberConstraintViolation,
  numberListConstraintViolation,
} from './authoring-constraints.ts';

export class InputRejection extends TypeError {
  readonly code = 'invalid-host-value';
  readonly field: string;

  constructor(field: string, reason: string) {
    super(`[Authoring] ${field}: ${reason}`);
    this.field = field;
  }
}

const omitted = Object.freeze({ kind: 'omitted' } as const);
function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
}

/** Decode the whole input before publishing any field. An absent key is distinct from undefined. */
export function inputValue(
  key: string,
  spec: Field,
  raw: Readonly<Record<string, unknown>>,
  previous?: unknown
): unknown {
  const present = Object.hasOwn(raw, key);
  const optional = 'optional' in spec && spec.optional;
  if (
    optional &&
    spec.controlMode === 'fixed-instance' &&
    previous !== undefined &&
    present !== ((previous as Presence<unknown>).kind === 'present')
  )
    throw new InputRejection(key, 'changing control mode requires a new instance');
  if (optional && !present) return omitted;
  const data = present ? raw[key] : 'default' in spec ? spec.default : undefined;
  if (spec.type === 'string-list') {
    if (!Array.isArray(data)) throw new InputRejection(key, 'expected a string list');
    const captured: string[] = [];
    for (const item of data) {
      if (!validText(item)) throw new InputRejection(key, 'expected a string list');
      captured.push(item);
    }
    return Object.freeze(captured);
  }
  if (spec.type === 'number-list') {
    if (!Array.isArray(data)) throw new InputRejection(key, 'expected a number list');
    const captured: number[] = [];
    for (let i = 0, len = data.length; i < len; i++) {
      const item: unknown = Object.hasOwn(data, i) ? data[i] : undefined;
      if (typeof item !== 'number') throw new InputRejection(key, 'expected a number list');
      captured.push(item);
    }
    if (spec.constraints) {
      const violation = numberListConstraintViolation(captured, spec.constraints);
      if (violation) throw new InputRejection(key, violation);
    }
    const frozen = Object.freeze(captured);
    return optional ? Object.freeze({ kind: 'present', value: frozen }) : frozen;
  }
  const valid =
    spec.type === 'enum'
      ? validText(data) && spec.options.includes(data)
      : spec.type === 'string'
        ? validText(data)
        : typeof data === spec.type;
  if (!valid) throw new InputRejection(key, `expected ${spec.type}`);
  if (spec.type === 'number' && spec.constraints) {
    const violation = numberConstraintViolation(data, spec.constraints);
    if (violation) throw new InputRejection(key, violation);
  }
  return optional ? Object.freeze({ kind: 'present', value: data }) : data;
}
