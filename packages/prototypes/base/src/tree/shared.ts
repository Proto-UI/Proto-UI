import {
  createAnatomyFamily,
  createContextKey,
  type ActionContext,
  type Option,
} from '@proto.ui/core/authoring';
import type { TreeEntry } from './model';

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
  /** All items in the order they are shown. Empty while the hierarchy is invalid. */
  entries: readonly TreeEntry[];
};
export const TREE_CONTEXT = createContextKey<TreeContext>('base-tree');

/** The place of an item in its Tree, or undefined outside a Tree and in an invalid one. */
export function entryOf(tree: Option<TreeContext>, key: string): TreeEntry | undefined {
  return tree.kind === 'some' ? tree.value.entries.find((entry) => entry.key === key) : undefined;
}

export function isExpanded(tree: Option<TreeContext>, key: string): boolean {
  return tree.kind === 'some' && tree.value.expandedKeys.includes(key);
}

export function rootOf(run: ActionContext) {
  return run.anatomy.order.partsOf(TREE_FAMILY, 'root').at(0);
}
