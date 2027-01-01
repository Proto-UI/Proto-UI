import { createAnatomyFamily, createContextKey, list, type Option } from '@proto.ui/core/authoring';

export const TREE_FAMILY = createAnatomyFamily('base-tree', {
  roles: {
    root: {
      actions: {
        refresh: [],
        setActive: ['string'],
        requestValue: ['string'],
        requestExpanded: ['string', 'boolean'],
      },
    },
    // `itemDisabled` is the author's own input. `disabled` also follows the Root.
    item: {
      states: {
        nodeKey: 'string',
        parentKey: 'string',
        textValue: 'string',
        itemDisabled: 'boolean',
        hidden: 'boolean',
        disabled: 'boolean',
        focused: 'boolean',
      },
      focusSelf: true,
    },
    group: {},
    toggle: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
    group: { min: 0, max: '*' },
    toggle: { min: 0, max: '*' },
  },
});

export type TreeContext = {
  value: string;
  expandedKeys: readonly string[];
  disabled: boolean;
  readOnly: boolean;
  direction: 'ltr' | 'rtl';
  /** The one item that the Tab key enters. */
  active: string;
  /** All items in document order and the parent of each. Both are empty while they are invalid. */
  keys: readonly string[];
  parents: readonly string[];
  /** The items that no closed parent hides. */
  shown: readonly string[];
  disabledKeys: readonly string[];
};
export const TREE_CONTEXT = createContextKey<TreeContext>('base-tree');

export function isExpanded(tree: Option<TreeContext>, key: string): boolean {
  return tree.kind === 'some' && list.contains(tree.value.expandedKeys, key);
}

export function hasChildren(tree: Option<TreeContext>, key: string): boolean {
  return tree.kind === 'some' && key !== '' && list.contains(tree.value.parents, key);
}

export function isShown(tree: Option<TreeContext>, key: string): boolean {
  return tree.kind === 'some' && list.contains(tree.value.shown, key);
}
