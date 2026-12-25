import { tw, type Definition } from '@proto.ui/core/authoring';
import type { CarouselNavigationHookResult } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { CAROUSEL_CONTEXT } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { duostrapButtonPressed } from '../button/paint';

export function setupDuostrapCarouselNavigation04(
  def: Definition,
  state: CarouselNavigationHookResult,
  side: 'previous' | 'next'
): void {
  const context = def.context.consumeOptional(CAROUSEL_CONTEXT);
  const axis = def.derive<string>('duostrapCarouselAxis04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.orientation : 'horizontal';
  });
  const direction = def.derive<string>('duostrapCarouselDirection04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.direction : 'ltr';
  });
  def.rule({
    when: () => true,
    style: tw(
      'absolute z-10 inline-flex items-center justify-center w-[40px] h-[40px] p-0 text-[60px] font-[100] leading-[30px] text-primary-foreground text-center bg-[#222] border-[3px] border-white rounded-[23px] no-underline select-none cursor-pointer opacity-50'
    ),
  });
  def.rule({
    when: (read) => read.get(axis) === 'horizontal' && read.get(direction) === 'ltr',
    style:
      side === 'previous'
        ? tw('top-[40%] left-[15px] mt-[-20px]')
        : tw('top-[40%] right-[15px] mt-[-20px]'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'horizontal' && read.get(direction) === 'rtl',
    style:
      side === 'previous'
        ? tw('top-[40%] right-[15px] mt-[-20px]')
        : tw('top-[40%] left-[15px] mt-[-20px]'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'vertical',
    style:
      side === 'previous'
        ? tw('top-[15px] left-1/2 -translate-x-1/2')
        : tw('bottom-[15px] left-1/2 -translate-x-1/2'),
  });
  def.rule({
    when: (read) =>
      !read.get(state.disabled) && (read.get(state.hovered) || read.get(state.focused)),
    style: tw('opacity-90'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw('outline-none ring-2 ring-ring forced-colors-focus-outline'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('pointer-events-none cursor-default border-border text-muted-foreground'),
  });
  def.rule({
    when: (read) => read.get(state.pressed) && !read.get(state.disabled),
    style: tw(duostrapButtonPressed),
  });
}
