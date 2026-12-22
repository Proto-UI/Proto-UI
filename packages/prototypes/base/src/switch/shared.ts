import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type SwitchContextValue = {
  checked: boolean;
  disabled: boolean;
  percentage: number;
  dragging: boolean;
  draggable: boolean;
  direction: 'ltr' | 'rtl';
};

export const SWITCH_FAMILY = createAnatomyFamily('base-switch', {
  roles: {
    root: {
      states: {
        checked: 'boolean',
        disabled: 'boolean',
        percentage: 'number',
        dragging: 'boolean',
        draggable: 'boolean',
        direction: 'string',
      },
      actions: { reset: [] },
    },
    thumb: {
      states: {
        checked: 'boolean',
        disabled: 'boolean',
        percentage: 'number',
        dragging: 'boolean',
        draggable: 'boolean',
        direction: 'string',
      },
    },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    thumb: { min: 0, max: '*' },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'thumb' }],
});

export type SwitchFamily = typeof SWITCH_FAMILY extends AnatomyFamily<infer R> ? R : never;
export const SWITCH_CONTEXT = createContextKey<SwitchContextValue>('base-switch');
