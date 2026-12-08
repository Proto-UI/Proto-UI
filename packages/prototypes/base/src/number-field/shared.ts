import { createAnatomyFamily, createContextKey, type RunHandle } from '@proto.ui/core';
export const NUMBER_FIELD_FAMILY = createAnatomyFamily('base-number-field', {
  roles: {
    root: { cardinality: { min: 1, max: 1 } },
    input: { cardinality: { min: 1, max: 1 } },
    increment: { cardinality: { min: 0, max: 1 } },
    decrement: { cardinality: { min: 0, max: 1 } },
    label: { cardinality: { min: 0, max: 1 } },
  },
  relations: ['input', 'increment', 'decrement', 'label'].map((child) => ({
    kind: 'contains' as const,
    parent: 'root',
    child,
  })),
});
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
