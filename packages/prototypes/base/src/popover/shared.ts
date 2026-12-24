import { createContextKey } from '@proto.ui/core';
import { POPOVER_FAMILY } from './authoring';

export type PopoverOpenFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type PopoverContextValue = {
  rootId: string;
  open: boolean;
  /** Monotonic accepted-opening identity, scoped to rootId. */
  openSessionId: number;
  openFocusReason: PopoverOpenFocusReason | null;
  returnFocusReason: PopoverOpenFocusReason | null;
  controlled: boolean;
  disabled: boolean;
  alert: boolean;
  a11yLabel: string;
  requestedOpen: boolean;
  requestReason: string | null;
  requestFocusReason: PopoverOpenFocusReason | null;
  requestVersion: number;
};

let nextPopoverRootId = 0;

export function createPopoverRootId(): string {
  nextPopoverRootId += 1;
  return `pui-popover-${nextPopoverRootId}`;
}

export function createPopoverPartId(
  rootId: string,
  role: 'content' | 'title' | 'description'
): string {
  return `${rootId || 'pui-popover'}-${role}`;
}

export function requestPopoverOpen(
  run: any,
  nextOpen: boolean,
  reason: string,
  focusReason: PopoverOpenFocusReason | null,
  expectedRootId?: string
): boolean {
  try {
    let requested = false;
    run.context.update(POPOVER_CONTEXT, (prev: PopoverContextValue) => {
      if (expectedRootId !== undefined && prev.rootId !== expectedRootId) return prev;
      requested = true;
      return {
        ...prev,
        open: prev.controlled ? prev.open : nextOpen,
        openSessionId: prev.openSessionId + (!prev.controlled && !prev.open && nextOpen ? 1 : 0),
        openFocusReason: nextOpen ? focusReason : null,
        returnFocusReason: nextOpen ? null : focusReason,
        requestedOpen: nextOpen,
        requestReason: reason,
        requestFocusReason: focusReason,
        requestVersion: prev.requestVersion + 1,
      };
    });
    return requested;
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export { POPOVER_FAMILY };

export const POPOVER_CONTEXT = createContextKey<PopoverContextValue>('base-popover');
