import type { ActionContext } from '@proto.ui/core/authoring';
import { FORM_FAMILY } from './shared';
export function formMethod(run: ActionContext, name: string, ...args: unknown[]) {
  let parts: ReturnType<typeof run.anatomy.order.partsOf>;
  try {
    parts = run.anatomy.order.partsOf(FORM_FAMILY, 'root');
  } catch (error) {
    if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
  const method = parts.length > 0 ? parts.at(0).getExpose(name) : undefined;
  return typeof method === 'function' ? (method as (...a: unknown[]) => unknown)(...args) : false;
}
