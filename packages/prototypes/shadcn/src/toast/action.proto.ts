import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastAction } from '@proto.ui/prototypes-base/toast/action/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { TOAST_ACTION_RECIPES } from './visual-authoring';

const toastAction = definePrototype({
  name: 'shadcn-toast-action',
  setup(def) {
    const { disabled, focusVisible } = asToastAction();
    setupShadcnProfilePaint04(def, TOAST_ACTION_RECIPES, 'new-york-v4');
    const hovered = def.state.define<boolean>('collectionPointerPaint', {
      initialize: () => false,
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const clearHover = def.action('clearCollectionHover', (run) => {
      run.set(hovered, false);
    });
    def.event.on(
      'pointer.enter',
      def.action('enterCollectionHover', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearHover);
    def.event.on('pointer.cancel', clearHover);
    def.lifecycle.onUnmounted(clearHover);
    def.observe(
      disabled,
      def.action('clearDisabledHover', (run) => {
        if (run.get(disabled)) run.set(hovered, false);
      })
    );

    // Passive command paint; Base alone owns action notification and dismissal.
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 shrink-0 items-center justify-center whitespace-nowrap select-none cursor-pointer outline-none transition-colors'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled) || !read.get(hovered),
      style: tw('bg-primary'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(hovered),
      style: tw('bg-primary/90'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastAction;
