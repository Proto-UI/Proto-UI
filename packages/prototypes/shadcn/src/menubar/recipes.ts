/** .cn-menubar and .cn-menubar-trigger, retained 3d98900 style-*.css;
 * independent new-york-v4/ui/menubar.tsx at that pin. */
export const PROFILES = {
  vega: {
    root: 'h-9 gap-1 rounded-md border bg-background p-1 shadow-xs',
    trigger: 'rounded-sm px-2 py-1 text-sm',
  },
  nova: {
    root: 'h-8 gap-0.5 rounded-lg border bg-background p-[3px]',
    trigger: 'rounded-sm px-1.5 py-[2px] text-sm',
  },
  maia: {
    root: 'h-9 gap-1 rounded-[var(--pui-radius-4xl)] border bg-background p-1',
    trigger: 'rounded-[var(--pui-radius-xl)] px-2 py-0.75 text-sm',
  },
  lyra: {
    root: 'h-8 gap-0.5 rounded-none border bg-background p-1',
    trigger: 'rounded-none px-1.5 py-[0.2rem] text-xs',
  },
  mira: {
    root: 'h-9 gap-1 rounded-lg border bg-background p-1',
    trigger: 'rounded-[calc(var(--pui-radius-md)-2px)] px-2 py-[0.2125rem] text-xs leading-relaxed',
  },
  luma: {
    root: 'h-9 gap-1 rounded-[var(--pui-radius-3xl)] border bg-background p-1',
    trigger: 'rounded-[var(--pui-radius-2xl)] px-2 py-0.75 text-sm',
  },
  sera: {
    root: 'h-10 gap-1 rounded-none border bg-background p-1',
    trigger: 'rounded-none px-2 py-0.75 text-sm',
  },
  rhea: {
    root: 'h-8 gap-0.5 rounded-[var(--pui-radius-2xl)] border bg-background p-[3px]',
    trigger: 'rounded-[var(--pui-radius-2xl)] px-1.5 py-[2px] text-sm',
  },
  'new-york-v4': {
    root: 'h-9 gap-1 rounded-md border bg-background p-1 shadow-xs',
    trigger: 'rounded-sm px-2 py-1 text-sm',
  },
} as const;
