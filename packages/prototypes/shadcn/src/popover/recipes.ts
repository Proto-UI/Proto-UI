import type { ShadcnStyleId } from '../style-scope/ids';

/** shadcn-ui/ui 3d98900e9b73c45f035f8109e9d41ba6a51685e7 .cn-popover-* and
 * bases/base/ui/popover.tsx, plus independent new-york-v4/ui/popover.tsx.
 * Existing compatibility default stays Base/Nova: c2a67849be260701852b0977ba15eb5f3a0ce2a4
 * for Title/command geometry, not a retroactively renamed New York baseline.
 * MIT; see THIRD_PARTY_NOTICES.md. No new Header, Anchor, size or Button owner.
 */
export const POPOVER_PANEL = {
  vega: 'bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-4 rounded-md p-4 text-sm shadow-md ring-1 duration-100',
  nova: 'bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-2.5 rounded-lg p-2.5 text-sm shadow-md ring-1 duration-100',
  maia: 'bg-popover text-popover-foreground ring-foreground/5 flex flex-col gap-4 rounded-[var(--pui-radius-2xl)] p-4 text-sm shadow-2xl ring-1 duration-100',
  lyra: 'bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-2.5 rounded-none p-2.5 text-xs shadow-md ring-1 duration-100',
  mira: 'bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-4 rounded-lg p-2.5 text-xs shadow-md ring-1 duration-100',
  luma: 'bg-popover text-popover-foreground flex flex-col gap-4 rounded-[var(--pui-radius-3xl)] p-4 text-sm shadow-lg ring-1 duration-100',
  sera: 'bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-4 rounded-none p-4 text-sm shadow-md ring-1 duration-100',
  rhea: 'bg-popover text-popover-foreground flex flex-col gap-4 rounded-[var(--pui-radius-3xl)] p-4 text-sm shadow-lg ring-1 duration-100',
  'new-york-v4':
    'flex flex-col gap-4 rounded-md border border-border bg-popover p-4 text-sm text-popover-foreground shadow-md duration-100',
} as const satisfies Record<ShadcnStyleId, string>;

export const POPOVER_NAVIGATION_PANEL =
  'z-50 w-[var(--proto-ui-available-width)] h-[var(--proto-ui-available-height)] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto overscroll-contain rounded-none border-0 ring-0 bg-background text-foreground p-0 shadow-none outline-none duration-100';
export const POPOVER_NAVIGATION_TRANSLUCENCY = 'bg-background/90 backdrop-blur-xs';
