import type { ShadcnStyleId } from '../style-scope/ids';

/** MIT shadcn-ui/ui 3d98900e9b73c45f035f8109e9d41ba6a51685e7,
 * apps/v4/registry/styles/style-*.css, .cn-{dropdown-menu,context-menu,menubar}-*.
 * New York Item/Label retain the independently adopted 02cad611 recipe.
 * These are paint recipes, not a second menu/command interaction owner.
 */
// Flat profile/part keys preserve literal paint values in source collection as
// well as at runtime, following Switch's profile/size recipe convention.
type MenuPaintPart =
  | 'surface'
  | 'item'
  | 'left'
  | 'right'
  | 'inset'
  | 'label'
  | 'separator'
  | 'width';
export const MENU_PROFILES = {
  'vega-surface': 'rounded-md p-1 shadow-md ring-1 ring-foreground/10',
  'vega-item': 'gap-2 rounded-sm py-1.5 text-sm',
  'vega-left': 'pl-2',
  'vega-right': 'pr-2',
  'vega-inset': 'pl-8',
  'vega-label': 'py-1.5 text-xs font-medium text-muted-foreground',
  'vega-separator': '-mx-1 my-1 bg-border',
  'vega-width': 'min-w-36',
  'nova-surface': 'rounded-lg p-1 shadow-md ring-1 ring-foreground/10',
  'nova-item': 'gap-1.5 rounded-md py-1 text-sm',
  'nova-left': 'pl-1.5',
  'nova-right': 'pr-1.5',
  'nova-inset': 'pl-7',
  'nova-label': 'py-1 text-xs font-medium text-muted-foreground',
  'nova-separator': '-mx-1 my-1 bg-border',
  'nova-width': 'min-w-36',
  'maia-surface': 'rounded-[var(--pui-radius-2xl)] p-1 shadow-2xl ring-1',
  'maia-item': 'gap-2.5 rounded-[var(--pui-radius-xl)] py-2 text-sm',
  'maia-left': 'pl-3',
  'maia-right': 'pr-3',
  'maia-inset': 'pl-9.5',
  'maia-label': 'py-2.5 text-xs text-muted-foreground',
  'maia-separator': '-mx-1 my-1 bg-border/50',
  'maia-width': 'min-w-48',
  'lyra-surface': 'rounded-none shadow-md ring-1 ring-foreground/10',
  'lyra-item': 'gap-2 rounded-none py-2 text-xs',
  'lyra-left': 'pl-2',
  'lyra-right': 'pr-2',
  'lyra-inset': 'pl-7',
  'lyra-label': 'py-2 text-xs text-muted-foreground',
  'lyra-separator': '-mx-1 bg-border',
  'lyra-width': 'min-w-36',
  'mira-surface': 'rounded-lg p-1 shadow-md ring-1 ring-foreground/10',
  'mira-item': 'min-h-7 gap-2 rounded-md py-1 text-xs leading-relaxed',
  'mira-left': 'pl-2',
  'mira-right': 'pr-2',
  'mira-inset': 'pl-7.5',
  'mira-label': 'py-1.5 text-xs text-muted-foreground',
  'mira-separator': '-mx-1 my-1 bg-border/50',
  'mira-width': 'min-w-32',
  'luma-surface': 'rounded-[var(--pui-radius-3xl)] p-1.5 shadow-lg ring-1',
  'luma-item': 'gap-2.5 rounded-[var(--pui-radius-2xl)] py-2 text-sm font-medium',
  'luma-left': 'pl-3',
  'luma-right': 'pr-3',
  'luma-inset': 'pl-9.5',
  'luma-label': 'py-2.5 text-xs text-muted-foreground',
  'luma-separator': '-mx-1.5 my-1.5 bg-border/50',
  'luma-width': 'min-w-48',
  'sera-surface': 'rounded-none p-1.5 shadow-md ring-1 ring-foreground/10',
  'sera-item': 'gap-2.5 rounded-none py-2 text-xs font-medium uppercase tracking-wider',
  'sera-left': 'pl-3',
  'sera-right': 'pr-3',
  'sera-inset': 'pl-9.5',
  'sera-label': 'py-2 text-xs uppercase tracking-wider font-semibold text-muted-foreground',
  'sera-separator': '-mx-1.5 my-1.5 bg-border/50',
  'sera-width': 'min-w-48',
  'rhea-surface': 'rounded-[var(--pui-radius-2xl)] p-1 shadow-lg ring-1',
  'rhea-item': 'gap-2 min-h-7 rounded-[var(--pui-radius-xl)] py-1.5 text-sm',
  'rhea-left': 'pl-2',
  'rhea-right': 'pr-2',
  'rhea-inset': 'pl-7',
  'rhea-label': 'py-1 text-xs text-muted-foreground',
  'rhea-separator': '-mx-1 my-1 bg-border/50',
  'rhea-width': 'min-w-36',
  'new-york-v4-surface': 'rounded-md border border-border p-1 shadow-md',
  'new-york-v4-item': 'gap-2 rounded-sm py-1.5 text-sm',
  'new-york-v4-left': 'pl-2',
  'new-york-v4-right': 'pr-2',
  'new-york-v4-inset': 'pl-8',
  'new-york-v4-label': 'py-1.5 text-sm font-medium',
  'new-york-v4-separator': '-mx-1 my-1 bg-border',
  'new-york-v4-width': 'min-w-32',
} as const satisfies Record<`${ShadcnStyleId}-${MenuPaintPart}`, string>;
