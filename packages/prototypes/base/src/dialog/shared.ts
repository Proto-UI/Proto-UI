import type { createContextKey, RunHandle } from '@proto.ui/core';
import type { DialogContentProps } from './types';
import { DIALOG_CONTEXT as commandContext, DIALOG_FAMILY } from './authoring';

import type { ContextKey } from '@proto.ui/core/authoring';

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

// 仅 Root 和 Content 依赖完整记录。命令的 IR 只需要 rootId、open 和 disabled。
export const dialogOwner = commandContext as unknown as ContextKey<DialogContextValue>;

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
  run: {
    context: {
      update(
        key: typeof dialogOwner,
        change: (prev: DialogContextValue) => DialogContextValue
      ): void;
    };
  },
  nextOpen: boolean,
  reason: string,
  focusReason: DialogOpenFocusReason | null,
  expectedRootId?: string
): boolean {
  let requested = false;
  run.context.update(dialogOwner, (prev) => {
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
}

export function requestDialogClose(
  run: RunHandle<DialogContentProps>,
  reason: string,
  focusReason: DialogOpenFocusReason,
  expectedRootId: string
): boolean {
  if (!run.context.tryReadAncestor(DIALOG_CONTEXT)) {
    if (!run.context.tryReadProvider(DIALOG_CONTEXT)) return false;
    return requestDialogOpen(
      { context: { update: (_, change) => run.context.update(DIALOG_CONTEXT, change) } },
      false,
      reason,
      focusReason,
      expectedRootId
    );
  }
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
