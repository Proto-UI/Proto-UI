import { createAnatomyFamily, type AnatomyFamily } from '@proto.ui/core/authoring';

export const VIRTUAL_LIST_FAMILY = createAnatomyFamily('base-virtual-list', {
  roles: {
    root: {},
    viewport: {},
    content: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    viewport: { min: 1, max: 1 },
    content: { min: 1, max: 1 },
  },
});

export type VirtualListFamily =
  typeof VIRTUAL_LIST_FAMILY extends AnatomyFamily<infer R> ? R : never;
