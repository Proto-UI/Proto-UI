import { tw, type Definition } from '@proto.ui/core/authoring';
import type { CalendarNavigationHookResult } from '@proto.ui/prototypes-base/calendar/previous/proto';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';

export function setupLiquidGlassCalendarNavigation04(
  def: Definition,
  state: CalendarNavigationHookResult
): void {
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/70 p-0 text-sm font-medium select-none cursor-pointer shadow-xs transition-all'
    ),
  });
  def.rule({
    when: (read) =>
      !read.get(state.disabled) && !read.get(state.hovered) && !read.get(state.pressed),
    style: tw('bg-background text-primary-ink'),
  });
  def.rule({
    when: (read) =>
      read.get(state.hovered) && !read.get(state.pressed) && !read.get(state.disabled),
    style: tw('bg-muted text-primary-ink shadow-sm'),
  });
  def.rule({
    when: (read) =>
      read.get(state.hovered) &&
      !read.get(state.pressed) &&
      !read.get(state.focusVisible) &&
      !read.get(state.disabled),
    style: tw('ring-1 ring-inset ring-border'),
  });
  def.rule({
    when: (read) => read.get(state.pressed) && !read.get(state.disabled),
    style: tw('bg-primary/15 text-primary-ink shadow-none'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible),
    style: tw(COMMAND_FOCUS),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw(`${COMMAND_DISABLED} bg-muted/60 text-muted-foreground/50 border-border/50`),
  });
}
