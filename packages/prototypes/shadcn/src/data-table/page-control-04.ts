import { tw, type Definition, type StyleTokens } from '@proto.ui/core/authoring';
import type { DataTablePageControlHookResult } from '@proto.ui/prototypes-base/data-table/previous/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const ACTION_PROFILE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('rounded-md border border-transparent bg-clip-padding text-sm font-medium'),
  nova: tw('rounded-lg border border-transparent bg-clip-padding text-sm font-medium'),
  maia: tw(
    'rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium'
  ),
  lyra: tw('rounded-none border border-transparent bg-clip-padding text-xs font-medium'),
  mira: tw(
    'rounded-md border border-transparent bg-clip-padding text-xs leading-relaxed font-medium'
  ),
  luma: tw(
    'rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium'
  ),
  sera: tw(
    'rounded-none border border-transparent bg-clip-padding text-xs font-semibold uppercase tracking-widest'
  ),
  rhea: tw(
    'rounded-[var(--pui-radius-2xl)] border border-transparent bg-clip-padding text-sm font-medium'
  ),
  'new-york-v4': tw('rounded-md text-sm font-medium'),
};

const ACTION_SIZE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('h-9 gap-1.5 px-2.5'),
  nova: tw('h-8 gap-1.5 px-2.5'),
  maia: tw('h-9 gap-1.5 px-3'),
  lyra: tw('h-8 gap-1.5 px-2.5'),
  mira: tw('h-7 gap-1 px-2'),
  luma: tw('h-9 gap-1.5 px-3'),
  sera: tw('h-10 gap-1.5 px-6'),
  rhea: tw('h-8 gap-1.5 px-3'),
  'new-york-v4': tw('h-9 gap-2 px-4 py-2'),
};

const ACTION_FOCUS: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('border-ring ring-3 ring-ring/50'),
  nova: tw('border-ring ring-3 ring-ring/50'),
  maia: tw('border-ring ring-3 ring-ring/50'),
  lyra: tw('border-ring ring-1 ring-ring/50'),
  mira: tw('border-ring ring-2 ring-ring/30'),
  luma: tw('border-ring ring-3 ring-ring/30'),
  sera: tw('border-ring ring-2 ring-ring/30'),
  rhea: tw('border-ring ring-3 ring-ring/30'),
  'new-york-v4': tw('border-ring ring-3 ring-ring/50'),
};

const OUTLINE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('border border-border bg-background shadow-xs'),
  nova: tw('border border-border bg-background'),
  maia: tw('border border-border bg-input/30'),
  lyra: tw('border border-border bg-background'),
  mira: tw('border border-border bg-transparent'),
  luma: tw('border border-border bg-background'),
  sera: tw('border border-border bg-transparent'),
  rhea: tw('border border-border bg-background'),
  'new-york-v4': tw('border border-border bg-background shadow-xs'),
};

const OUTLINE_DARK: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('bg-input/30 border-input'),
  nova: tw('bg-input/30 border-input'),
  maia: tw('bg-input/30'),
  lyra: tw('bg-input/30 border-input'),
  mira: tw('bg-input/30'),
  luma: tw('bg-transparent'),
  sera: tw('bg-transparent'),
  rhea: tw('bg-transparent'),
  'new-york-v4': tw('bg-input/30 border-input'),
};

const OUTLINE_HOVER: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('bg-muted text-foreground'),
  nova: tw('bg-muted text-foreground'),
  maia: tw('bg-input/50 text-foreground'),
  lyra: tw('bg-muted text-foreground'),
  mira: tw('bg-input/50 text-foreground'),
  luma: tw('bg-muted text-foreground'),
  sera: tw('bg-muted text-foreground'),
  rhea: tw('bg-muted text-foreground'),
  'new-york-v4': tw('bg-accent text-accent-foreground'),
};

const OUTLINE_HOVER_DARK: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('bg-input/50'),
  nova: tw('bg-input/50'),
  maia: tw('bg-input/50'),
  lyra: tw('bg-input/50'),
  mira: tw('bg-input/50'),
  luma: tw('bg-input/30'),
  sera: tw('bg-input/30'),
  rhea: tw('bg-input/30'),
  'new-york-v4': tw('bg-input/50'),
};

export function setupShadcnDataTablePageControl04(
  def: Definition,
  state: DataTablePageControlHookResult
): void {
  const style = setupShadcnStyleSelection04(def, 'nova');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const reducedMotion = def.meta.preference('preference.reducedMotion');

  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none cursor-pointer text-foreground'
    ),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) === 'reduce',
    style: tw('transition-none'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === profile,
      style: ACTION_PROFILE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile,
      style: ACTION_SIZE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile,
      style: OUTLINE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(colorScheme) === 'dark',
      style: OUTLINE_DARK[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile && read.get(state.hovered) && !read.get(state.disabled),
      style: OUTLINE_HOVER[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(state.hovered) &&
        !read.get(state.disabled) &&
        read.get(colorScheme) === 'dark',
      style: OUTLINE_HOVER_DARK[profile],
    });
    if (profile !== 'new-york-v4') {
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(state.pressed) &&
          !read.get(state.disabled) &&
          read.get(reducedMotion) !== 'reduce',
        style: tw('translate-y-px'),
      });
    }
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.focusVisible),
      style: ACTION_FOCUS[profile],
    });
  }
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('pointer-events-none opacity-50'),
  });
  def.rule({
    when: (read) => !read.get(state.disabled),
    style: tw('cursor-pointer'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('cursor-default'),
  });
}
