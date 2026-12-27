import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_BLOCKED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import {
  asContextMenuTrigger,
  type ContextMenuTriggerProps,
  type ContextMenuTriggerExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { EDGE, FILL_DISABLED } from '../overlay-surface';
import { TYPE_BODY } from '../type-scale';

export default definePrototype<ContextMenuTriggerProps, ContextMenuTriggerExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-context-menu-trigger',
  modules: asContextMenuTrigger.modules,
  setup(def) {
    const behavior = asContextMenuTrigger();
    const disabled = behavior.getState!('disabled')!;
    const focusVisible = behavior.getState!('focusVisible')!;

    // An area of the page, not a control, so it is content and has no glass.
    def.feedback.style.use(
      tw(
        'rounded-[26px] inline-flex box-border min-w-0 items-center justify-center px-5 py-3.5 font-sans bg-secondary text-foreground outline-none whitespace-normal select-none',
        TYPE_BODY
      )
    );
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active')
        ),
      intent: (i) => i.feedback.style.use(tw(EDGE)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_BLOCKED, FILL_DISABLED)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    return behavior.render;
  },
});
