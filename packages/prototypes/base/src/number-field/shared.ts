import { createContextKey, type RunHandle } from '@proto.ui/core';
import { NUMBER_FIELD_FAMILY } from './authoring';
export { NUMBER_FIELD_FAMILY } from './authoring';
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
export const NUMBER_FIELD_CONTEXT = createContextKey<NumberFieldContext>('base-number-field');
export function numberFieldMethod(run: RunHandle<any>, key: string, ...args: unknown[]) {
  try {
    const fn = run.anatomy.partsOf(NUMBER_FIELD_FAMILY, 'root')[0]?.getExpose(key);
    return typeof fn === 'function' ? fn(...args) : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
