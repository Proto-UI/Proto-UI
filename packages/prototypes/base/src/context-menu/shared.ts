import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import type { MenuFacts, MenuFocusReason, MenuPointRequest } from '../menu-primitives/action-menu';
import { createMenuExtensions } from '../menu-primitives/extensions';
import { closeMenu, MENU_ROLES } from '../menu-primitives/parts';

export type ContextMenuFocusReason = MenuFocusReason;
export type ContextMenuOpenRequest = MenuPointRequest;

export function createContextMenuContentId(rootId: string): string {
  return (rootId === '' ? 'pui-contextMenu' : rootId) + '-content';
}

export const CONTEXT_MENU_FAMILY = createAnatomyFamily('base-context-menu', {
  roles: MENU_ROLES,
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

export const CONTEXT_MENU_CONTEXT = createContextKey<MenuFacts>('base-context-menu');

export const CONTEXT_MENU_EXTENSIONS = createMenuExtensions({
  slug: 'context-menu',
  family: CONTEXT_MENU_FAMILY,
  parentContext: CONTEXT_MENU_CONTEXT,
  isParentOpen: (ctx) => ctx.open,
  isParentDisabled: (ctx) => ctx.disabled,
  requestParentClose: closeMenu(CONTEXT_MENU_FAMILY),
  useParentCollection: true,
  focusableWhenDisabled: true,
});
