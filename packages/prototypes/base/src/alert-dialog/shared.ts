import type { ContextKey } from '@proto.ui/types';
import type { AnatomyFamily } from '@proto.ui/core';
import { ALERT_DIALOG_FAMILY as commandFamily, ALERT_DIALOG_COMMAND_CONTEXT } from './command';

export type AlertDialogOpenFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type AlertDialogContextValue = {
  rootId: string;
  open: boolean;
  openFocusReason: AlertDialogOpenFocusReason | null;
  returnFocusReason: AlertDialogOpenFocusReason | null;
  controlled: boolean;
  disabled: boolean;
  alert: boolean;
  a11yLabel: string;
  requestedOpen: boolean;
  requestReason: string | null;
  requestFocusReason: AlertDialogOpenFocusReason | null;
  requestVersion: number;
};

let nextAlertDialogRootId = 0;

export function createAlertDialogRootId(): string {
  nextAlertDialogRootId += 1;
  return `pui-alertDialog-${nextAlertDialogRootId}`;
}

export function createAlertDialogPartId(
  rootId: string,
  role: 'content' | 'title' | 'description'
): string {
  return `${rootId || 'pui-alertDialog'}-${role}`;
}

export function requestAlertDialogOpen(
  run: any,
  nextOpen: boolean,
  reason: string,
  focusReason: AlertDialogOpenFocusReason | null,
  expectedRootId?: string
): boolean {
  try {
    let requested = false;
    run.context.update(ALERT_DIALOG_CONTEXT, (prev: AlertDialogContextValue) => {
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

export const ALERT_DIALOG_FAMILY = commandFamily as unknown as AnatomyFamily;

export const ALERT_DIALOG_CONTEXT =
  ALERT_DIALOG_COMMAND_CONTEXT as unknown as ContextKey<AlertDialogContextValue>;
