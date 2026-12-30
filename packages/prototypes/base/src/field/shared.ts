import type { RunHandle } from '@proto.ui/core';
import type { ActionContext } from '@proto.ui/core/authoring';
import type { ContextKey } from '@proto.ui/types';
import {
  FIELD_CONTEXT as AUTHORING_FIELD_CONTEXT,
  FIELD_LABEL_PAIR as AUTHORING_FIELD_LABEL_PAIR,
  FIELD_FAMILY,
  type FieldFeedback,
} from './authoring';
import type {
  FieldControlReport,
  FieldValidationResult,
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
/** Normalize once by own index, without skipping holes or invoking a caller iterator. */
export function normalizeFieldStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const length = value.length;
  const normalized: string[] = [];
  for (let index = 0; index < length; index++) {
    if (!Object.hasOwn(value, index)) return undefined;
    const item: unknown = value[index];
    if (typeof item !== 'string') return undefined;
    normalized.push(item);
  }
  return normalized;
}
export function normalizeFieldValue(value: unknown): FieldValue | undefined {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value;
  if (!Array.isArray(value)) return undefined;
  const normalized: (string | number)[] = [];
  let kind: 'string' | 'number' | undefined;
  for (let index = 0; index < value.length; index++) {
    if (!Object.hasOwn(value, index)) return undefined;
    const item: unknown = value[index];
    if (typeof item !== 'string' && (typeof item !== 'number' || !Number.isFinite(item)))
      return undefined;
    if (kind !== undefined && kind !== typeof item) return undefined;
    kind = typeof item as 'string' | 'number';
    normalized.push(item as string | number);
  }
  return normalized as string[] | number[];
}
export const copyFieldValue = (value: FieldValue): FieldValue =>
  Array.isArray(value) ? value.slice() : value;
/** Capture and validate the whole external report before touching retained facts. */
export function normalizeFieldControlReport(input: unknown): FieldControlReport | undefined {
  if (
    !input ||
    typeof input !== 'object' ||
    !Object.hasOwn(input, 'value') ||
    Object.keys(input).some(
      (key) => !['value', 'initialValue', 'focused', 'composing', 'reason'].includes(key)
    )
  )
    return undefined;
  const candidate = input as Record<string, unknown>;
  const value = normalizeFieldValue(candidate.value);
  if (value === undefined) return undefined;
  const rawInitialValue = Object.hasOwn(candidate, 'initialValue')
    ? candidate.initialValue
    : undefined;
  const initialValue =
    rawInitialValue === undefined ? undefined : normalizeFieldValue(rawInitialValue);
  if (rawInitialValue !== undefined && initialValue === undefined) return undefined;
  const focused = Object.hasOwn(candidate, 'focused') ? candidate.focused : undefined;
  const composing = Object.hasOwn(candidate, 'composing') ? candidate.composing : undefined;
  const reason = Object.hasOwn(candidate, 'reason') ? candidate.reason : undefined;
  if (
    (focused !== undefined && typeof focused !== 'boolean') ||
    (composing !== undefined && typeof composing !== 'boolean') ||
    (reason !== undefined &&
      reason !== 'sync' &&
      reason !== 'input' &&
      reason !== 'change' &&
      reason !== 'blur' &&
      reason !== 'compositionend')
  )
    return undefined;
  // action 快照只接受数据。可选字段没有值时让它保持缺省。
  return {
    value,
    ...(initialValue !== undefined ? { initialValue } : {}),
    ...(focused !== undefined ? { focused } : {}),
    ...(composing !== undefined ? { composing } : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}
/** Invalid arrays are rejected even when invalid=false would not display errors. */
export function normalizeFieldValidationResult(
  input: unknown
): Required<FieldValidationResult> | undefined {
  if (
    !input ||
    typeof input !== 'object' ||
    (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) ||
    !Object.hasOwn(input, 'invalid') ||
    Object.getOwnPropertySymbols(input).length > 0 ||
    Object.getOwnPropertyNames(input).some((key) => key !== 'invalid' && key !== 'errors')
  )
    return undefined;
  const candidate = input as Record<string, unknown>;
  const invalid = candidate.invalid;
  if (typeof invalid !== 'boolean') return undefined;
  const rawErrors = Object.hasOwn(candidate, 'errors') ? candidate.errors : undefined;
  const errors = rawErrors === undefined ? [] : normalizeFieldStringArray(rawErrors);
  return errors === undefined ? undefined : { invalid, errors };
}
export const isFilled = (value: FieldValue) =>
  value !== null && value !== '' && value !== false && (!Array.isArray(value) || value.length > 0);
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
export function fieldRootMethod(
  run: RunHandle<any>,
  key: string
): ((...args: any[]) => any) | null {
  let parts: ReturnType<typeof run.anatomy.partsOf>;
  try {
    parts = run.anatomy.partsOf(FIELD_FAMILY, 'root');
  } catch (error) {
    if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return null;
    throw error;
  }
  const method = parts.length === 1 ? parts[0]!.getExpose(key) : null;
  return typeof method === 'function' ? (method as (...args: any[]) => any) : null;
}
export function rejectFieldDuplicates(run: RunHandle<any>, role: string) {
  if (run.anatomy.partsOf(FIELD_FAMILY, role).length > 1)
    throw Object.assign(new Error('Field permits one ' + role + ' in each Root.'), {
      code: 'FIELD_DUPLICATE_PART',
    });
}

/** 0.4 authoring counterpart of fieldRootMethod. */
export function fieldRootMethodFrom(
  run: ActionContext,
  key: string
): ((...args: any[]) => any) | null {
  let parts: ReturnType<typeof run.anatomy.order.partsOf>;
  try {
    parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
  } catch (error) {
    if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return null;
    throw error;
  }
  const method = parts.length === 1 ? parts.at(0).getExpose(key) : null;
  return typeof method === 'function' ? (method as (...args: any[]) => any) : null;
}

/** 0.4 authoring counterpart of rejectFieldDuplicates. */
export function rejectFieldDuplicatesFrom(
  run: ActionContext,
  role: 'root' | 'control' | 'label' | 'description' | 'error' | 'validity'
) {
  let parts: ReturnType<typeof run.anatomy.order.partsOf>;
  try {
    parts = run.anatomy.order.partsOf(FIELD_FAMILY, role);
  } catch (error) {
    if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return;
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
