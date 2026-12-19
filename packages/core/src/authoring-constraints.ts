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
  const base = parseNumberConstraintFields(obj, label);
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
  } = { ...base };

  if (obj.sorted !== undefined) {
    if (obj.sorted !== 'asc' && obj.sorted !== 'desc') {
      throw new TypeError(`[Authoring] ${label}.sorted must be 'asc' or 'desc'`);
    }
    out.sorted = obj.sorted;
  }
  if (obj.unique !== undefined) {
    if (typeof obj.unique !== 'boolean') {
      throw new TypeError(`[Authoring] ${label}.unique must be a boolean`);
    }
    out.unique = obj.unique;
  }
  if (obj.minLength !== undefined) {
    if (
      typeof obj.minLength !== 'number' ||
      !Number.isSafeInteger(obj.minLength) ||
      obj.minLength < 0
    ) {
      throw new TypeError(`[Authoring] ${label}.minLength must be a non-negative integer`);
    }
    out.minLength = obj.minLength;
  }
  if (obj.maxLength !== undefined) {
    if (
      typeof obj.maxLength !== 'number' ||
      !Number.isSafeInteger(obj.maxLength) ||
      obj.maxLength < 0
    ) {
      throw new TypeError(`[Authoring] ${label}.maxLength must be a non-negative integer`);
    }
    out.maxLength = obj.maxLength;
  }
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

function parseNumberConstraintFields(
  obj: Record<string, unknown>,
  label: string
): NumberConstraints {
  const out: {
    integer?: boolean;
    min?: number;
    max?: number;
    step?: number;
    stepBase?: number;
  } = {};

  if (obj.integer !== undefined) {
    if (typeof obj.integer !== 'boolean') {
      throw new TypeError(`[Authoring] ${label}.integer must be a boolean`);
    }
    out.integer = obj.integer;
  }
  if (obj.min !== undefined) {
    if (typeof obj.min !== 'number' || !Number.isFinite(obj.min)) {
      throw new TypeError(`[Authoring] ${label}.min must be a finite number`);
    }
    out.min = obj.min;
  }
  if (obj.max !== undefined) {
    if (typeof obj.max !== 'number' || !Number.isFinite(obj.max)) {
      throw new TypeError(`[Authoring] ${label}.max must be a finite number`);
    }
    out.max = obj.max;
  }
  if (out.min !== undefined && out.max !== undefined && out.min > out.max) {
    throw new RangeError(`[Authoring] ${label}.min cannot exceed max`);
  }
  if (obj.step !== undefined) {
    if (typeof obj.step !== 'number' || !Number.isFinite(obj.step) || obj.step <= 0) {
      throw new RangeError(`[Authoring] ${label}.step must be a positive finite number`);
    }
    out.step = obj.step;
  }
  if (obj.stepBase !== undefined) {
    if (typeof obj.stepBase !== 'number' || !Number.isFinite(obj.stepBase)) {
      throw new TypeError(`[Authoring] ${label}.stepBase must be a finite number`);
    }
    if (out.step === undefined) {
      throw new TypeError(`[Authoring] ${label}.stepBase requires step`);
    }
    out.stepBase = obj.stepBase;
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
