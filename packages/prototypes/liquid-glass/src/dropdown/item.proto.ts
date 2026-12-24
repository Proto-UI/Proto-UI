import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from '../interactive-surface';
import {
  asDropdownItem,
  type DropdownItemProps as BaseDropdownItemProps,
  type DropdownItemExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { MENU_INSET, MENU_INSET_MARK, MENU_ROW, MENU_ROW_ACTIVE } from '../overlay-surface';

export interface DropdownItemProps extends BaseDropdownItemProps {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}

export default definePrototype<DropdownItemProps, DropdownItemExposes>({
  name: 'liquid-glass-dropdown-item',
  modules: asDropdownItem.modules,
  setup(def) {
    def.props.define({
      inset: { type: 'boolean', empty: 'fallback' },
      variant: { type: 'enum', empty: 'fallback', options: ['default', 'destructive'] },
    });
    def.props.setDefaults({ inset: false, variant: 'default' });
    const behavior = asDropdownItem();
    const state = behavior.stateHandles;
    if (!state) throw new Error('Dropdown Item capture missing');
    def.feedback.style.use(tw(MENU_ROW));
    def.rule({
      when: (w) => w.prop('inset').eq(false),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET)),
    });
    def.rule({
      when: (w) => w.prop('inset').eq(true),
      intent: (i) => i.feedback.style.use(tw(MENU_INSET_MARK)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.disabled).eq(false), w.prop('variant').eq('destructive')),
      intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
    });
    // Apple's normal red reaches only about 3.7:1 on the glass. It needs a host that
    // can say that nobody asked for more contrast; all others keep the strong red.
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.prop('variant').eq('destructive'),
          w.meta('preference.contrast').eq('no-preference')
        ),
      intent: (i) => i.feedback.style.use(tw('text-destructive-glass')),
    });
    // Opening moves focus to the first row. Like Apple, a row shows its fill only
    // under the pointer or once the keyboard is in use.
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          // The pointer hands focus on, so a row left by the keyboard loses its fill.
          w.any(
            w.all(w.state(state.hovered).eq(true), w.state(state.focused).eq(true)),
            w.state(state.pressed).eq(true),
            w.state(state.focusVisible).eq(true)
          )
        ),
      intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
    });
    // The fill takes contrast away, so the strong red comes back on it. That is our
    // choice for contrast; how Apple draws this row is not measured yet.
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('destructive'),
          w.state(state.disabled).eq(false),
          w.any(
            w.all(w.state(state.hovered).eq(true), w.state(state.focused).eq(true)),
            w.state(state.pressed).eq(true),
            w.state(state.focusVisible).eq(true)
          )
        ),
      intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
    });
    // Half the fill lets the strong red reach 4.5:1 for people who ask for contrast.
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('destructive'),
          w.state(state.disabled).eq(false),
          w.any(
            w.all(w.state(state.hovered).eq(true), w.state(state.focused).eq(true)),
            w.state(state.pressed).eq(true),
            w.state(state.focusVisible).eq(true)
          ),
          w.meta('preference.contrast').eq('more')
        ),
      intent: (i) => i.feedback.style.use(tw('bg-fill/50')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('text-disabled-foreground', COMMAND_DISABLED_FOCUSABLE)),
    });
    return behavior.render;
  },
});
