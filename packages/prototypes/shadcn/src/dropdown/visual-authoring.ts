/** Pure 0.4 dropdown leaf paint recipes mirrored from MENU_PROFILES in visual.ts. */
export const DROPDOWN_LABEL_RECIPES = [
  ['vega', 'py-1.5 text-xs font-medium text-muted-foreground pr-2', 'pl-2', 'pl-8'],
  ['nova', 'py-1 text-xs font-medium text-muted-foreground pr-1.5', 'pl-1.5', 'pl-7'],
  ['maia', 'py-2.5 text-xs text-muted-foreground pr-3', 'pl-3', 'pl-9.5'],
  ['lyra', 'py-2 text-xs text-muted-foreground pr-2', 'pl-2', 'pl-7'],
  ['mira', 'py-1.5 text-xs text-muted-foreground pr-2', 'pl-2', 'pl-7.5'],
  ['luma', 'py-2.5 text-xs text-muted-foreground pr-3', 'pl-3', 'pl-9.5'],
  [
    'sera',
    'py-2 text-xs uppercase tracking-wider font-semibold text-muted-foreground pr-3',
    'pl-3',
    'pl-9.5',
  ],
  ['rhea', 'py-1 text-xs text-muted-foreground pr-2', 'pl-2', 'pl-7'],
  ['new-york-v4', 'py-1.5 text-sm font-medium pr-2', 'pl-2', 'pl-8'],
] as const;

export const DROPDOWN_SEPARATOR_RECIPES = [
  ['vega', '-mx-1 my-1 bg-border'],
  ['nova', '-mx-1 my-1 bg-border'],
  ['maia', '-mx-1 my-1 bg-border/50'],
  ['lyra', '-mx-1 bg-border'],
  ['mira', '-mx-1 my-1 bg-border/50'],
  ['luma', '-mx-1.5 my-1.5 bg-border/50'],
  ['sera', '-mx-1.5 my-1.5 bg-border/50'],
  ['rhea', '-mx-1 my-1 bg-border/50'],
  ['new-york-v4', '-mx-1 my-1 bg-border'],
] as const;
