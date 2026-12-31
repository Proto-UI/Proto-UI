import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type DropdownAuthoringContextValue = {
  open: boolean;
  disabled: boolean;
  contentId: string;
  activeValue: string;
};

export type DropdownItemAuthoringContextValue = {
  active: boolean;
  disabled: boolean;
};

// P-BASE-DROPDOWN-MENU-ANATOMY
export const DROPDOWN_FAMILY = createAnatomyFamily('base-dropdown', {
  roles: {
    root: {
      actions: {
        // Open, reason, focus reason, and the first or last row (empty for none).
        requestFromTrigger: ['boolean', 'string', 'string', 'string'],
        clearActive: [],
      },
    },
    trigger: { focusSelf: true },
    content: { actions: { focusFirst: [], focusLast: [] } },
    item: {},
    group: {},
    label: {},
    separator: {},
    shortcut: {},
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

export const DROPDOWN_AUTHORING_CONTEXT =
  createContextKey<DropdownAuthoringContextValue>('base-dropdown-authoring');

export const DROPDOWN_ITEM_AUTHORING_CONTEXT = createContextKey<DropdownItemAuthoringContextValue>(
  'base-dropdown-item-authoring'
);
