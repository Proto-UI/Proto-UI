import { createContextKey } from '@proto.ui/core/authoring';

/**
 * Private transport for the upstream List `variant` prop so each Trigger rule
 * can observe `group-data-[variant=…]/tabs-list` without prop drilling.
 */
export const TABS_LIST_VARIANT = createContextKey<{ variant: 'default' | 'line' }>(
  'shadcn-tabs-list-variant'
);

export const TAB_CONTENT_RECIPES = [
  ['vega', 'text-sm'],
  ['nova', 'text-sm'],
  ['maia', 'text-sm'],
  ['lyra', 'text-xs leading-relaxed'],
  ['mira', 'text-xs leading-relaxed'],
  ['luma', 'text-sm'],
  ['sera', 'text-sm'],
  ['rhea', 'text-sm'],
] as const;
