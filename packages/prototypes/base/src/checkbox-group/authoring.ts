import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
export const CHECKBOX_GROUP_FAMILY = createAnatomyFamily('base-checkbox-group', {
  roles: {
    root: {
      actions: {
        requestToggle: ['string'],
        requestAll: [],
        __itemsChanged: [],
        __focus: [],
      },
    },
    // `groupDisabled` is the item's own input. `disabled` also follows the Root.
    item: {
      states: {
        groupValue: 'string',
        groupDisabled: 'boolean',
        disabled: 'boolean',
        focused: 'boolean',
      },
      focusSelf: true,
    },
    all: { states: { focused: 'boolean' } },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
    all: { min: 0, max: 1 },
  },
  relations: ['item', 'all'].map((child) => ({ kind: 'contains' as const, parent: 'root', child })),
});
export const CHECKBOX_GROUP_CONTEXT = createContextKey<{
  value: string[];
  disabled: boolean;
  readOnly: boolean;
  checked: boolean;
  indeterminate: boolean;
}>('base-checkbox-group');
