import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type CheckboxContextValue = {
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
};

export const CHECKBOX_FAMILY = createAnatomyFamily('base-checkbox', {
  roles: {
    root: {
      states: {
        checked: 'boolean',
        indeterminate: 'boolean',
        disabled: 'boolean',
      },
      actions: { resetValue: [] },
    },
    indicator: {
      states: {
        checked: 'boolean',
        indeterminate: 'boolean',
      },
    },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    indicator: { min: 0, max: '*' },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'indicator' }],
});

export type CheckboxFamily = typeof CHECKBOX_FAMILY extends AnatomyFamily<infer R> ? R : never;
export const CHECKBOX_CONTEXT = createContextKey<CheckboxContextValue>('base-checkbox');
