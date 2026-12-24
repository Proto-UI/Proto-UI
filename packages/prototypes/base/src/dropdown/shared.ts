import { createContextKey } from '@proto.ui/core';
import { createMenuExtensions } from '../menu-primitives/extensions';
import {
  DROPDOWN_AUTHORING_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_GROUP_FAMILY,
  DROPDOWN_ITEM_AUTHORING_CONTEXT,
  type DropdownAuthoringContextValue,
  type DropdownFamily,
  type DropdownGroupFamily,
  type DropdownItemAuthoringContextValue,
} from './authoring';
import type { DropdownOpenEntry } from './types';

export {
  DROPDOWN_AUTHORING_CONTEXT,
  DROPDOWN_FAMILY,
  DROPDOWN_GROUP_FAMILY,
  DROPDOWN_ITEM_AUTHORING_CONTEXT,
  type DropdownAuthoringContextValue,
  type DropdownFamily,
  type DropdownGroupFamily,
  type DropdownItemAuthoringContextValue,
};

export type DropdownFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type DropdownOpenRequest = Readonly<{
  open: boolean;
  reason: string;
  focusReason: DropdownFocusReason | null;
  entry?: 'first' | 'last' | null;
}>;

export type DropdownContextValue = {
  // P-BASE-DROPDOWN-MENU-CONTEXT
  rootId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  activeValue: string;
  closeOnItemCommit: boolean;
  openEntry: DropdownOpenEntry;
  openEntryValue: string;
  requestReason: string | null;
  requestFocusReason: DropdownFocusReason | null;
  requestEntry: 'first' | 'last' | null;
};

let nextDropdownRootId = 0;

export function createDropdownRootId(): string {
  nextDropdownRootId += 1;
  return `pui-dropdown-${nextDropdownRootId}`;
}

export function createDropdownContentId(rootId: string): string {
  return `${rootId || 'pui-dropdown'}-content`;
}

export function requestDropdownOpen(
  run: any,
  nextOpen: boolean,
  reason: string,
  focusReason: DropdownFocusReason | null,
  entry: 'first' | 'last' | null = null
): boolean {
  // P-BASE-DROPDOWN-MENU-REQUESTS, P-BASE-DROPDOWN-MENU-CONTROLLED-OWNER
  try {
    const root = run.anatomy.partsOf(DROPDOWN_FAMILY, 'root')[0] ?? null;
    const requestOpen = root?.getExpose('requestOpen') as
      | ((request: DropdownOpenRequest) => boolean)
      | null;
    return (
      requestOpen?.({
        open: nextOpen,
        reason,
        focusReason,
        entry: nextOpen ? entry : null,
      }) ?? false
    );
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'CONTEXT_DISCONNECTED' || code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}

export const DROPDOWN_CONTEXT = createContextKey<DropdownContextValue>('base-dropdown');

export const DROPDOWN_GROUP_CONTEXT = createContextKey<{ labelId: string }>('base-dropdown-group');

export const DROPDOWN_ITEM_CONTEXT = createContextKey<{ active: boolean; disabled: boolean }>(
  'base-dropdown-item'
);

export const DROPDOWN_EXTENSIONS = createMenuExtensions({
  slug: 'dropdown',
  family: DROPDOWN_FAMILY,
  parentContext: DROPDOWN_CONTEXT,
  isParentOpen: (ctx) => ctx.open,
  isParentDisabled: (ctx) => ctx.disabled,
  requestParentClose: (run, reason, focusReason) => {
    requestDropdownOpen(run, false, reason, focusReason);
  },
  useParentCollection: true,
  focusableWhenDisabled: true,
});
