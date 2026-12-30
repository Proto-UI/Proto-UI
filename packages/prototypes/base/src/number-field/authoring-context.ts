import { createContextKey } from '@proto.ui/core/authoring';

export type NumberFieldContextData = {
  draft: string;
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

export type NumberFieldContext = NumberFieldContextData & {
  value: number | null;
  min: number | null;
  max: number | null;
};

export const NUMBER_FIELD_AUTHORING_CONTEXT = createContextKey<NumberFieldContextData>(
  'base-number-field'
);
