import { tw, type Definition, type StyleTokens } from '@proto.ui/core/authoring';
import type { CalendarNavigationHookResult } from '@proto.ui/prototypes-base/calendar/previous/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const NAV_CELL_SIZE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('h-8 w-8'),
  nova: tw('h-7 w-7'),
  maia: tw('h-8 w-8'),
  lyra: tw('h-7 w-7'),
  mira: tw('h-6 w-6'),
  luma: tw('h-8 w-8'),
  sera: tw('h-8 w-8'),
  rhea: tw('h-8 w-8'),
  'new-york-v4': tw('h-8 w-8'),
};

export const NAV_PROFILE: Record<ShadcnStyleId, StyleTokens> = {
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

export const NAV_OUTLINE: Record<ShadcnStyleId, StyleTokens> = {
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

export const NAV_OUTLINE_DARK: Record<ShadcnStyleId, StyleTokens> = {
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

const NAV_GHOST_HOVER: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('bg-muted text-foreground'),
  nova: tw('bg-muted text-foreground'),
  maia: tw('bg-muted text-foreground'),
  lyra: tw('bg-muted text-foreground'),
  mira: tw('bg-muted text-foreground'),
  luma: tw('bg-muted text-foreground'),
  sera: tw('bg-muted text-foreground'),
  rhea: tw('bg-muted text-foreground'),
  'new-york-v4': tw('bg-accent text-accent-foreground'),
};

export const NAV_OUTLINE_HOVER: Record<ShadcnStyleId, StyleTokens> = {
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

const NAV_GHOST_HOVER_DARK: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('bg-muted/50'),
  nova: tw('bg-muted/50'),
  maia: tw('bg-muted/50'),
  lyra: tw('bg-muted/50'),
  mira: tw('bg-muted/50'),
  luma: tw('bg-muted/50'),
  sera: tw('bg-muted/50'),
  rhea: tw('bg-muted/50'),
  'new-york-v4': tw('bg-accent/50'),
};

export const NAV_OUTLINE_HOVER_DARK: Record<ShadcnStyleId, StyleTokens> = {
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

const NAV_FOCUS: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline'),
  nova: tw('relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline'),
  maia: tw('relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline'),
  lyra: tw('relative z-10 border-ring ring-1 ring-ring/50 forced-colors-focus-outline'),
  mira: tw('relative z-10 border-ring ring-2 ring-ring/30 forced-colors-focus-outline'),
  luma: tw('relative z-10 border-ring ring-3 ring-ring/30 forced-colors-focus-outline'),
  sera: tw('relative z-10 border-ring ring-2 ring-ring/30 forced-colors-focus-outline'),
  rhea: tw('relative z-10 border-ring ring-3 ring-ring/30 forced-colors-focus-outline'),
  'new-york-v4': tw('relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline'),
};

const BUTTON_VARIANT_OPTIONS = ['ghost', 'outline'] as const;

export function setupShadcnCalendarNavigation04(
  def: Definition,
  state: CalendarNavigationHookResult
): void {
  const props = def.props.define({
    buttonVariant: {
      type: 'enum',
      options: BUTTON_VARIANT_OPTIONS,
      default: 'ghost',
      empty: 'fallback',
    },
  });
  const style = setupShadcnStyleSelection04(def, 'nova');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const reducedMotion = def.meta.preference('preference.reducedMotion');

  def.rule({
    when: () => true,
    style: tw(
      'inline-flex shrink-0 items-center justify-center p-0 whitespace-nowrap transition-all outline-none select-none cursor-pointer text-foreground'
    ),
  });
  def.rule({
    when: (read) =>
      read.get(props.buttonVariant) === 'ghost' &&
      (read.get(state.disabled) || !read.get(state.hovered)),
    style: tw('bg-transparent'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === profile,
      style: NAV_PROFILE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile,
      style: NAV_CELL_SIZE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.buttonVariant) === 'outline',
      style: NAV_OUTLINE[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(props.buttonVariant) === 'outline' &&
        read.get(colorScheme) === 'dark',
      style: NAV_OUTLINE_DARK[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(state.hovered) &&
        !read.get(state.disabled) &&
        read.get(props.buttonVariant) === 'ghost',
      style: NAV_GHOST_HOVER[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(state.hovered) &&
        !read.get(state.disabled) &&
        read.get(props.buttonVariant) === 'outline',
      style: NAV_OUTLINE_HOVER[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(state.hovered) &&
        !read.get(state.disabled) &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.buttonVariant) === 'ghost',
      style: NAV_GHOST_HOVER_DARK[profile],
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(state.hovered) &&
        !read.get(state.disabled) &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.buttonVariant) === 'outline',
      style: NAV_OUTLINE_HOVER_DARK[profile],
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
      style: NAV_FOCUS[profile],
    });
  }
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('pointer-events-none opacity-50'),
  });
}
