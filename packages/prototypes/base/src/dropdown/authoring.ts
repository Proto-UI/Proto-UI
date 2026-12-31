import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';
import {
  MENU_RADIO_ROLES,
  MENU_RADIO_RULES,
  MENU_ROLES,
  MENU_SUB_ROLES,
  MENU_SUB_RULES,
} from '../menu-primitives/rows';
import type { MenuRadioGroupContext } from '../menu-primitives/extensions-item-helpers';
import type { MenuFacts } from '../menu-primitives/action-menu';
import type { MenuSubContext } from '../menu-primitives/extensions-types';

// P-BASE-DROPDOWN-MENU-ANATOMY
export const DROPDOWN_FAMILY = createAnatomyFamily('base-dropdown', {
  roles: MENU_ROLES,
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    item: { min: 0, max: 100 },
    group: { min: 0, max: 100 },
    label: { min: 0, max: 100 },
    separator: { min: 0, max: 100 },
    shortcut: { min: 0, max: 100 },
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
    { kind: 'contains', parent: 'item', child: 'shortcut' },
    { kind: 'contains', parent: 'content', child: 'radioGroup' },
    { kind: 'contains', parent: 'content', child: 'sub' },
    { kind: 'contains', parent: 'sub', child: 'subContent' },
  ],
});

export type DropdownFamily = typeof DROPDOWN_FAMILY extends AnatomyFamily<infer R> ? R : never;

// Label ownership is group-local even when several groups share one menu level.
export const DROPDOWN_GROUP_FAMILY = createAnatomyFamily('base-dropdown-group', {
  roles: {
    root: {},
    label: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    label: { min: 0, max: 1 },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'label' }],
});

export type DropdownGroupFamily =
  typeof DROPDOWN_GROUP_FAMILY extends AnatomyFamily<infer R> ? R : never;

// P-BASE-DROPDOWN-MENU-CONTEXT
export const DROPDOWN_CONTEXT = createContextKey<MenuFacts>('base-dropdown');

export const DROPDOWN_ITEM_CONTEXT = createContextKey<{ active: boolean; disabled: boolean }>(
  'base-dropdown-item'
);

export const DROPDOWN_SUB_CONTEXT = createContextKey<MenuSubContext>('base-dropdown-sub');

export function createDropdownContentId(rootId: string): string {
  return (rootId === '' ? 'pui-dropdown' : rootId) + '-content';
}

export const DROPDOWN_RADIO_GROUP_FAMILY = createAnatomyFamily('base-dropdown-radio-group', {
  roles: MENU_RADIO_ROLES,
  ...MENU_RADIO_RULES,
});

export const DROPDOWN_RADIO_GROUP_CONTEXT = createContextKey<MenuRadioGroupContext>(
  'base-dropdown-radio-group'
);

export const DROPDOWN_SUB_FAMILY = createAnatomyFamily('base-dropdown-sub', {
  roles: MENU_SUB_ROLES,
  ...MENU_SUB_RULES,
});
