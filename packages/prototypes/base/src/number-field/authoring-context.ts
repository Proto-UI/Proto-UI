import { createContextKey } from '@proto.ui/core/authoring';

export type NumberFieldContext = {
  /** Null while the field is empty. */
  value: number | null;
  /** The last number, also while the field is empty. */
  readout: number;
  /** What a reset gives back. */
  initialValue: number | null;
  draft: string;
  /** Null where the field has no such bound. */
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
  /** Counts what ended an edit from outside, such as a reset. */
  editRevision: number;
  /** Counts the changes that the user or a command asked for. */
  requests: number;
};

export const NUMBER_FIELD_AUTHORING_CONTEXT =
  createContextKey<NumberFieldContext>('base-number-field');
