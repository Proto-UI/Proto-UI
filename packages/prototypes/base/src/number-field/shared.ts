import type { ContextKey } from '@proto.ui/types';
import { NUMBER_FIELD_AUTHORING_CONTEXT, type NumberFieldContext } from './authoring-context';
export { NUMBER_FIELD_FAMILY } from './authoring';
export type { NumberFieldContext } from './authoring-context';
export const NUMBER_FIELD_CONTEXT =
  NUMBER_FIELD_AUTHORING_CONTEXT as unknown as ContextKey<NumberFieldContext>;
