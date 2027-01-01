import type { FocusRequestOptions } from '@proto.ui/core';
import { bindPress } from './elements.ts';
import {
  TriggerRoute as BaseTriggerRoute,
  type PressHandlers,
} from '@proto.ui/module-as-trigger/web';
export { mergeTwTokensV0, type FocusRequestOptions } from '@proto.ui/core';
export { createFocusTarget, focusElement } from '@proto.ui/module-focus/web';

/** Text unions share a wire type. Narrow the captured reason at the Web boundary. */
export function focusRequestOptions(options?: {
  reason?: string;
  preventScroll?: boolean;
}): FocusRequestOptions | undefined {
  if (options === undefined) return undefined;
  const { reason, preventScroll } = options;
  if (
    reason !== undefined &&
    reason !== 'programmatic' &&
    reason !== 'keyboard' &&
    reason !== 'pointer'
  )
    throw new TypeError('Invalid focus request reason.');
  if (preventScroll !== undefined && typeof preventScroll !== 'boolean')
    throw new TypeError('Invalid focus request preventScroll.');
  return {
    ...(reason === undefined ? {} : { reason }),
    ...(preventScroll === undefined ? {} : { preventScroll }),
  } as const;
}

export class TriggerRoute extends BaseTriggerRoute {
  attach(
    root: HTMLElement,
    signal: AbortSignal,
    parent: TriggerRoute | undefined,
    leaf: boolean,
    handlers: PressHandlers,
    enabled?: () => boolean
  ): void {
    super.attach(root, signal, parent, leaf, handlers, enabled, bindPress);
  }
}
