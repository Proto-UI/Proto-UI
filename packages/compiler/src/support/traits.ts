import { bindPress } from './elements.ts';
import {
  TriggerRoute as BaseTriggerRoute,
  type PressHandlers,
} from '@proto.ui/module-as-trigger/web';
export { mergeTwTokensV0, type FocusRequestOptions } from '@proto.ui/core';
export { createFocusTarget, focusElement } from '@proto.ui/module-focus/web';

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
