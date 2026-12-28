import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const DATA_TABLE_FAMILY = createAnatomyFamily('base-data-table', {
  roles: {
    root: {
      actions: {
        requestPage: ['number'],
      },
    },
    row: {},
    header: {},
    cell: {},
    previous: {},
    next: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    row: { min: 0, max: '*' },
    header: { min: 0, max: '*' },
    cell: { min: 0, max: '*' },
    previous: { min: 0, max: 1 },
    next: { min: 0, max: 1 },
  },
});

export type DataTableFamily = typeof DATA_TABLE_FAMILY extends AnatomyFamily<infer R> ? R : never;

export const DATA_TABLE_CONTEXT = createContextKey<{
  disabled: boolean;
  page: number;
}>('base-data-table');
