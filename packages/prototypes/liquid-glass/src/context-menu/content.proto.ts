import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import { setupContextMenuContent } from '@proto.ui/prototypes-base/context-menu/content/proto';
import type {
  ContextMenuContentProps as BaseProps,
  ContextMenuContentExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { setupLiquidGlassMenuPanel } from '../menu-panel04';

export type ContextMenuContentProps = BaseProps & {
  /** Opaque disables this panel’s backdrop material. */
  material?: 'auto' | 'opaque';
};

const contextMenuContent = definePrototype({
  name: 'liquid-glass-context-menu-content',
  setup(def) {
    const { open, transitionState } = setupContextMenuContent(def, {
      appear: true,
      enterDuration: 150,
      leaveDuration: 100,
    });
    setupLiquidGlassMenuPanel(def, open);
    const motion = def.meta.preference('preference.reducedMotion');
    // Do not animate the placement coordinates together with entry or exit.
    def.rule({
      when: () => true,
      style: tw('transition-none origin-[var(--proto-ui-transform-origin)]'),
    });
    def.rule({
      when: (r) =>
        r.get(open) && r.get(transitionState) === 'entering' && r.get(motion) === 'no-preference',
      style: tw('animate-in fade-in-0 zoom-in-95 duration-150'),
    });
    def.rule({
      when: (r) =>
        !r.get(open) && r.get(transitionState) === 'leaving' && r.get(motion) === 'no-preference',
      style: tw('animate-out fade-out-0 zoom-out-95 duration-100'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuContent as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;
