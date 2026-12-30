import type { ActionContext } from '@proto.ui/core/authoring';
import { CHECKBOX_GROUP_FAMILY } from './authoring';
export { CHECKBOX_GROUP_FAMILY, CHECKBOX_GROUP_CONTEXT } from './authoring';
export function normalizeSelection(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string'))]
    : [];
}
export function groupRequest(run: ActionContext, method: string, ...args: unknown[]) {
  try {
    const roots = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'root');
    if (roots.length === 0) return false;
    const fn = roots.at(0).getExpose(method);
    return typeof fn === 'function' ? fn(...args) : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
