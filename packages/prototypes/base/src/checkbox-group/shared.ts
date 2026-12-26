import type { RunHandle } from '@proto.ui/core';
import { CHECKBOX_GROUP_FAMILY } from './authoring';
export { CHECKBOX_GROUP_FAMILY, CHECKBOX_GROUP_CONTEXT } from './authoring';
export function normalizeSelection(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string'))]
    : [];
}
export function groupRequest(run: RunHandle<any>, method: string, ...args: unknown[]) {
  try {
    const root = run.anatomy.partsOf(CHECKBOX_GROUP_FAMILY, 'root')[0];
    const fn = root?.getExpose(method);
    return typeof fn === 'function' ? fn(...args) : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
