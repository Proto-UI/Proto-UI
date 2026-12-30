import type { ActionContext, OrderedParts } from '@proto.ui/core/authoring';
import type { ContextKey } from '@proto.ui/types';
import {
  FIELD_CONTEXT as AUTHORING_FIELD_CONTEXT,
  FIELD_LABEL_PAIR as AUTHORING_FIELD_LABEL_PAIR,
  FIELD_FAMILY,
  type FieldFeedback,
} from './authoring';
import type {
  FieldControlReport,
  FieldValue,
  FieldValiditySnapshot,
} from './types';
export { FIELD_FAMILY };
export type FieldContext = FieldValiditySnapshot &
  Pick<FieldFeedback, 'disabled' | 'readOnly' | 'errorMessage'> & {
    required: boolean;
    minLength: number;
    maxLength: number;
  };
export const FIELD_CONTEXT = AUTHORING_FIELD_CONTEXT as unknown as ContextKey<FieldContext>;
export const EMPTY_VALIDITY: FieldValiditySnapshot = {
  status: 'unvalidated',
  invalid: false,
  pending: false,
  dirty: false,
  touched: false,
  filled: false,
  focused: false,
  flags: [],
  errors: [],
};
function isFieldArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && value > -Infinity && value < Infinity;
}

// 仅按自有索引读取一次，不能跳过空位或调用外部迭代器。
function normalizeFieldList(value: unknown, stringsOnly: true): string[] | undefined;
function normalizeFieldList(value: unknown, stringsOnly: false): string[] | number[] | undefined;
function normalizeFieldList(value: unknown, stringsOnly: boolean): string[] | number[] | undefined {
  if (!isFieldArray(value)) return undefined;
  const strings: string[] = [];
  const numbers: number[] = [];
  const length = value.length;
  for (let i = 0; i < length; i++) {
    if (!Object.hasOwn(value, i)) return undefined;
    const item = value[i];
    if (typeof item === 'string') {
      if (numbers.length !== 0) return undefined;
      strings.push(item);
    } else {
      if (stringsOnly || strings.length !== 0 || !finiteNumber(item)) return undefined;
      numbers.push(item);
    }
  }
  return numbers.length > 0 ? numbers : strings;
}

export function normalizeFieldValue(value: unknown): FieldValue | undefined {
  if (Object.is(value, null)) return null;
  if (typeof value === 'string' || typeof value === 'boolean' || finiteNumber(value)) return value;
  return normalizeFieldList(value, false);
}

export function copyFieldValue(value: FieldValue): FieldValue {
  if (typeof value !== 'object' || value === null) return value;
  return value.map((item) => item) as string[] | number[];
}

function hasUnexpectedKeys(keys: string[], allowed: string[]): boolean {
  for (let i = 0; i < keys.length; i++) {
    if (!allowed.includes(keys[i]!)) return true;
  }
  return false;
}

function isReportReason(value: unknown): value is FieldControlReport['reason'] {
  if (typeof value === 'undefined') return true;
  if (typeof value !== 'string') return false;
  return (
    value === 'sync' ||
    value === 'input' ||
    value === 'change' ||
    value === 'blur' ||
    value === 'compositionend'
  );
}

/** Capture and validate the whole external report before touching retained facts. */
export function normalizeFieldControlReport(input: unknown): FieldControlReport | undefined {
  if (
    typeof input !== 'object' ||
    input === null ||
    !Object.hasOwn(input, 'value') ||
    hasUnexpectedKeys(Object.keys(input), ['value', 'initialValue', 'focused', 'composing', 'reason'])
  )
    return undefined;
  const candidate = input as Record<string, unknown>;
  const value = normalizeFieldValue(candidate.value);
  if (typeof value === 'undefined') return undefined;
  const rawInitialValue = Object.hasOwn(candidate, 'initialValue')
    ? candidate.initialValue
    : undefined;
  const initialValue =
    typeof rawInitialValue === 'undefined' ? undefined : normalizeFieldValue(rawInitialValue);
  if (typeof rawInitialValue !== 'undefined' && typeof initialValue === 'undefined') return undefined;
  const focused = Object.hasOwn(candidate, 'focused') ? candidate.focused : undefined;
  const composing = Object.hasOwn(candidate, 'composing') ? candidate.composing : undefined;
  const reason = Object.hasOwn(candidate, 'reason') ? candidate.reason : undefined;
  if (
    (typeof focused !== 'undefined' && typeof focused !== 'boolean') ||
    (typeof composing !== 'undefined' && typeof composing !== 'boolean') ||
    !isReportReason(reason)
  )
    return undefined;
  // action 快照只接受数据。可选字段没有值时让它保持缺省。
  return {
    value,
    ...(typeof initialValue !== 'undefined' ? { initialValue } : {}),
    ...(typeof focused !== 'undefined' ? { focused } : {}),
    ...(typeof composing !== 'undefined' ? { composing } : {}),
    ...(typeof reason !== 'undefined' ? { reason } : {}),
  };
}

function isPlainResult(input: object): boolean {
  const prototype = Object.getPrototypeOf(input);
  return Object.is(prototype, Object.prototype) || Object.is(prototype, null);
}

/** Invalid arrays are rejected even when invalid=false would not display errors. */
export function normalizeFieldValidationResult(
  input: unknown
): { invalid: boolean; errors: string[] } | undefined {
  if (
    typeof input !== 'object' ||
    input === null ||
    !isPlainResult(input) ||
    !Object.hasOwn(input, 'invalid') ||
    Object.getOwnPropertySymbols(input).length > 0 ||
    hasUnexpectedKeys(Object.getOwnPropertyNames(input), ['invalid', 'errors'])
  )
    return undefined;
  const candidate = input as Record<string, unknown>;
  const invalid = candidate.invalid;
  if (typeof invalid !== 'boolean') return undefined;
  const rawErrors = Object.hasOwn(candidate, 'errors') ? candidate.errors : undefined;
  const errors = typeof rawErrors === 'undefined' ? [] : normalizeFieldList(rawErrors, true);
  return typeof errors === 'undefined' ? undefined : { invalid, errors };
}

export function isFilled(value: FieldValue): boolean {
  if (typeof value === 'string') return value !== '';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return true;
  return value !== null && value.length > 0;
}
export const copyValidity = (value: FieldValiditySnapshot): FieldValiditySnapshot => ({
  status: value.status,
  invalid: value.invalid,
  pending: value.pending,
  dirty: value.dirty,
  touched: value.touched,
  filled: value.filled,
  focused: value.focused,
  flags: [...value.flags],
  errors: [...value.errors],
});
export function fieldRootMethodFrom(
  run: ActionContext,
  key: string
): ((...args: any[]) => any) | null {
  let parts: OrderedParts<{}>;
  try {
    parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return null;
    throw error;
  }
  const method = parts.length === 1 ? parts.at(0).getExpose(key) : null;
  return typeof method === 'function' ? (method as (...args: any[]) => any) : null;
}

export function rejectFieldDuplicatesFrom(
  run: ActionContext,
  role: 'root' | 'control' | 'label' | 'description' | 'error' | 'validity'
) {
  let parts: OrderedParts<{}>;
  try {
    parts = run.anatomy.order.partsOf(FIELD_FAMILY, role);
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return;
    throw error;
  }
  if (parts.length > 1)
    throw Object.assign(new Error('Field permits one ' + role + ' in each Root.'), {
      code: 'FIELD_DUPLICATE_PART',
    });
}
export type FieldControlSnapshot = {
  value: FieldValue;
  initialValue: FieldValue;
  focused: boolean;
  composing: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  active: boolean;
};

export const FIELD_LABEL_PAIR = Object.freeze(AUTHORING_FIELD_LABEL_PAIR);
