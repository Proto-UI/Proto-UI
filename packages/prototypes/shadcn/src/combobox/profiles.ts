/** MIT shadcn-ui/ui, .cn-combobox-* and .cn-input-group-* in each retained
 * style-*.css; independent new-york-v4/ui/combobox.tsx and input-group.tsx.
 * Autocomplete deliberately borrows vocabulary, not Combobox semantics.
 * Base's six-part popup has no separate List/InputGroup/ItemIndicator parts;
 * combined scroll containment and editor/trigger paint stay bounded to the
 * inherited Base anatomy.
 */
export const PROFILES = {
  vega: {
    surface: 'rounded-md shadow-md ring-1 ring-foreground/10',
    item: 'gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm',
    input: 'h-9 px-2.5 py-1 text-base',
    shape: 'rounded-md border-input bg-transparent shadow-xs transition-[color,box-shadow]',
    focus: 'border-ring ring-3 ring-ring/50',
    trigger: 'h-9 rounded-md border-input bg-transparent shadow-xs text-sm',
  },
  nova: {
    surface: 'rounded-lg shadow-md ring-1 ring-foreground/10',
    item: 'gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm',
    input: 'h-8 px-2.5 py-1 text-base',
    shape: 'rounded-lg border-input bg-transparent transition-colors',
    focus: 'border-ring ring-3 ring-ring/50',
    trigger: 'h-8 rounded-lg border-input bg-transparent text-sm',
  },
  maia: {
    surface: 'rounded-[var(--pui-radius-2xl)] shadow-2xl ring-1 ring-foreground/5',
    item: 'gap-2.5 rounded-[var(--pui-radius-xl)] py-2 pr-8 pl-3 text-sm',
    input: 'h-9 px-3 py-1 text-base',
    shape: 'rounded-[var(--pui-radius-4xl)] border-input bg-input/30 transition-colors',
    focus: 'border-ring ring-3 ring-ring/50',
    trigger: 'h-9 rounded-[var(--pui-radius-4xl)] border-input bg-input/30 text-sm',
  },
  lyra: {
    surface: 'rounded-none shadow-md ring-1 ring-foreground/10',
    item: 'gap-2 rounded-none py-2 pr-8 pl-2 text-xs',
    input: 'h-8 px-2.5 py-1 text-xs',
    shape: 'rounded-none border-input bg-transparent transition-colors',
    focus: 'border-ring ring-1 ring-ring/50',
    trigger: 'h-8 rounded-none border-input bg-transparent text-xs',
  },
  mira: {
    surface: 'rounded-lg shadow-md ring-1 ring-foreground/10',
    item: 'min-h-7 gap-2 rounded-md px-2 py-1 text-xs leading-relaxed',
    input: 'h-7 px-2 py-0.5 text-sm',
    shape: 'rounded-md border-input bg-input/20 transition-colors',
    focus: 'border-ring ring-2 ring-ring/30',
    trigger: 'h-7 rounded-md border-input bg-input/20 text-xs leading-relaxed',
  },
  luma: {
    surface: 'rounded-[var(--pui-radius-3xl)] shadow-lg ring-1',
    item: 'gap-2.5 rounded-[var(--pui-radius-2xl)] py-2 pr-8 pl-3 text-sm font-medium',
    input: 'h-9 px-3 py-1 text-base',
    shape:
      'rounded-[var(--pui-radius-4xl)] border-transparent bg-input/50 transition-[color,box-shadow,background-color]',
    focus: 'border-ring ring-3 ring-ring/30',
    trigger: 'h-9 rounded-[var(--pui-radius-4xl)] border-transparent bg-input/50 text-sm',
  },
  sera: {
    surface: 'rounded-none shadow-md ring-1 ring-foreground/10',
    item: 'gap-2.5 rounded-none py-2 pr-8 pl-3 text-sm',
    input: 'h-10 px-0 py-1 text-base',
    shape:
      'rounded-none border-transparent border-b-input bg-transparent transition-[color,border-color]',
    focus: 'border-b-ring',
    trigger: 'h-10 rounded-none border-transparent border-b-input bg-transparent text-xs',
  },
  rhea: {
    surface: 'rounded-[var(--pui-radius-2xl)] shadow-lg ring-1',
    item: 'gap-2 min-h-7 rounded-[var(--pui-radius-xl)] py-1.5 pr-8 pl-2 text-sm',
    input: 'h-8 px-2.5 py-1 text-base',
    shape:
      'rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 transition-[color,box-shadow]',
    focus: 'border-ring ring-3 ring-ring/30',
    trigger: 'h-8 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 text-sm',
  },
  'new-york-v4': {
    surface: 'rounded-md shadow-md ring-1 ring-foreground/10',
    item: 'gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm',
    input: 'h-9 px-3 py-1 text-base',
    shape: 'rounded-md border-input bg-transparent shadow-xs transition-[color,box-shadow]',
    focus: 'border-ring ring-3 ring-ring/50',
    trigger: 'h-9 rounded-md border-input bg-transparent shadow-xs text-sm',
  },
} as const;
