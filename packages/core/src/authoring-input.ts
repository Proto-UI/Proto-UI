import { snapshot } from './authoring-values.ts';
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
const frozenDefaults = new WeakMap<object, readonly unknown[]>();
function frozenListDefault(def: readonly unknown[]): readonly unknown[] {
  let cached = frozenDefaults.get(def);
  if (!cached) {
    cached = Object.freeze([...def]);
    frozenDefaults.set(def, cached);
  }
  return cached;
}
function sameList(a: unknown, b: readonly unknown[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}
function stableList(
  previous: unknown,
  declaredDefault: unknown,
  captured: readonly unknown[]
): readonly unknown[] {
  const def = declaredDefault as readonly unknown[] | undefined;
  if (def !== undefined && sameList(previous, def)) return previous as readonly unknown[];
  return def !== undefined
    ? frozenListDefault(def)
    : sameList(previous, captured)
      ? (previous as readonly unknown[])
      : Object.freeze(captured);
}

function validText(value: unknown): value is string {
  return typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
}

/**
 * A number that the host may also give as `null`. Left out or undefined, it is the default, or
 * omitted. What is no finite number keeps the last value, `null` included.
 */
function nullableInput(spec: Field, given: unknown, previous: unknown, resolved: unknown): unknown {
  const some = (value: number | null) =>
    spec.optional ? Object.freeze({ kind: 'present', value }) : value;
  const finite = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);
  if (given === null || finite(given)) return some(given);
  if (given !== undefined && previous !== undefined) return previous;
  if (given === undefined && finite(resolved)) return some(resolved);
  return spec.optional ? omitted : (spec as { default: number }).default;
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
  if (spec.empty === 'accept') return nullableInput(spec, raw[key], previous, resolved?.[key]);
  const hasResolved = resolved !== undefined && Object.hasOwn(resolved, key);
  const resolvedValue = hasResolved ? resolved[key] : undefined;
  const fallbackEnabled = spec.empty === 'fallback';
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
    if (spec.type === 'object') {
      if (typeof candidate !== 'object' || Array.isArray(candidate))
        throw new InputRejection(key, 'expected a record');
      try {
        const value = snapshot(candidate) as Record<string, unknown>;
        if (spec.fields) {
          for (const [field, rule] of Object.entries(spec.fields)) {
            if (rule.optional && !Object.hasOwn(value, field)) continue;
            inputValue(field, { type: rule.type } as Field, value);
          }
          for (const field of Object.keys(value))
            if (!Object.hasOwn(spec.fields, field))
              throw new InputRejection(key, `unknown field ${field}`);
        }
        return presentValue(value);
      } catch (error) {
        if (error instanceof InputRejection) throw error;
        throw new InputRejection(key, 'expected a data record');
      }
    }
    if (spec.type === 'string-list') {
      if (!Array.isArray(candidate)) throw new InputRejection(key, 'expected a string list');
      const captured: string[] = [];
      for (let i = 0, len = candidate.length; i < len; i++) {
        const item: unknown = Object.hasOwn(candidate, i) ? candidate[i] : undefined;
        if (!validText(item)) throw new InputRejection(key, 'expected a string list');
        captured.push(item);
      }
      const frozen = stableList(
        previous,
        !sourcePresent && 'default' in spec ? spec.default : undefined,
        captured
      );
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
      const frozen = stableList(
        previous,
        !sourcePresent && 'default' in spec ? spec.default : undefined,
        captured
      );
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
