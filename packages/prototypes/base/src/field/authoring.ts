import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';
import type { FieldValiditySnapshot } from './types';

export const FIELD_FAMILY = createAnatomyFamily('base-field', {
  roles: {
    root: {},
    control: {},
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

export type FieldContext = FieldValiditySnapshot & {
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
  minLength: number;
  maxLength: number;
};

export const FIELD_CONTEXT = createContextKey<FieldContext>('base-field');
