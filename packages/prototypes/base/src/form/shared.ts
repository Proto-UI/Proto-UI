import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import type { FieldValue, FieldValiditySnapshot } from '../field/types';
export const FORM_FAMILY = createAnatomyFamily('base-form', {
  roles: {
    root: { actions: { requestSubmit: [], requestReset: [] } },
    field: { states: { __collectionName: 'string' } },
    submit: {},
    reset: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    field: { min: 0, max: '*' },
    submit: { min: 0, max: '*' },
    reset: { min: 0, max: '*' },
  },
  relations: ['field', 'submit', 'reset'].map((child) => ({
    kind: 'contains' as const,
    parent: 'root',
    child,
  })),
});
export type FormContext = {
  disabled: boolean;
  pending: boolean;
  submitted: boolean;
};
export const FORM_CONTEXT = createContextKey<FormContext>('base-form');
export type FormFieldSnapshot = {
  name: string;
  value: FieldValue;
  disabled: boolean;
  available: boolean;
  implicitSubmit: boolean;
  validity: FieldValiditySnapshot;
};
