import { definePrototype, tw } from '@proto.ui/core/authoring';
import { COMMAND_DISABLED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import { asToastClose } from '@proto.ui/prototypes-base/toast/close/proto';

const toastClose = definePrototype({
  name: 'liquid-glass-toast-close',
  setup(def) {
    const { disabled, focused, focusVisible } = asToastClose();
    // Capsule secondary dismiss control; muted fill stays distinct from Root's
    // secondary surface under Reduce Transparency and Increase Contrast.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-full border border-border bg-muted text-foreground shadow-xs font-sans font-medium text-xs leading-4 inline-flex min-w-0 shrink-0 items-center justify-center h-8 px-3 whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(focused),
      style: tw(COMMAND_FOCUSED_ELEVATION),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastClose;
