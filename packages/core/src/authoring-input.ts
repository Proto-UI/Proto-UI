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
const frozenStringDefaults = new WeakMap<readonly string[], readonly string[]>();
function frozenStringDefault(def: readonly string[]): readonly string[] {
  let cached = frozenStringDefaults.get(def);
  if (!cached) {
    cached = Object.freeze([...def]);
    frozenStringDefaults.set(def, cached);
  }
  return cached;
}
function sameStringList(a: unknown, b: readonly string[]): a is readonly string[] {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
const frozenNumberDefaults = new WeakMap<readonly number[], readonly number[]>();
function frozenNumberDefault(def: readonly number[]): readonly number[] {
  let cached = frozenNumberDefaults.get(def);
  if (!cached) {
    cached = Object.freeze([...def]);
    frozenNumberDefaults.set(def, cached);
  }
  return cached;
}
function sameNumberList(a: unknown, b: readonly number[]): a is readonly number[] {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}
function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
}

/** Decode the whole input before publishing any field. An absent key is distinct from undefined. */
export function inputValue(
  key: string,
  spec: Field,
  raw: Readonly<Record<string, unknown>>,
  previous?: unknown,
  resolved?: Readonly<Record<string, unknown>>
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
  const hasResolved = resolved !== undefined && Object.hasOwn(resolved, key);
  const resolvedValue = hasResolved ? resolved[key] : undefined;
  const fallbackEnabled = spec.empty === 'fallback' || spec.empty === 'accept';
  const acceptsNull = fallbackEnabled;
  const presentValue = (value: unknown): unknown =>
    optional ? Object.freeze({ kind: 'present', value }) : value;
  const decode = (data: unknown, sourcePresent: boolean): unknown => {
    if (!sourcePresent) {
      if (optional) return omitted;
      data = 'default' in spec ? spec.default : undefined;
    }
    const candidate = data;
    if (candidate === null || candidate === undefined) {
      if (candidate === null && acceptsNull) return presentValue(null);
      throw new InputRejection(key, `expected ${spec.type}`);
    }
    if (spec.type === 'string-list') {
      if (!Array.isArray(candidate)) throw new InputRejection(key, 'expected a string list');
      const captured: string[] = [];
      for (let i = 0, len = candidate.length; i < len; i++) {
        const item: unknown = Object.hasOwn(candidate, i) ? candidate[i] : undefined;
        if (!validText(item)) throw new InputRejection(key, 'expected a string list');
        captured.push(item);
      }
      const frozen =
        !sourcePresent && 'default' in spec && spec.default !== undefined
          ? sameStringList(previous, spec.default)
            ? previous
            : frozenStringDefault(spec.default)
          : sameStringList(previous, captured)
            ? previous
            : Object.freeze(captured);
      return optional ? Object.freeze({ kind: 'present', value: frozen }) : frozen;
    }
    if (spec.type === 'number-list') {
      if (!Array.isArray(candidate)) throw new InputRejection(key, 'expected a number list');
      const captured: number[] = [];
      for (let i = 0, len = candidate.length; i < len; i++) {
        const item: unknown = Object.hasOwn(candidate, i) ? candidate[i] : undefined;
        if (typeof item !== 'number' || (fallbackEnabled && !Number.isFinite(item)))
          throw new InputRejection(key, 'expected a number list');
        captured.push(item);
      }
      if (spec.constraints) {
        const violation = numberListConstraintViolation(captured, spec.constraints);
        if (violation) throw new InputRejection(key, violation);
      }
      const frozen =
        !sourcePresent && 'default' in spec && spec.default !== undefined
          ? sameNumberList(previous, spec.default)
            ? previous
            : frozenNumberDefault(spec.default)
          : sameNumberList(previous, captured)
            ? previous
            : Object.freeze(captured);
      return optional ? Object.freeze({ kind: 'present', value: frozen }) : frozen;
    }
    const valid =
      spec.type === 'enum'
        ? validText(candidate) && spec.options.includes(candidate)
        : spec.type === 'string'
          ? validText(candidate)
          : spec.type === 'number'
            ? typeof candidate === 'number' && (!fallbackEnabled || Number.isFinite(candidate))
            : typeof candidate === spec.type;
    if (!valid) throw new InputRejection(key, `expected ${spec.type}`);
    if (spec.type === 'number' && spec.constraints) {
      const violation = numberConstraintViolation(candidate, spec.constraints);
      if (violation) throw new InputRejection(key, violation);
    }
    return presentValue(candidate);
  };

  const fallback = (missing: boolean): unknown => {
    // The kernel does not know constraints or list items, so its last value may be one that this
    // field refused. The published value is the last one that the field accepted.
    if (optional && spec.empty === 'fallback') return missing ? omitted : (previous ?? omitted);
    if (hasResolved && resolvedValue !== undefined) {
      if (resolvedValue !== null || acceptsNull) return decode(resolvedValue, true);
    }
    if (missing && optional) return omitted;
    if (fallbackEnabled && acceptsNull && !('default' in spec)) return presentValue(null);
    return decode(undefined, false);
  };

  if (!present) return fallback(true);
  const value = raw[key];
  if (value === null || value === undefined) {
    if (spec.empty === 'accept') return presentValue(null);
    if (spec.empty !== undefined || (value === undefined && hasResolved)) return fallback(false);
    throw new InputRejection(key, `expected ${spec.type}`);
  }
  try {
    return decode(value, true);
  } catch (error) {
    if (!(error instanceof InputRejection)) throw error;
    if (spec.empty !== undefined) return fallback(false);
    throw error;
  }
}
