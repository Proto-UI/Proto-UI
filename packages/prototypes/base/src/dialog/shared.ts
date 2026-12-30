import type { createContextKey, RunHandle } from '@proto.ui/core';
import type { DialogContentProps } from './types';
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

export function requestDialogClose(
  run: RunHandle<DialogContentProps>,
  reason: string,
  focusReason: DialogOpenFocusReason,
  expectedRootId: string
): boolean {
  const root = run.anatomy.partsOf(DIALOG_FAMILY, 'root')[0];
  const close = root?.getExpose('close');
  if (typeof close !== 'function') return false;
  close(reason, focusReason, expectedRootId);
  return true;
}

// P-BASE-DIALOG-ANATOMY
export { DIALOG_FAMILY };

// P-BASE-DIALOG-CONTEXT
export const DIALOG_CONTEXT = commandContext as unknown as ReturnType<
  typeof createContextKey<DialogContextValue>
>;
