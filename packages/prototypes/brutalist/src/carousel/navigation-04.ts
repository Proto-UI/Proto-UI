import { tw, type Definition } from '@proto.ui/core/authoring';
import type { CarouselNavigationHookResult } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { CAROUSEL_CONTEXT } from '@proto.ui/prototypes-base/carousel/previous/proto';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';

export function setupBrutalistCarouselNavigation04(
  def: Definition,
  states: CarouselNavigationHookResult,
  side: 'previous' | 'next'
): void {
  const context = def.context.consumeOptional(CAROUSEL_CONTEXT);
  const axis = def.derive<string>('brutalistCarouselAxis04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.orientation : 'horizontal';
  });
  const direction = def.derive<string>('brutalistCarouselDirection04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.direction : 'ltr';
  });
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  // neobrutalism.dev / design-contract.mdx: raised 2px black-bordered control
  // with 4px 4px zero-blur hard shadow that snaps (+4px, +4px) into its shadow on press.
  def.rule({
    when: () => true,
    style: tw(
      'absolute inline-flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-black bg-secondary-background text-foreground shadow-[4px_4px_0_0_#000] font-sans font-medium text-sm select-none cursor-pointer'
    ),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) === 'no-preference',
    style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) !== 'no-preference',
    style: tw('transition-none'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'horizontal' && read.get(direction) === 'ltr',
    style:
      side === 'previous'
        ? tw('top-0 bottom-0 left-[-3rem] my-auto')
        : tw('top-0 bottom-0 right-[-3rem] my-auto'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'horizontal' && read.get(direction) === 'rtl',
    style:
      side === 'previous'
        ? tw('top-0 bottom-0 right-[-3rem] my-auto')
        : tw('top-0 bottom-0 left-[-3rem] my-auto'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'vertical',
    style:
      side === 'previous'
        ? tw('left-0 right-0 top-[-3rem] mx-auto')
        : tw('left-0 right-0 bottom-[-3rem] mx-auto'),
  });
  def.rule({
    when: (read) => read.get(states.focusVisible),
    style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
  });
  def.rule({
    when: (read) => read.get(states.disabled),
    style: tw(`${BRUTALIST_DISABLED_TOKENS} cursor-default shadow-none`),
  });
  def.rule({
    when: (read) => read.get(states.pressed) && !read.get(states.disabled),
    style: tw(`${BRUTALIST_PRESS_TOKENS} hit-envelope-translate-1`),
  });
}
