import type { ActionContext, OrderedParts } from '@proto.ui/core/authoring';
import { FORM_FAMILY } from './shared';

// legacyRequest 由运行时交付并汇总订阅者异常。排队或退役的请求没有同步结果。
export type RootRunner<Operation, Result extends boolean | number = boolean> = (
  operation: Operation
) => Result | { status: 'committed' | 'queued' | 'disposed' };

export function invokeRootAction<Operation, Result extends boolean | number>(
  invoke: RootRunner<Operation, Result> | undefined,
  operation: Operation
): Result | false {
  if (typeof invoke !== 'function') return false;
  try {
    const result = invoke(operation);
    return typeof result === 'object' ? false : result;
  } catch (error) {
    if (error instanceof Error && error.message === '[Authoring] expired action segment')
      return false;
    throw error;
  }
}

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
