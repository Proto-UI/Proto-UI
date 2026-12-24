import type { RunHandle } from '@proto.ui/core';
import { createContextKey } from '@proto.ui/core';
import { DRAWER_FAMILY, type DrawerFamily } from './authoring';

export { DRAWER_FAMILY, type DrawerFamily };

export type DrawerOpenFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type DrawerContextValue = {
  rootId: string;
  open: boolean;
  contentAdmitted: boolean;
  openFocusReason: DrawerOpenFocusReason | null;
  returnFocusReason: DrawerOpenFocusReason | null;
  controlled: boolean;
  disabled: boolean;
  alert: boolean;
  a11yLabel: string;
  requestedOpen: boolean;
  requestReason: string | null;
  requestFocusReason: DrawerOpenFocusReason | null;
  requestVersion: number;
};

let nextDrawerRootId = 0;
let nextDrawerContentId = 0;
export function createDrawerContentInstanceId(): string {
  return `pui-drawer-content-instance-${++nextDrawerContentId}`;
}

export function createDrawerRootId(): string {
  nextDrawerRootId += 1;
  return `pui-drawer-${nextDrawerRootId}`;
}

export function createDrawerPartId(
  rootId: string,
  role: 'content' | 'title' | 'description'
): string {
  return `${rootId || 'pui-drawer'}-${role}`;
}

export function requestDrawerOpen(
  run: RunHandle<any>,
  nextOpen: boolean,
  reason: string,
  focusReason: DrawerOpenFocusReason | null,
  expectedRootId?: string
): boolean {
  try {
    let requested = false;
    run.context.update(DRAWER_CONTEXT, (prev: DrawerContextValue) => {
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

export const DRAWER_CONTEXT = createContextKey<DrawerContextValue>('base-drawer');

export type DrawerContentContextValue = {
  extentMode: 'intrinsic' | 'fraction';
  extentValid: boolean;
  contactRevision: number;
  side: 'top' | 'right' | 'bottom' | 'left';
  open: boolean;
  disabled: boolean;
  snapPoint: number;
  snapPoints: number[];
  dismissible: boolean;
};
export const DRAWER_CONTENT_CONTEXT =
  createContextKey<DrawerContentContextValue>('base-drawer-content');
