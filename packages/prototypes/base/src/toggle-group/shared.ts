import {
  createAnatomyFamily,
  createContextKey,
  list,
  type AnatomyFamily,
  type Option,
} from '@proto.ui/core/authoring';

export type ToggleGroupOrientation = 'horizontal' | 'vertical';

export type ToggleGroupDirection = 'ltr' | 'rtl';

export type ToggleGroupContext = {
  value: string[];
  disabled: boolean;
  readOnly: boolean;
  orientation: ToggleGroupOrientation;
  /** Which side the first item is on when the items lie in a row. */
  direction: ToggleGroupDirection;
  /** The mark of the selected item is in a hand. dragPlace is the item it is at, in parts of one. */
  dragging: boolean;
  dragPlace: number;
  /** Tagged roving item id; `{ kind: 'none' }` replaces the empty-string sentinel. */
  current: Option<string>;
};

export const TOGGLE_GROUP_FAMILY = createAnatomyFamily('base-toggle-group', {
  roles: {
    root: {
      states: { disabled: 'boolean' },
      actions: {
        setCurrent: ['string'],
        requestToggle: ['string'],
        reconcileSelection: [],
      },
    },
    item: {
      states: {
        value: 'string',
        disabled: 'boolean',
        active: 'boolean',
      },
      focusSelf: true,
    },
    /** Marks the one selected item. Where it is, the items leave that to it. */
    indicator: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
    indicator: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'item' },
    { kind: 'contains', parent: 'root', child: 'indicator' },
  ],
});

export type ToggleGroupFamily =
  typeof TOGGLE_GROUP_FAMILY extends AnatomyFamily<infer R> ? R : never;

export const TOGGLE_GROUP_CONTEXT = createContextKey<ToggleGroupContext>('base-toggle-group');

export function containsString(values: readonly string[], target: string): boolean {
  return list.contains(values, target);
}

export function normalizeValues(value: readonly string[], multiple: boolean): string[] {
  return list.take(list.without(list.unique(value), ''), multiple ? 1000000000 : 1);
}
