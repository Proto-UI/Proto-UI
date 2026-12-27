import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastClose } from '@proto.ui/prototypes-base/toast/close/proto';

const toastClose = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-toast-close',
  setup(def) {
    const { disabled, focused, focusVisible } = asToastClose();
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

    // less/close.less plus .alert .close offsets; authored slots put this
    // command first with '×', as in upstream Duostrap alert markup.
    def.rule({
      when: () => true,
      style: tw(
        'relative top-[-2px] right-[-21px] float-right text-[20px] font-bold leading-[20px] text-paint-[#000_0_1px_0_rgb(255_255_255/100%)] opacity-20 no-underline cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && (read.get(hovered) || read.get(focused)),
      style: tw('opacity-40'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('cursor-default pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    return (r) => r.slot();
  },
});

export default toastClose;
