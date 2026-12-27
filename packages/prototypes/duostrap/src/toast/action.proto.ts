import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastAction } from '@proto.ui/prototypes-base/toast/action/proto';

const toastAction = definePrototype({
  name: 'duostrap-toast-action',
  setup(def) {
    const { disabled, focused, focusVisible } = asToastAction();
    const hovered = def.state.define<boolean>('toastPointerPaint', {
      initialize: () => false,
    });

    const clearHover = def.action('clearToastHover', (run) => {
      run.set(hovered, false);
    });
    def.event.on(
      'pointer.enter',
      def.action('enterToastHover', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearHover);
    def.event.on('pointer.cancel', clearHover);
    def.lifecycle.onUnmounted(clearHover);
    def.observe(
      disabled,
      def.action('clearDisabledToastHover', (run) => {
        if (run.get(disabled)) run.set(hovered, false);
      })
    );

    // The Action keeps historical link paint and borrows Base command state.
    def.rule({
      when: () => true,
      style: tw(
        'inline-block min-w-0 mt-1.5 text-[14px] leading-[20px] font-bold no-underline cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(hovered) && !read.get(focused),
      style: tw('text-[#08c]'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && (read.get(hovered) || read.get(focused)),
      style: tw('text-[#005580] underline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-[#999] cursor-default pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastAction;
