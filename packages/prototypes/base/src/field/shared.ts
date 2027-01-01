import type { ContextKey } from '@proto.ui/types';
import {
  FIELD_CONTEXT as AUTHORING_FIELD_CONTEXT,
  FIELD_LABEL_PAIR as AUTHORING_FIELD_LABEL_PAIR,
  FIELD_FAMILY,
  type FieldFeedback,
} from './authoring';
import type { FieldValiditySnapshot } from './types';
export { FIELD_FAMILY };
export type FieldContext = FieldValiditySnapshot &
  Pick<
    FieldFeedback,
    'disabled' | 'readOnly' | 'required' | 'errorMessage' | 'minLength' | 'maxLength'
  >;
export const FIELD_CONTEXT = AUTHORING_FIELD_CONTEXT as unknown as ContextKey<FieldContext>;
export const FIELD_LABEL_PAIR = Object.freeze(AUTHORING_FIELD_LABEL_PAIR);
