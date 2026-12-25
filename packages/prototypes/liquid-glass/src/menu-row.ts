import { tw, type RenderFn, type WhenBuilder } from '@proto.ui/core';
import {
  defineStyledMenuItemProps,
  type StyledMenuItemDef,
  type StyledMenuItemProps,
  type StyledMenuItemStates,
} from '@proto.ui/prototypes-base/menu-primitives/styled';
import { pointerForm } from './control-profile';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';
import { renderMenuMark } from './menu-mark';
import {
  MENU_INSET,
  MENU_INSET_FINE,
  MENU_INSET_ICON,
  MENU_INSET_ICON_FINE,
  MENU_INSET_TICK,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_ROW_ACTIVE_FINE,
  MENU_ROW_FINE,
} from './overlay-surface';

/** Props and looks of a row, the same in every menu of the family. */
export function setupMenuRow(
  def: StyledMenuItemDef,
  states: StyledMenuItemStates,
  defaultInset: boolean
): RenderFn | void {
  defineStyledMenuItemProps(def, defaultInset);
  def.feedback.style.use(tw(MENU_ROW));
  pointerForm(def, MENU_ROW_FINE);
  if (states.checked) {
    // The place of the mark is part of the row, so its label always lines up.
    def.feedback.style.use(tw(MENU_INSET_TICK));
    pointerForm(def, MENU_INSET_FINE);
  } else {
    def.rule({
      when: (w) => w.prop('inset').eq(false),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET)),
    });
    def.rule({
      when: (w) => w.prop('inset').eq(true),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET_ICON)),
    });
    def.rule({
      when: (w) => w.all(w.prop('inset').eq(true), w.meta('preference.controlProfile').eq('fine')),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET_ICON_FINE)),
    });
  }
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Apple's normal red reaches only about 3.6:1 on the glass. It needs a host that
  // can say that nobody asked for more contrast; all others keep the strong red.
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('preference.contrast').eq('no-preference')
      ),
    intent: (i) => i.feedback.style.use(tw('text-destructive-glass')),
  });
  const { highlighted } = states;
  // Opening moves focus to the first row. Like Apple, a row shows its fill only under
  // the pointer, once the keyboard is in use, or while its submenu is open.
  const activeCond = (w: WhenBuilder<StyledMenuItemProps>) => {
    const pointed = w.all(w.state(states.hovered).eq(true), w.state(states.focused).eq(true));
    const held = w.state(states.pressed).eq(true);
    const keyboard = w.state(states.focusVisible).eq(true);
    return highlighted
      ? w.any(pointed, held, keyboard, w.state(highlighted).eq(true))
      : w.any(pointed, held, keyboard);
  };
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
  });
  // The fill takes contrast away, so the strong red comes back on it. That is our
  // choice for contrast; how Apple draws this row is not measured yet.
  def.rule({
    when: (w) =>
      w.all(w.prop('variant').eq('destructive'), w.state(states.disabled).eq(false), activeCond(w)),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Half the fill lets the strong red reach 4.5:1 for people who ask for contrast.
  def.rule({
    when: (w) =>
      w.all(
        w.prop('variant').eq('destructive'),
        w.state(states.disabled).eq(false),
        activeCond(w),
        w.meta('preference.contrast').eq('more')
      ),
    intent: (i) => i.feedback.style.use(tw('bg-fill/50')),
  });
  // A macOS menu has no red row, and the current row is blue.
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('preference.controlProfile').eq('fine')
      ),
    intent: (i) => i.feedback.style.use(tw('text-secondary-foreground')),
  });
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        activeCond(w),
        w.meta('preference.controlProfile').eq('fine')
      ),
    intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE_FINE)),
  });
  def.rule({
    when: (w) => w.state(states.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
  });
  def.rule({
    when: (w) => w.state(states.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('text-muted-foreground', COMMAND_DISABLED_FOCUSABLE)),
  });
  return states.checked ? renderMenuMark(def, states.checked, states.indeterminate) : undefined;
}
