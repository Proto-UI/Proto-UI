import { list, type ActionContext } from '@proto.ui/core/authoring';
import { CHECKBOX_GROUP_FAMILY } from './authoring';
export { CHECKBOX_GROUP_FAMILY, CHECKBOX_GROUP_CONTEXT } from './authoring';
export function normalizeSelection(value: readonly string[]): string[] {
  return list.unique(value);
}
export function groupRequest<Args extends unknown[]>(
  run: ActionContext,
  method: string,
  ...args: [...Args]
) {
  try {
    const roots = run.anatomy.order.partsOf(CHECKBOX_GROUP_FAMILY, 'root');
    if (roots.length === 0) return false;
    const fn = roots.at(0).getExpose<(...values: [...Args]) => unknown>(method);
    return typeof fn === 'function' ? fn(...args) : false;
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
