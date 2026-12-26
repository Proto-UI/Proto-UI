import { tw, type Definition } from '@proto.ui/core/authoring';
import type { CalendarNavigationHookResult } from '@proto.ui/prototypes-base/calendar/previous/proto';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
} from '../style';

export function setupBrutalistCalendarNavigation04(
  def: Definition,
  state: CalendarNavigationHookResult
): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-base border-2 border-border p-0 text-sm font-sans font-medium select-none cursor-pointer'
    ),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) === 'no-preference',
    style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
  });
  def.rule({
    when: (read) =>
      read.get(state.disabled) || (!read.get(state.hovered) && !read.get(state.pressed)),
    style: tw('bg-secondary-background text-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(state.hovered) && !read.get(state.pressed) && !read.get(state.disabled),
    style: tw('bg-main text-main-foreground'),
  });
  def.rule({
    when: (read) => read.get(state.pressed) && !read.get(state.disabled),
    style: tw('bg-main text-main-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(state.pressed) && !read.get(state.disabled) && read.get(reducedMotion) !== 'reduce',
    style: tw('translate-y-px'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw(`${BRUTALIST_DISABLED_TOKENS} cursor-default`),
  });
}
