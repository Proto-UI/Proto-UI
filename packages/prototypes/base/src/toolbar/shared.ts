import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type ToolbarOrientation = 'horizontal' | 'vertical';

export type ToolbarContext = {
  disabled: boolean;
  current: string;
  orientation: ToolbarOrientation;
};

export const TOOLBAR_FAMILY = createAnatomyFamily('base-toolbar', {
  roles: {
    root: {
      states: {
        disabled: 'boolean',
      },
      actions: {
        setCurrent: ['string'],
      },
    },
    button: {
      states: {
        disabled: 'boolean',
        focused: 'boolean',
      },
      focusSelf: true,
    },
    separator: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    button: { min: 0, max: '*' },
    separator: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'button' },
    { kind: 'contains', parent: 'root', child: 'separator' },
  ],
});

export type ToolbarFamily = typeof TOOLBAR_FAMILY extends AnatomyFamily<infer R> ? R : never;
export const TOOLBAR_CONTEXT = createContextKey<ToolbarContext>('base-toolbar');
