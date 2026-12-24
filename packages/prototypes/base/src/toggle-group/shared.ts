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

export type ToggleGroupFamily =
  typeof TOGGLE_GROUP_FAMILY extends AnatomyFamily<infer R> ? R : never;

export const TOGGLE_GROUP_CONTEXT = createContextKey<ToggleGroupContext>('base-toggle-group');

export function containsString(values: readonly string[], target: string): boolean {
  for (let index = 0; index < values.length; index++) {
    if (values[index] === target) return true;
  }
  return false;
}

export function normalizeValues(value: readonly string[], multiple: boolean): string[] {
  const result: string[] = [];
  for (let index = 0; index < value.length; index++) {
    const item = value[index];
    if (item === '' || containsString(result, item)) continue;
    if (!multiple && result.length >= 1) continue;
    result[result.length] = item;
  }
  return result;
}
