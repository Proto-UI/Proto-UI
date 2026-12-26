/** shadcn-ui/ui@3d98900e: styles/style-*.css .cn-input; New York ui/input.tsx. */
export const INPUT_SURFACE = {
  vega: 'h-9 rounded-md border-input bg-transparent px-2.5 py-1 text-base shadow-xs transition-[color,box-shadow]',
  nova: 'h-8 rounded-lg border-input bg-transparent px-2.5 py-1 text-base transition-colors',
  maia: 'h-9 rounded-[var(--pui-radius-4xl)] border-input bg-input/30 px-3 py-1 text-base transition-colors',
  lyra: 'h-8 rounded-none border-input bg-transparent px-2.5 py-1 text-xs transition-colors',
  mira: 'h-7 rounded-md border-input bg-input/20 px-2 py-0.5 text-sm transition-colors',
  luma: 'h-9 rounded-[var(--pui-radius-3xl)] border-transparent bg-input/50 px-3 py-1 text-base transition-[color,box-shadow,background-color]',
  sera: 'h-10 rounded-none border-transparent border-b-input bg-transparent px-0 py-1 text-base transition-[color,border-color]',
  rhea: 'h-8 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 px-2.5 py-1 text-base transition-[color,box-shadow] duration-200',
  'new-york-v4':
    'h-9 rounded-md border-input bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow]',
} as const;
export const INPUT_FOCUS = {
  vega: 'border-ring ring-ring/50 ring-3',
  nova: 'border-ring ring-ring/50 ring-3',
  maia: 'border-ring ring-ring/50 ring-3',
  lyra: 'border-ring ring-ring/50 ring-1',
  mira: 'border-ring ring-ring/30 ring-2',
  luma: 'border-ring ring-ring/30 ring-3',
  sera: 'border-b-ring',
  rhea: 'border-ring ring-ring/30 ring-3',
  'new-york-v4': 'border-ring ring-ring/50 ring-3',
} as const;
export const INPUT_INVALID = {
  vega: 'border-destructive ring-destructive/20 ring-3',
  nova: 'border-destructive ring-destructive/20 ring-3',
  maia: 'border-destructive ring-destructive/20 ring-3',
  lyra: 'border-destructive ring-destructive/20 ring-1',
  mira: 'border-destructive ring-destructive/20 ring-2',
  luma: 'border-destructive ring-destructive/20 ring-3',
  sera: 'border-b-destructive',
  rhea: 'border-destructive ring-destructive/20 ring-3',
  'new-york-v4': 'border-destructive ring-destructive/20',
} as const;
