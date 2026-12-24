import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
  type Option,
} from '@proto.ui/core/authoring';

export type ToggleGroupOrientation = 'horizontal' | 'vertical';

export type ToggleGroupContext = {
  value: string[];
  disabled: boolean;
  readOnly: boolean;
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
  },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'item' }],
});

export type ToggleGroupFamily = typeof TOGGLE_GROUP_FAMILY extends AnatomyFamily<infer R>
  ? R
  : never;

export const TOGGLE_GROUP_CONTEXT = createContextKey<ToggleGroupContext>('base-toggle-group');

export function normalizeValues(value: unknown, multiple: boolean): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && !result.includes(item)) result.push(item);
  }
  return multiple ? result : result.slice(0, 1);
}
