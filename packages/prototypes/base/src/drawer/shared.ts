import type { RunHandle } from '@proto.ui/core';
import { createContextKey } from '@proto.ui/core';
import { createContextKey as authoringKey, type ContextKey } from '@proto.ui/core/authoring';
import { DRAWER_CONTEXT as commandContext, DRAWER_FAMILY, type DrawerFamily } from './authoring';
import { DRAWER_PRESENTATION_CONTEXT as presentation } from './presentation-context';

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

export const drawerOwner = commandContext as unknown as ContextKey<DrawerContextValue>;

let nextDrawerRootId = 0;
let nextDrawerContentId = 0;
export function createDrawerContentInstanceId(): string {
  return `pui-drawer-content-instance-${++nextDrawerContentId}`;
}

export function createDrawerRootId(): string {
  nextDrawerRootId += 1;
  return `pui-drawer-${nextDrawerRootId}`;
}

export function createDrawerPartId(rootId: string, role: 'content'): string {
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
    const root = run.anatomy.partsOf(DRAWER_FAMILY, 'root')[0];
    const request = root?.getExpose('requestFromCommand');
    if (typeof request !== 'function') return false;
    if (focusReason === 'programmatic') request(nextOpen, reason, focusReason);
    else
      request(
        nextOpen,
        reason,
        focusReason,
        expectedRootId ?? run.context.read(DRAWER_CONTEXT).rootId
      );
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export const DRAWER_CONTEXT = commandContext as unknown as ReturnType<
  typeof createContextKey<DrawerContextValue>
>;

export const DRAWER_PRESENTATION_CONTEXT = presentation as unknown as ReturnType<
  typeof createContextKey<{ rootId: string; side: string }>
>;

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
export const contentContext = authoringKey<DrawerContentContextValue>('base-drawer-content');
export const DRAWER_CONTENT_CONTEXT = contentContext as unknown as ReturnType<
  typeof createContextKey<DrawerContentContextValue>
>;
