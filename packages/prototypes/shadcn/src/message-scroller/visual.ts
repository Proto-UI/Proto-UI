import { tw, type Definition, type StyleTokens } from '@proto.ui/core/authoring';
import type { MessageScrollerJumpHookResult } from '@proto.ui/prototypes-base/message-scroller/jump/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import type { ShadcnStyleProps } from '../style-scope/context';

export type ShadcnMessageScrollerJumpSize = 'icon' | 'pill';

export type ShadcnMessageScrollerJumpVisualProps = ShadcnStyleProps & {
  size?: ShadcnMessageScrollerJumpSize;
};

// The pinned base/ui and independent new-york-v4/ui MessageScroller Button
// uses the same family's secondary Button with icon-sm by default, plus an
// opt-in pill size for text labels and newContentCount badges. Jump is the
// Base end-direction part only.
const ICON_SIZE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('size-8 rounded-[min(var(--pui-radius-md),10px)] text-sm font-medium'),
  nova: tw('size-7 rounded-[min(var(--pui-radius-md),12px)] text-sm font-medium'),
  maia: tw('size-8 rounded-[var(--pui-radius-4xl)] text-sm font-medium'),
  lyra: tw('size-7 rounded-none text-xs font-medium'),
  mira: tw('size-6 rounded-md text-xs leading-relaxed font-medium'),
  luma: tw('size-8 rounded-[var(--pui-radius-4xl)] text-sm font-medium'),
  sera: tw('size-9 rounded-none text-xs font-semibold uppercase tracking-widest'),
  rhea: tw('size-7 rounded-[var(--pui-radius-2xl)] text-sm font-medium'),
  'new-york-v4': tw('size-8 rounded-md text-sm font-medium'),
};

const PILL_SIZE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('h-8 px-3 gap-1.5 rounded-[min(var(--pui-radius-md),10px)] text-sm font-medium'),
  nova: tw('h-7 px-2.5 gap-1.5 rounded-[min(var(--pui-radius-md),12px)] text-sm font-medium'),
  maia: tw('h-8 px-3 gap-1.5 rounded-[var(--pui-radius-4xl)] text-sm font-medium'),
  lyra: tw('h-7 px-2.5 gap-1.5 rounded-none text-xs font-medium'),
  mira: tw('h-6 px-2 gap-1 rounded-md text-xs leading-relaxed font-medium'),
  luma: tw('h-8 px-3 gap-1.5 rounded-[var(--pui-radius-4xl)] text-sm font-medium'),
  sera: tw('h-9 px-3.5 gap-1.5 rounded-none text-xs font-semibold uppercase tracking-widest'),
  rhea: tw('h-7 px-2.5 gap-1.5 rounded-[var(--pui-radius-2xl)] text-sm font-medium'),
  'new-york-v4': tw('h-8 px-3 gap-1.5 rounded-md text-sm font-medium'),
};

export function setupMessageJumpPaint04(
  def: Definition,
  state: MessageScrollerJumpHookResult
): void {
  const props = def.props.define({
    size: { type: 'enum', options: ['icon', 'pill'], default: 'icon', empty: 'fallback' },
  });
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: () => true,
    style: tw(
      'absolute bottom-4 left-1/2 -translate-x-1/2 z-10 inline-flex shrink-0 items-center justify-center border border-border bg-background bg-clip-padding text-foreground shadow-sm outline-none select-none whitespace-nowrap cursor-pointer transition-all duration-200'
    ),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.size) === 'icon',
      style: ICON_SIZE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.size) === 'pill',
      style: PILL_SIZE[profile],
    });
  }
  def.rule({
    when: (read) => read.get(style) === 'luma' && read.get(colorScheme) === 'dark',
    style: tw('ring-1 ring-foreground/10'),
  });
  def.rule({
    when: (read) => read.get(style) === 'rhea' && read.get(colorScheme) === 'dark',
    style: tw('ring-1 ring-foreground/10'),
  });
  def.rule({
    when: (read) => read.get(state.hovered) && !read.get(state.disabled),
    style: tw('bg-muted text-foreground shadow-md'),
  });
  def.rule({
    when: (read) =>
      read.get(state.hovered) && !read.get(state.disabled) && read.get(colorScheme) === 'dark',
    style: tw('bg-accent text-accent-foreground shadow-md'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) && !read.get(state.disabled) && read.get(style) === 'lyra',
    style: tw('border-ring ring-1 ring-ring/50 forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) &&
      !read.get(state.disabled) &&
      (read.get(style) === 'mira' || read.get(style) === 'sera'),
    style: tw('border-ring ring-2 ring-ring/30 forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) &&
      !read.get(state.disabled) &&
      (read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'new-york-v4'),
    style: tw('border-ring ring-3 ring-ring/50 forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) &&
      !read.get(state.disabled) &&
      (read.get(style) === 'luma' || read.get(style) === 'rhea'),
    style: tw('border-ring ring-3 ring-ring/30 forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) =>
      read.get(state.pressed) &&
      !read.get(state.disabled) &&
      read.get(style) !== 'new-york-v4' &&
      read.get(reducedMotion) !== 'reduce',
    style: tw('translate-y-px'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('opacity-50 pointer-events-none cursor-default shadow-none'),
  });
  // No opacity, pointer or tab suppression is fabricated from atEnd: the
  // upstream active fact includes scrollability plus follow policy, and Base
  // does not yet expose the required interaction/focus eligibility contract.
}
