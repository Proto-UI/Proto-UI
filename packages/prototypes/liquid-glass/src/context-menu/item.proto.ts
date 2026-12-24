import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from '../interactive-surface';
import {
  asContextMenuItem,
  type ContextMenuItemProps as BaseContextMenuItemProps,
  type ContextMenuItemExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { MENU_INSET, MENU_INSET_MARK, MENU_ROW, MENU_ROW_ACTIVE } from '../overlay-surface';

export type ContextMenuItemProps = BaseContextMenuItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype<ContextMenuItemProps, ContextMenuItemExposes>({
  name: 'liquid-glass-context-menu-item',
  modules: asContextMenuItem.modules,
  setup(def) {
    def.props.define({
      inset: { type: 'boolean', empty: 'fallback' },
      variant: { type: 'enum', empty: 'fallback', options: ['default', 'destructive'] },
    });
    def.props.setDefaults({ inset: false, variant: 'default' });

    const behavior = asContextMenuItem();
    const disabled = behavior.getState!('disabled')!;
    const focused = behavior.getState!('focused')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    const active = behavior.getState!('active')!;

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
      when: (w) => w.all(w.prop('variant').eq('destructive'), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw(COMMAND_DISABLED_FOCUSABLE, 'text-disabled-foreground')),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(w.state(active).eq(true), w.state(focused).eq(true), w.state(focusVisible).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
    });
    return behavior.render;
  },
});
