import { requestMenu } from '../menu-primitives/action-menu';
import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import { createMenuExtensions } from '../menu-primitives/extensions';
import type { ContextMenuOpenEntry } from './types';

export type ContextMenuFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type ContextMenuOpenRequest = Readonly<{
  open: boolean;
  reason: string;
  focusReason: ContextMenuFocusReason | null;
  entry?: 'first' | 'last' | null;
  /** The point of the viewport where the request was made. */
  x?: number;
  y?: number;
  /** `false` opens the menu at its trigger, though there is a point. */
  atPoint?: boolean;
}>;

export type ContextMenuContextValue = {
  rootId: string;
  x: number;
  y: number;
  atPoint: boolean;
  /** Counts the requests that move the menu. */
  pointVersion: number;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  activeValue: string;
  closeOnItemCommit: boolean;
  openEntry: ContextMenuOpenEntry;
  openEntryValue: string;
  requestReason: string | null;
  requestFocusReason: ContextMenuFocusReason | null;
  requestEntry: 'first' | 'last' | null;
};

export function createContextMenuContentId(rootId: string): string {
  return (rootId === '' ? 'pui-contextMenu' : rootId) + '-content';
}

export const CONTEXT_MENU_FAMILY = createAnatomyFamily('base-context-menu', {
  roles: {
    root: {
      actions: { requestFromTrigger: ['boolean', 'string', 'string', 'string'], clearActive: [] },
    },
    trigger: { focusSelf: true },
    content: {},
    item: {},
    group: {},
    label: {},
    separator: {},
    radioGroup: {},
    sub: {},
    subTrigger: {},
    subContent: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    item: { min: 0, max: 100 },
    group: { min: 0, max: 100 },
    label: { min: 0, max: 100 },
    separator: { min: 0, max: 100 },
    radioGroup: { min: 0, max: 100 },
    sub: { min: 0, max: 100 },
    subTrigger: { min: 0, max: 100 },
    subContent: { min: 0, max: 100 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'item' },
    { kind: 'contains', parent: 'content', child: 'group' },
    { kind: 'contains', parent: 'group', child: 'label' },
    { kind: 'contains', parent: 'content', child: 'separator' },
    { kind: 'contains', parent: 'content', child: 'radioGroup' },
    { kind: 'contains', parent: 'content', child: 'sub' },
    { kind: 'contains', parent: 'sub', child: 'subContent' },
  ],
});

export const CONTEXT_MENU_CONTEXT = createContextKey<ContextMenuContextValue>('base-context-menu');

export const CONTEXT_MENU_EXTENSIONS = createMenuExtensions({
  slug: 'context-menu',
  family: CONTEXT_MENU_FAMILY,
  parentContext: CONTEXT_MENU_CONTEXT,
  isParentOpen: (ctx) => ctx.open,
  isParentDisabled: (ctx) => ctx.disabled,
  requestParentClose: (run, reason, focusReason) => {
    requestMenu(run, CONTEXT_MENU_FAMILY, { open: false, reason, focusReason });
  },
  useParentCollection: true,
  focusableWhenDisabled: true,
});
