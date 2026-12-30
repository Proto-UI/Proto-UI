import { createContextKey } from '@proto.ui/core/authoring';

export type NumberFieldContext = {
  value: number | null;
  draft: string;
  min: number | null;
  max: number | null;
  step: number;
  disabled: boolean;
  controlDisabled: boolean;
  controlReadOnly: boolean;
  controlRequired: boolean;
  readOnly: boolean;
  required: boolean;
  label: string;
  name: string;
  formatted: string;
  scrub: boolean;
  direction: 'ltr' | 'rtl';
  composing: boolean;
  editRevision: number;
};

export const NUMBER_FIELD_AUTHORING_CONTEXT = createContextKey<NumberFieldContext>(
  'base-number-field'
);
