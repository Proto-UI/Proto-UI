import type { ActionContext, OrderedParts } from '@proto.ui/core/authoring';
import { FORM_FAMILY } from './shared';

export function notifyFormFieldChanged(run: ActionContext): void {
  let parts: OrderedParts<{}>;
  try {
    parts = run.anatomy.order.partsOf(FORM_FAMILY, 'root');
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (typeof code === 'string' && code === 'ANATOMY_CLAIM_INVALID') return;
    throw error;
  }
  if (parts.length === 0) return;
  const notify = parts.at(0).getExpose('__fieldChanged');
  if (typeof notify === 'function') notify();
}
