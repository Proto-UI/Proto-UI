import type { ActionContext, OrderedParts } from '@proto.ui/core/authoring';
import { FORM_FAMILY } from './shared';

// expose.action 直接返回已提交的布尔值。无返回值、排队和退役时保留调度状态。
export type RootRunner<Operation> = (
  operation: Operation
) =>
  | boolean
  | { status: 'committed' | 'queued' | 'disposed' }
  | { status: 'effect-failed'; errors: readonly unknown[] };

export function invokeRootAction<Operation>(
  invoke: RootRunner<Operation> | undefined,
  operation: Operation,
  failureMessage: string
): boolean {
  if (typeof invoke !== 'function') return false;
  let result;
  try {
    result = invoke(operation);
  } catch (error) {
    if (error instanceof Error && error.message === '[Authoring] expired action segment')
      return false;
    throw error;
  }
  if (typeof result === 'boolean') return result;
  if (result.status !== 'effect-failed') return false;
  if (result.errors.length === 1) throw result.errors[0];
  throw new AggregateError(result.errors, failureMessage);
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
