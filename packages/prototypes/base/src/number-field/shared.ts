import type { ContextKey } from '@proto.ui/types';
import type { RunHandle } from '@proto.ui/core';
import { NUMBER_FIELD_AUTHORING_CONTEXT, type NumberFieldContext } from './authoring-context';
import { NUMBER_FIELD_FAMILY } from './authoring';
export { NUMBER_FIELD_FAMILY } from './authoring';
export type { NumberFieldContext } from './authoring-context';
export const NUMBER_FIELD_CONTEXT =
  NUMBER_FIELD_AUTHORING_CONTEXT as unknown as ContextKey<NumberFieldContext>;
export function numberFieldMethod(run: RunHandle<any>, key: string, ...args: unknown[]) {
  try {
    const fn = run.anatomy.partsOf(NUMBER_FIELD_FAMILY, 'root')[0]?.getExpose(key);
    return typeof fn === 'function' ? fn(...args) : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
