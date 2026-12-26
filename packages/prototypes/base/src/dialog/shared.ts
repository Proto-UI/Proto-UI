import type { createContextKey } from '@proto.ui/core';
import { DIALOG_CONTEXT as commandContext, DIALOG_FAMILY } from './authoring';

export type DialogOpenFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type DialogContextValue = {
  // P-BASE-DIALOG-CONTEXT
  rootId: string;
  open: boolean;
  openFocusReason: DialogOpenFocusReason | null;
  returnFocusReason: DialogOpenFocusReason | null;
  controlled: boolean;
  disabled: boolean;
  alert: boolean;
  a11yLabel: string;
  requestedOpen: boolean;
  requestReason: string | null;
  requestFocusReason: DialogOpenFocusReason | null;
  requestVersion: number;
};

let nextDialogRootId = 0;

export function createDialogRootId(): string {
  nextDialogRootId += 1;
  return `pui-dialog-${nextDialogRootId}`;
}

export function createDialogPartId(
  rootId: string,
  role: 'content' | 'title' | 'description'
): string {
  return `${rootId || 'pui-dialog'}-${role}`;
}

export function requestDialogOpen(
  run: any,
  nextOpen: boolean,
  reason: string,
  focusReason: DialogOpenFocusReason | null,
  expectedRootId?: string
): boolean {
  // P-BASE-DIALOG-OPEN-CHANGE, P-BASE-DIALOG-CONTROLLED-OWNER
  try {
    let requested = false;
    run.context.update(DIALOG_CONTEXT, (prev: DialogContextValue) => {
      if (expectedRootId !== undefined && prev.rootId !== expectedRootId) return prev;
      requested = true;
      return {
        ...prev,
        open: prev.controlled ? prev.open : nextOpen,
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

// P-BASE-DIALOG-ANATOMY
export { DIALOG_FAMILY };

// P-BASE-DIALOG-CONTEXT
export const DIALOG_CONTEXT = commandContext as unknown as ReturnType<
  typeof createContextKey<DialogContextValue>
>;
