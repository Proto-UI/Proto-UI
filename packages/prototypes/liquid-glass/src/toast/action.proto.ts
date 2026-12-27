import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import { EDGE, FILL_PROMINENT_STRONG } from '../overlay-surface';
import {
  asToastAction,
  type ToastActionProps,
  type ToastActionExposes,
} from '@proto.ui/prototypes-base/toast';

export default definePrototype<ToastActionProps, ToastActionExposes>({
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
  name: 'liquid-glass-toast-action',
  setup(def) {
    const behavior = asToastAction();
    const disabled = behavior.getState!('disabled')!;
    const focused = behavior.getState!('focused')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    const pressed = def.state.bool('toastActionPressed', false);

    def.event.on('pointer.down', () => {
      if (!disabled.get()) pressed.set(true, 'reason: toast action press');
    });
    for (const end of ['pointer.up', 'pointer.leave', 'pointer.cancel', 'press.cancel'] as const) {
      def.event.on(end, () => pressed.set(false, 'reason: toast action release'));
    }
    disabled.watch((_run, event) => {
      if (event.type === 'next' && event.next) pressed.set(false, 'reason: toast action disabled');
    });

    // Borderless Apple prominent translucent capsule on top of the glass banner:
    // distinct primary hierarchy with luminous press feedback, stepping to strong
    // opaque fill under increased contrast, forced colors, or reduced transparency.
    def.feedback.style.use(
      tw(
        'rounded-full font-sans font-medium text-xs leading-4 inline-flex min-w-0 shrink-0 items-center justify-center h-8 px-3.5 whitespace-nowrap select-none cursor-pointer outline-none transition-colors duration-150'
      )
    );
    def.rule({
      when: (w) => w.state(disabled).eq(false),
      intent: (i) => i.feedback.style.use(tw('bg-primary/80 text-primary-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(disabled).eq(false), w.state(pressed).eq(true)),
      intent: (i) => i.feedback.style.use(tw('bg-primary/60 text-primary-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(
            w.meta('preference.contrast').eq('more'),
            w.meta('preference.forcedColors').eq('active'),
            w.meta('preference.reducedTransparency').eq('reduce')
          )
        ),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT_STRONG)),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active')
        ),
      intent: (i) => i.feedback.style.use(tw(EDGE)),
    });
    def.rule({
      when: (w) => w.all(w.state(disabled).eq(false), w.state(focused).eq(true)),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUSED_ELEVATION)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground', COMMAND_DISABLED)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    return behavior.render;
  },
});
