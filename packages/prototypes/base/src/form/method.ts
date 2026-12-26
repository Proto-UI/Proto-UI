import type { RunHandle } from '@proto.ui/core';
import { FORM_FAMILY } from './shared';
export function formMethod(run: RunHandle<any>, name: string, ...args: unknown[]) {
  let parts: ReturnType<typeof run.anatomy.partsOf>;
  try {
    parts = run.anatomy.partsOf(FORM_FAMILY, 'root');
  } catch (error) {
    if ((error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
  const method = parts[0]?.getExpose(name);
  return typeof method === 'function' ? method(...args) : false;
}
