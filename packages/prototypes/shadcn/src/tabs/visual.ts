// Source profiles at 3d98900e9b73c45f035f8109e9d41ba6a51685e7 plus new-york-v4.
export const TAB_TRIGGER_RECIPES = [
  ['vega', 'gap-1.5 rounded-md px-2 py-1 text-sm font-medium'],
  ['nova', 'gap-1.5 rounded-md px-1.5 py-0.5 text-sm font-medium'],
  ['maia', 'gap-1.5 rounded-xl px-2 py-1 text-sm font-medium'],
  ['lyra', 'gap-1.5 rounded-none px-1.5 py-0.5 text-xs font-medium'],
  ['mira', 'gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium'],
  ['luma', 'gap-2 rounded-full px-3 py-1 text-sm font-medium'],
  ['sera', 'gap-2 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider'],
  ['rhea', 'gap-1.5 rounded-2xl px-1.5 py-0.5 text-sm font-medium'],
  ['new-york-v4', 'gap-1.5 rounded-md px-2 py-1 text-sm font-medium'],
] as const;

// Vertical padding overrides. The source spacing(1.25) resolves to 0.3125rem.
export const TAB_TRIGGER_VERTICAL = [
  ['maia', 'px-2.5 py-1.5'],
  ['lyra', 'py-[0.3125rem]'],
  ['mira', 'py-[0.3125rem]'],
  ['luma', 'px-3 py-1.5 rounded-2xl'],
  ['sera', 'px-4 py-2'],
  ['rhea', 'px-3 py-0.5'],
] as const;
