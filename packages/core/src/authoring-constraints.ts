/**
 * Declarative numeric and numeric-list constraints for 0.4 Authoring (FR-3).
 * Pure data schemas with zero callback closures so constraints can never
 * capture mutable state and execute identically across Runtime and Compiler.
 */

export type NumberConstraints = Readonly<{
  integer?: boolean;
  min?: number;
  max?: number;
  step?: number;
  stepBase?: number;
}>;

export type NumberListSortOrder = 'asc' | 'desc';

export type NumberListConstraints = NumberConstraints &
  Readonly<{
    sorted?: NumberListSortOrder;
    unique?: boolean;
    minLength?: number;
    maxLength?: number;
  }>;

export const NUMBER_CONSTRAINT_KEYS = Object.freeze([
  'integer',
  'min',
  'max',
  'step',
  'stepBase',
] as const);

export const NUMBER_LIST_ONLY_CONSTRAINT_KEYS = Object.freeze([
  'sorted',
  'unique',
  'minLength',
  'maxLength',
] as const);

export const NUMBER_LIST_CONSTRAINT_KEYS = Object.freeze([
  ...NUMBER_CONSTRAINT_KEYS,
  ...NUMBER_LIST_ONLY_CONSTRAINT_KEYS,
] as const);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertNoFunctionsAndAllowedKeys(
  raw: unknown,
  allowed: readonly string[],
  label: string
): Record<string, unknown> {
  if (!isPlainRecord(raw)) {
    throw new TypeError(`[Authoring] ${label} must be a plain constraint object`);
  }
  const allowedSet = new Set<string>(allowed);
  for (const key of Object.keys(raw)) {
    const val = raw[key];
    if (typeof val === 'function') {
      throw new TypeError(`[Authoring] ${label}.${key} cannot be a function or closure`);
    }
    if (!allowedSet.has(key)) {
      throw new TypeError(`[Authoring] unknown constraint option ${label}.${key}`);
    }
  }
  return raw;
}

export function validateNumberConstraintsSpec(
  raw: unknown,
  label = 'constraints'
): NumberConstraints {
  const obj = assertNoFunctionsAndAllowedKeys(raw, NUMBER_CONSTRAINT_KEYS, label);
  return parseNumberConstraintFields(obj, label);
}

export function validateNumberListConstraintsSpec(
  raw: unknown,
  label = 'constraints'
): NumberListConstraints {
  const obj = assertNoFunctionsAndAllowedKeys(raw, NUMBER_LIST_CONSTRAINT_KEYS, label);
  const out: {
    integer?: boolean;
    min?: number;
    max?: number;
    step?: number;
    stepBase?: number;
    sorted?: NumberListSortOrder;
    unique?: boolean;
    minLength?: number;
    maxLength?: number;
  } = { ...parseNumberConstraintFields(obj, label) };

  if (obj.sorted !== undefined) {
    if (obj.sorted !== 'asc' && obj.sorted !== 'desc') {
      throw new TypeError(`[Authoring] ${label}.sorted must be 'asc' or 'desc'`);
    }
    out.sorted = obj.sorted;
  }
  const unique = checkBooleanField(obj, 'unique', label);
  if (unique !== undefined) out.unique = unique;
  const minLength = checkNonNegativeIntField(obj, 'minLength', label);
  if (minLength !== undefined) out.minLength = minLength;
  const maxLength = checkNonNegativeIntField(obj, 'maxLength', label);
  if (maxLength !== undefined) out.maxLength = maxLength;
  if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) {
    throw new RangeError(`[Authoring] ${label}.minLength cannot exceed maxLength`);
  }
  return Object.freeze(out);
}

export function hasNumberListOnlyConstraints(spec: NumberListConstraints): boolean {
  return (
    spec.sorted !== undefined ||
    spec.unique !== undefined ||
    spec.minLength !== undefined ||
    spec.maxLength !== undefined
  );
}

function checkBooleanField(
  obj: Record<string, unknown>,
  key: string,
  label: string
): boolean | undefined {
  const value = obj[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new TypeError(`[Authoring] ${label}.${key} must be a boolean`);
  }
  return value;
}

function checkFiniteNumberField(
  obj: Record<string, unknown>,
  key: string,
  label: string
): number | undefined {
  const value = obj[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`[Authoring] ${label}.${key} must be a finite number`);
  }
  return value;
}

function checkNonNegativeIntField(
  obj: Record<string, unknown>,
  key: string,
  label: string
): number | undefined {
  const value = obj[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`[Authoring] ${label}.${key} must be a non-negative integer`);
  }
  return value;
}

function parseNumberConstraintFields(
  obj: Record<string, unknown>,
  label: string
): NumberConstraints {
  const out: { -readonly [K in keyof NumberConstraints]: NumberConstraints[K] } = {};
  const integer = checkBooleanField(obj, 'integer', label);
  if (integer !== undefined) out.integer = integer;
  const min = checkFiniteNumberField(obj, 'min', label);
  const max = checkFiniteNumberField(obj, 'max', label);
  if (min !== undefined) out.min = min;
  if (max !== undefined) out.max = max;
  if (min !== undefined && max !== undefined && min > max) {
    throw new RangeError(`[Authoring] ${label}.min cannot exceed max`);
  }
  if (obj.step !== undefined) {
    if (typeof obj.step !== 'number' || !Number.isFinite(obj.step) || obj.step <= 0) {
      throw new RangeError(`[Authoring] ${label}.step must be a positive finite number`);
    }
    out.step = obj.step;
  }
  const stepBase = checkFiniteNumberField(obj, 'stepBase', label);
  if (stepBase !== undefined) {
    if (out.step === undefined) {
      throw new TypeError(`[Authoring] ${label}.stepBase requires step`);
    }
    out.stepBase = stepBase;
  }
  return Object.freeze(out);
}

export function numberConstraintViolation(
  value: unknown,
  spec: NumberConstraints
): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'must be a finite number';
  }
  if (spec.integer && !Number.isInteger(value)) {
    return 'must be an integer';
  }
  if (spec.min !== undefined && value < spec.min) {
    return `must be >= ${spec.min}`;
  }
  if (spec.max !== undefined && value > spec.max) {
    return `must be <= ${spec.max}`;
  }
  if (spec.step !== undefined) {
    const base = spec.stepBase ?? spec.min ?? 0;
    const nearest = Math.round((value - base) / spec.step);
    const aligned = base + nearest * spec.step;
    const tol = Math.max(
      1e-9 * Math.abs(spec.step),
      1e-12 * Math.max(1, Math.abs(value), Math.abs(base))
    );
    if (Math.abs(value - aligned) > tol) {
      return `must align to step ${spec.step} from ${base}`;
    }
  }
  return undefined;
}

export function numberListConstraintViolation(
  value: unknown,
  spec: NumberListConstraints
): string | undefined {
  if (!Array.isArray(value)) {
    return 'must be a numeric list';
  }
  const length = value.length;
  if (spec.minLength !== undefined && length < spec.minLength) {
    return `length must be >= ${spec.minLength}`;
  }
  if (spec.maxLength !== undefined && length > spec.maxLength) {
    return `length must be <= ${spec.maxLength}`;
  }
  const seen = spec.unique ? new Set<number>() : undefined;
  let prev: number | undefined;
  for (let i = 0; i < length; i++) {
    if (!Object.hasOwn(value, i)) {
      return `element [${i}] must be a finite number`;
    }
    const item = value[i];
    const itemErr = numberConstraintViolation(item, spec);
    if (itemErr) {
      return `element [${i}] ${itemErr}`;
    }
    const num = item as number;
    if (prev !== undefined) {
      if (spec.sorted === 'asc' && prev > num) {
        return `must be sorted ascending at index ${i}`;
      }
      if (spec.sorted === 'desc' && prev < num) {
        return `must be sorted descending at index ${i}`;
      }
    }
    if (seen) {
      const normalized = num === 0 ? 0 : num;
      if (seen.has(normalized)) {
        return `must contain unique values (duplicate at index ${i})`;
      }
      seen.add(normalized);
    }
    prev = num;
  }
  return undefined;
}
