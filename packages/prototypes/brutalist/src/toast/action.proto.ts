import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastAction } from '@proto.ui/prototypes-base/toast/action/proto';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';

const toastAction = definePrototype({
  name: 'brutalist-toast-action',
  setup(def) {
    const { disabled, focusVisible } = asToastAction();
    const pressed = def.state.define<boolean>('toastPointerPressed', {
      initialize: () => false,
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const clearPressed = def.action('clearToastPress', (run) => {
      run.set(pressed, false);
    });
    def.event.on(
      'pointer.down',
      def.action('pressToastPointer', (run) => {
        if (!run.get(disabled)) run.set(pressed, true);
      })
    );
    def.event.on('pointer.up', clearPressed);
    def.event.on('pointer.leave', clearPressed);
    def.event.on('pointer.cancel', clearPressed);
    def.lifecycle.onUnmounted(clearPressed);
    def.observe(
      disabled,
      def.action('clearDisabledPress', (run) => {
        if (run.get(disabled)) run.set(pressed, false);
      })
    );

    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-black bg-main text-main-foreground shadow-[4px_4px_0_0_#000] font-sans font-bold text-xs leading-4 inline-flex min-w-0 shrink-0 items-center justify-center h-8 px-3 whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${BRUTALIST_DISABLED_TOKENS} cursor-not-allowed shadow-none`),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastAction;
