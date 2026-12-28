import { tw, type Definition } from '@proto.ui/core/authoring';
import type { DataTablePageControlHookResult } from '@proto.ui/prototypes-base/data-table/previous/proto';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_CONTROL_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';

export function setupBrutalistDataTablePageControl04(
  def: Definition,
  states: DataTablePageControlHookResult
): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: () => true,
    style: tw(
      `min-w-0 max-w-full inline-flex shrink-0 min-h-9 items-center justify-center gap-2 px-3 py-2 text-sm whitespace-nowrap select-none ${BRUTALIST_CONTROL_TOKENS}`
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
    when: (read) => !read.get(states.disabled),
    style: tw('cursor-pointer'),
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
    style: tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
  });
}
