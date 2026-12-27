import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastClose } from '@proto.ui/prototypes-base/toast/close/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { TOAST_CLOSE_RECIPES } from './visual-authoring';

const toastClose = definePrototype({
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
  name: 'shadcn-toast-close',
  setup(def) {
    const { disabled, focusVisible } = asToastClose();
    setupShadcnProfilePaint04(def, TOAST_CLOSE_RECIPES, 'new-york-v4');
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

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 shrink-0 items-center justify-center whitespace-nowrap select-none cursor-pointer outline-none transition-colors'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled) || !read.get(hovered),
      style: tw('bg-transparent text-muted-foreground'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(hovered),
      style: tw('bg-accent text-accent-foreground'),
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
    return (r) => r.slot();
  },
});

export default toastClose;
