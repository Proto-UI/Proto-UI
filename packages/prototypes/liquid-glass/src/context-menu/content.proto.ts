import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asContextMenuContent,
  type ContextMenuContentProps as BaseContextMenuContentProps,
  type ContextMenuContentExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { useGlassWhile, usePanelMotion } from '../dialog/presentation';
import { setupMenuSurface } from '../dropdown/panel';

export type ContextMenuContentProps = BaseContextMenuContentProps & {
  /** Auto enhances only when live host material capability and user preferences allow it. */
  material?: 'auto' | 'opaque';
};

const contextMenuContent = definePrototype({
  name: 'liquid-glass-context-menu-content',
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const { stateHandles, asTransition } = asContextMenuContent();
    setupMenuSurface(def);
    asTransition.configure({ enterDuration: 150, leaveDuration: 100 });
    usePanelMotion({
      open: stateHandles.open,
      phase: asTransition.transitionState,
      enter: tw('animate-in fade-in-0 zoom-in-95 duration-150'),
      leave: tw('animate-out fade-out-0 zoom-out-95 duration-100'),
    });
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    useGlassWhile(stateHandles.open);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuContent as Prototype<ContextMenuContentProps, ContextMenuContentExposes>;
