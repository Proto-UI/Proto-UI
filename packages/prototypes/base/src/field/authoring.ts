import {
  createContextKey,
  createAnatomyFamily,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const FIELD_FAMILY = createAnatomyFamily('base-field', {
  roles: {
    root: { actions: { __fieldNotify: ['string'] } },
    control: {
      states: {
        __fieldActive: 'boolean',
        __fieldValue: 'data',
        __fieldInitialValue: 'data',
        __fieldFocused: 'boolean',
        __fieldComposing: 'boolean',
        __fieldOwnDisabled: 'boolean',
        __fieldOwnReadOnly: 'boolean',
        __fieldOwnRequired: 'boolean',
      },
      actions: { __focusControl: [], __resetControl: [] },
    },
    label: {},
    description: {},
    error: {},
    validity: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    control: { min: 1, max: 1 },
    label: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    error: { min: 0, max: 1 },
    validity: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'control' },
    { kind: 'contains', parent: 'root', child: 'label' },
    { kind: 'contains', parent: 'root', child: 'description' },
    { kind: 'contains', parent: 'root', child: 'error' },
    { kind: 'contains', parent: 'root', child: 'validity' },
  ],
});

export type FieldFamily = typeof FIELD_FAMILY extends AnatomyFamily<infer R> ? R : never;

// 编译器的文本列表对应 string[]，根部件仍按 FieldValidityFlag 校验每个标志。
export type FieldFeedback = {
  status: string;
  invalid: boolean;
  pending: boolean;
  dirty: boolean;
  touched: boolean;
  filled: boolean;
  focused: boolean;
  flags: readonly string[];
  errors: readonly string[];
  errorMessage: string;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  minLength: number;
  maxLength: number;
  /** Enter in a control of one line submits a Form. */
  submits: boolean;
};
export const FIELD_CONTEXT = createContextKey<FieldFeedback>('base-field');

export const FIELD_LABEL_PAIR = {
  family: FIELD_FAMILY,
  labelRole: 'label',
  targetRole: 'control',
} as const;
