import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type FieldsetContextValue = { readonly disabled: boolean };

export const FIELDSET_CONTEXT = createContextKey<FieldsetContextValue>('base-fieldset');

export const FIELDSET_FAMILY = createAnatomyFamily('base-fieldset', {
  roles: { root: {}, legend: {}, description: {} },
  cardinality: {
    root: { min: 1, max: 1 },
    legend: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'legend' },
    { kind: 'contains', parent: 'root', child: 'description' },
  ],
});

export type FieldsetFamily = typeof FIELDSET_FAMILY extends AnatomyFamily<infer R> ? R : never;
