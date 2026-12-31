import { data, type ActionContext, type OrderedParts } from '@proto.ui/core/authoring';
import type { ContextKey } from '@proto.ui/types';
import {
  FIELD_CONTEXT as AUTHORING_FIELD_CONTEXT,
  FIELD_LABEL_PAIR as AUTHORING_FIELD_LABEL_PAIR,
  FIELD_FAMILY,
  type FieldFeedback,
} from './authoring';
import type { FieldControlReport, FieldValue, FieldValiditySnapshot } from './types';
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
const FIELD_VALUE_SHAPE = {
  oneOf: ['null', 'boolean', 'string', 'number', { list: { oneOf: ['string', 'number'] } }],
} as const;

export function normalizeFieldValue(value: unknown): FieldValue | undefined {
  return data.admit<FieldValue>(value, FIELD_VALUE_SHAPE);
}

export function copyFieldValue(value: Readonly<FieldValue>): FieldValue {
  const copy = normalizeFieldValue(value);
  if (typeof copy === 'undefined') throw new Error('Invalid Field value');
  return copy;
}

export function normalizeFieldControlReport(input: unknown): FieldControlReport | undefined {
  return data.admit<FieldControlReport>(input, {
    record: {
      value: FIELD_VALUE_SHAPE,
      initialValue: { optional: FIELD_VALUE_SHAPE },
      focused: { optional: 'boolean' },
      composing: { optional: 'boolean' },
      reason: { optional: { enum: ['sync', 'input', 'change', 'blur', 'compositionend'] } },
    },
  });
}

export function normalizeFieldValidationResult(
  input: unknown
): { invalid: boolean; errors: string[] } | undefined {
  const result = data.admit<{ invalid: boolean; errors?: string[] }>(input, {
    plain: { invalid: 'boolean', errors: { optional: { list: 'string' } } },
  });
  if (typeof result === 'undefined') return undefined;
  return { errors: [], ...result };
}

export function isFilled(value: FieldValue): boolean {
  if (typeof value === 'string') return value !== '';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return true;
  return !Object.is(value, null) && value!.length > 0;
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
type FieldRole = 'root' | 'control' | 'label' | 'description' | 'error' | 'validity';

// 父级可在控件回调中同步销毁。只处理查询时的断链，保留订阅者抛出的原始异常。
export function fieldPartsFrom(run: ActionContext, role: FieldRole): OrderedParts<{}> | undefined {
  try {
    return run.anatomy.order.partsOf(FIELD_FAMILY, role);
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return undefined;
    throw error;
  }
}

export function rejectFieldDuplicatesFrom(run: ActionContext, role: FieldRole) {
  const parts = fieldPartsFrom(run, role);
  if (typeof parts !== 'undefined' && parts.length > 1)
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

export { AUTHORING_FIELD_LABEL_PAIR as FIELD_LABEL_PAIR };
