import { createAnatomyFamily, type AnatomyFamily } from '@proto.ui/core/authoring';

export const TOAST_FAMILY = createAnatomyFamily('base-toast', {
  roles: {
    root: {
      actions: {
        close: ['string'],
        __setFocused: ['string', 'boolean'],
      },
    },
    title: {},
    description: {},
    close: {},
    action: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    close: { min: 0, max: 1 },
    action: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'title' },
    { kind: 'contains', parent: 'root', child: 'description' },
    { kind: 'contains', parent: 'root', child: 'close' },
    { kind: 'contains', parent: 'root', child: 'action' },
  ],
});

export type ToastFamily = typeof TOAST_FAMILY extends AnatomyFamily<infer R> ? R : never;
