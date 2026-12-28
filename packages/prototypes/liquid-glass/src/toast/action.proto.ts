import { definePrototype, tw } from '@proto.ui/core/authoring';
import { COMMAND_DISABLED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import { EDGE, FILL_PROMINENT_STRONG } from '../overlay-surface';
import { asToastAction } from '@proto.ui/prototypes-base/toast/action/proto';

const toastAction = definePrototype({
  name: 'liquid-glass-toast-action',
  setup(def) {
    const { disabled, focused, focusVisible } = asToastAction();
    const pressed = def.state.define<boolean>('toastActionPressed', { initialize: () => false });
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');

    const pressDown = def.action('toastActionPressDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    });
    const pressUp = def.action('toastActionPressUp', (run) => {
      run.set(pressed, false);
    });
    def.event.on('pointer.down', pressDown);
    def.event.on('pointer.up', pressUp);
    def.event.on('pointer.leave', pressUp);
    def.event.on('pointer.cancel', pressUp);
    def.event.on('press.cancel', pressUp);
    def.lifecycle.onUnmounted(pressUp);
    def.observe(
      disabled,
      def.action('toastActionDisabledReset', (run) => {
        if (run.get(disabled)) run.set(pressed, false);
      })
    );

    // Borderless Apple prominent translucent capsule on top of the glass banner:
    // distinct primary hierarchy with luminous press feedback, stepping to strong
    // opaque fill under increased contrast, forced colors, or reduced transparency.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-full font-sans font-medium text-xs leading-4 inline-flex min-w-0 shrink-0 items-center justify-center h-8 px-3.5 whitespace-nowrap select-none cursor-pointer outline-none transition-colors duration-150'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled),
      style: tw('bg-primary/80 text-primary-foreground'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw('bg-primary/60 text-primary-foreground'),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) &&
        (read.get(contrast) === 'more' ||
          read.get(forcedColors) === 'active' ||
          read.get(reducedTransparency) === 'reduce'),
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(focused),
      style: tw(COMMAND_FOCUSED_ELEVATION),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-muted text-foreground', COMMAND_DISABLED),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastAction;
