import {
  tw,
  type Definition,
  type StyleTokens,
} from '@proto.ui/core/authoring';
import type { CarouselNavigationHookResult } from '@proto.ui/prototypes-base/carousel/previous/proto';
import type { DefHandle, RunHandle } from '@proto.ui/core';
import type { ContextKey, JsonObject } from '@proto.ui/types';
import { CAROUSEL_CONTEXT } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import type { ShadcnStyleProps } from '../style-scope/context';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

type LegacyCarouselOwnerContext = JsonObject & { orientation: string; direction: string };
const LEGACY_CAROUSEL_CONTEXT = CAROUSEL_CONTEXT as unknown as ContextKey<LegacyCarouselOwnerContext>;

export type ShadcnCarouselNavigationVariant = 'outline' | 'default' | 'secondary' | 'ghost';
export type ShadcnCarouselNavigationSize = 'icon-sm' | 'icon' | 'sm' | 'default';

export type ShadcnCarouselNavigationProps = ShadcnStyleProps & {
  variant?: ShadcnCarouselNavigationVariant;
  size?: ShadcnCarouselNavigationSize;
};

export function setupCarouselAxis<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  const axis = def.state.string('shadcnCarouselAxis', 'horizontal');
  const sync = (run: RunHandle<Props>) =>
    axis.set(run.context.read(LEGACY_CAROUSEL_CONTEXT).orientation, 'carousel owner axis');
  def.context.subscribe(LEGACY_CAROUSEL_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  return axis;
}

// Explicit .cn-carousel-{previous,next} and Button outline/icon-sm recipes
// at shadcn-ui/ui@3d98900e. The independent New York control fixes size-8.
const SIZE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('size-8 rounded-full text-sm font-medium'),
  nova: tw('size-7 rounded-full text-sm font-medium'),
  maia: tw('size-8 rounded-full text-sm font-medium'),
  lyra: tw('size-7 rounded-none text-xs font-medium'),
  mira: tw('size-6 rounded-full text-xs leading-relaxed font-medium'),
  luma: tw('size-8 rounded-full text-sm font-medium'),
  sera: tw('size-9 rounded-none text-xs font-semibold uppercase tracking-widest'),
  rhea: tw('size-7 rounded-[var(--pui-radius-2xl)] text-sm font-medium'),
  'new-york-v4': tw('size-8 rounded-full text-sm font-medium'),
};

const ICON_SIZE: Record<ShadcnStyleId, StyleTokens> = {
  vega: tw('size-9 rounded-full text-sm font-medium'),
  nova: tw('size-8 rounded-full text-sm font-medium'),
  maia: tw('size-9 rounded-full text-sm font-medium'),
  lyra: tw('size-8 rounded-none text-xs font-medium'),
  mira: tw('size-7 rounded-full text-xs leading-relaxed font-medium'),
  luma: tw('size-9 rounded-full text-sm font-medium'),
  sera: tw('size-10 rounded-none text-xs font-semibold uppercase tracking-widest'),
  rhea: tw('size-8 rounded-[var(--pui-radius-2xl)] text-sm font-medium'),
  'new-york-v4': tw('size-9 rounded-full text-sm font-medium'),
};

function setupCarouselAxisDirection04(def: Definition) {
  const context = def.context.consumeOptional(CAROUSEL_CONTEXT);
  const axis = def.derive<string>('shadcnCarouselAxis04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.orientation : 'horizontal';
  });
  const direction = def.derive<string>('shadcnCarouselDirection04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.direction : 'ltr';
  });
  return { axis, direction };
}

export function setupCarouselNavigationPaint04(
  def: Definition,
  state: CarouselNavigationHookResult,
  side: 'previous' | 'next'
): void {
  const props = def.props.define({
    variant: {
      type: 'enum',
      options: ['outline', 'default', 'secondary', 'ghost'],
      default: 'outline',
      empty: 'fallback',
    },
    size: {
      type: 'enum',
      options: ['icon-sm', 'icon', 'sm', 'default'],
      default: 'icon-sm',
      empty: 'fallback',
    },
  });
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const { axis, direction } = setupCarouselAxisDirection04(def);

  def.rule({
    when: () => true,
    style: tw(
      'absolute inline-flex shrink-0 items-center justify-center border border-border bg-clip-padding text-foreground outline-none select-none cursor-pointer transition-all'
    ),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.size) === 'icon-sm',
      style: SIZE[profile],
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.size) === 'icon',
      style: ICON_SIZE[profile],
    });
  }
  def.rule({
    when: (read) => read.get(props.size) === 'sm',
    style: tw('h-8 px-2.5 rounded-md text-xs font-medium'),
  });
  def.rule({
    when: (read) => read.get(props.size) === 'default',
    style: tw('h-9 px-3 rounded-md text-sm font-medium'),
  });
  def.rule({
    when: (read) =>
      read.get(axis) === 'horizontal' &&
      read.get(direction) === 'ltr' &&
      read.get(style) === 'new-york-v4',
    style:
      side === 'previous'
        ? tw('top-1/2 left-[-3rem] -translate-y-1/2')
        : tw('top-1/2 right-[-3rem] -translate-y-1/2'),
  });
  def.rule({
    when: (read) =>
      read.get(axis) === 'horizontal' &&
      read.get(direction) === 'rtl' &&
      read.get(style) === 'new-york-v4',
    style:
      side === 'previous'
        ? tw('top-1/2 right-[-3rem] -translate-y-1/2')
        : tw('top-1/2 left-[-3rem] -translate-y-1/2'),
  });
  def.rule({
    when: (read) =>
      read.get(axis) === 'horizontal' &&
      read.get(direction) === 'ltr' &&
      read.get(style) !== 'new-york-v4',
    style:
      side === 'previous'
        ? tw('top-0 bottom-0 left-[-3rem] my-auto')
        : tw('top-0 bottom-0 right-[-3rem] my-auto'),
  });
  def.rule({
    when: (read) =>
      read.get(axis) === 'horizontal' &&
      read.get(direction) === 'rtl' &&
      read.get(style) !== 'new-york-v4',
    style:
      side === 'previous'
        ? tw('top-0 bottom-0 right-[-3rem] my-auto')
        : tw('top-0 bottom-0 left-[-3rem] my-auto'),
  });
  def.rule({
    when: (read) => read.get(style) !== 'new-york-v4',
    style: tw('touch-manipulation'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'vertical',
    style:
      side === 'previous'
        ? tw('top-[-3rem] left-1/2 -translate-x-1/2')
        : tw('bottom-[-3rem] left-1/2 -translate-x-1/2'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      (read.get(style) === 'vega' || read.get(style) === 'nova' || read.get(style) === 'lyra' || read.get(style) === 'luma' || read.get(style) === 'rhea' || read.get(style) === 'new-york-v4'),
    style: tw('bg-background'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'outline' && read.get(style) === 'maia',
    style: tw('bg-input/30'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      (read.get(style) === 'mira' || read.get(style) === 'sera'),
    style: tw('bg-transparent'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'outline' && read.get(style) === 'vega',
    style: tw('shadow-xs'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'default',
    style: tw('border-transparent bg-primary text-primary-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'default' &&
      read.get(state.hovered) &&
      !read.get(state.disabled),
    style: tw('bg-primary/90'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'secondary',
    style: tw('border-transparent bg-secondary text-secondary-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'secondary' &&
      read.get(state.hovered) &&
      !read.get(state.disabled),
    style: tw('bg-secondary/80'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'ghost',
    style: tw('border-transparent bg-transparent text-foreground shadow-none'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'ghost' &&
      read.get(state.hovered) &&
      !read.get(state.disabled),
    style: tw('bg-accent text-accent-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      !(read.get(style) === 'maia' || read.get(style) === 'mira' || read.get(style) === 'new-york-v4'),
    style: tw('bg-muted text-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      (read.get(style) === 'maia' || read.get(style) === 'mira'),
    style: tw('bg-input/50 text-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      read.get(style) === 'new-york-v4',
    style: tw('bg-accent text-accent-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(colorScheme) === 'dark' &&
      (read.get(style) === 'vega' || read.get(style) === 'nova' || read.get(style) === 'lyra' || read.get(style) === 'new-york-v4'),
    style: tw('border-input bg-input/30'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(colorScheme) === 'dark' &&
      read.get(style) === 'mira',
    style: tw('bg-input/30'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(colorScheme) === 'dark' &&
      (read.get(style) === 'luma' || read.get(style) === 'rhea'),
    style: tw('bg-transparent'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      (read.get(style) === 'vega' || read.get(style) === 'nova' || read.get(style) === 'lyra' || read.get(style) === 'mira' || read.get(style) === 'new-york-v4'),
    style: tw('bg-input/50'),
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'outline' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      (read.get(style) === 'luma' || read.get(style) === 'rhea' || read.get(style) === 'sera'),
    style: tw('bg-input/30'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) &&
      !read.get(state.disabled) &&
      read.get(style) === 'lyra',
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
      (read.get(style) === 'vega' || read.get(style) === 'nova' || read.get(style) === 'maia' || read.get(style) === 'new-york-v4'),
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
      read.get(style) !== 'new-york-v4',
    style: tw('translate-y-px'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('opacity-50 pointer-events-none'),
  });
}
