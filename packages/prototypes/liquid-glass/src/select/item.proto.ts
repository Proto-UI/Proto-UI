import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import { bindBaseFact } from './authoring-facts';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';
import {
  MENU_INK_FAINT_FINE,
  MENU_INK_FINE,
  MENU_INSET_TICK,
  MENU_INSET_TICK_FINE,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_ROW_ACTIVE_FINE,
  MENU_ROW_ACTIVE_FINE_STRONG,
  MENU_ROW_FINE,
} from '../overlay-surface';

const TICK = 'm2.7 8.5 3.5 4 5.9-9';

/** A row of the menu, in a list whose rows all have a place for the tick. */
export default definePrototype({
  name: 'liquid-glass-select-item',
  setup(def) {
    const state = asSelectItem().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-item] Required Base state handles are missing.');
    const disabled = def.state.define('disabled', { initialize: () => state.disabled.get() });
    bindBaseFact(def, 'disabled', disabled, state.disabled);
    const focused = def.state.define('active', { initialize: () => state.active.get() });
    bindBaseFact(def, 'focused', focused, state.active);
    const hovered = def.state.define('hovered', { initialize: () => state.hovered.get() });
    bindBaseFact(def, 'hovered', hovered, state.hovered);
    const pressed = def.state.define('pressed', { initialize: () => state.pressed.get() });
    bindBaseFact(def, 'pressed', pressed, state.pressed);
    const selected = def.state.define('selected', { initialize: () => state.selected.get() });
    bindBaseFact(def, 'selected', selected, state.selected, true);
    const focusVisible = def.state.define('focusVisible', {
      initialize: () => state.focusVisible.get(),
    });
    bindBaseFact(def, 'focusVisible', focusVisible, state.focusVisible);
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    def.rule({ when: () => true, style: tw(MENU_ROW, MENU_INSET_TICK) });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(MENU_ROW_FINE, MENU_INSET_TICK_FINE),
    });
    // Opening moves focus to the first row. Like Apple, a row shows its fill only
    // under the pointer or once the keyboard is in use. The list of a macOS pop-up
    // button opens with its current row marked.
    def.rule({
      when: (read) =>
        !read.get(disabled) &&
        ((read.get(hovered) && read.get(focused)) ||
          read.get(pressed) ||
          read.get(focusVisible) ||
          (read.get(profile) === 'fine' && read.get(focused))),
      style: tw(MENU_ROW_ACTIVE),
    });
    // Apple's faint inks and its blue reach only 2:1 to 3:1. A page that asks for
    // contrast, or a host that cannot tell, keeps the strong ones.
    def.rule({
      when: (read) => read.get(profile) === 'fine' && read.get(contrast) === 'no-preference',
      style: tw(MENU_INK_FINE),
    });
    def.rule({
      when: (read) =>
        read.get(profile) === 'fine' &&
        !read.get(disabled) &&
        ((read.get(hovered) && read.get(focused)) ||
          read.get(pressed) ||
          read.get(focusVisible) ||
          (read.get(profile) === 'fine' && read.get(focused))),
      style: tw(MENU_ROW_ACTIVE_FINE_STRONG),
    });
    def.rule({
      when: (read) =>
        read.get(profile) === 'fine' &&
        read.get(contrast) === 'no-preference' &&
        !read.get(disabled) &&
        ((read.get(hovered) && read.get(focused)) ||
          read.get(pressed) ||
          read.get(focusVisible) ||
          (read.get(profile) === 'fine' && read.get(focused))),
      style: tw(MENU_ROW_ACTIVE_FINE),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({ when: (read) => read.get(disabled), style: tw(COMMAND_DISABLED) });
    // Only one of the two inks: a rule on a single state would win over the other.
    def.rule({
      when: (read) =>
        read.get(disabled) &&
        !(read.get(profile) === 'fine' && read.get(contrast) === 'no-preference'),
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(profile) === 'fine' &&
        read.get(contrast) === 'no-preference' &&
        read.get(disabled),
      style: tw(MENU_INK_FAINT_FINE),
    });
    return (r) =>
      r.el('div', {}, [
        r.el(
          'span',
          { style: tw('pointer-events-none absolute left-[2px] flex size-4 items-center') },
          [
            r.get(selected)
              ? r.svg.root(
                  {
                    viewBox: '0 0 16 16',
                    'aria-hidden': 'true',
                    width: 16,
                    height: 16,
                    fill: 'none',
                    stroke: 'currentColor',
                    strokeWidth: 1.7,
                    strokeLinecap: 'round',
                    strokeLinejoin: 'round',
                  },
                  r.svg.path({ d: TICK })
                )
              : null,
          ]
        ),
        r.slot(),
      ]);
  },
}) as Prototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>;
