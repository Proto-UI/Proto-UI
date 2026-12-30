import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asDropdownContent,
  type DropdownContentProps as BaseDropdownContentProps,
  type DropdownContentExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { useGlassWhile, usePanelMotion } from '../dialog/presentation';
import { setupMenuSurface } from './panel';

export interface DropdownContentProps extends BaseDropdownContentProps {
  /** Opaque suppresses optical glass when nested inside another glass surface. */
  material?: 'auto' | 'opaque';
}

const dropdownContent = definePrototype({
  name: 'liquid-glass-dropdown-content',
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const { stateHandles, asTransition } = asDropdownContent();
    setupMenuSurface(def);
    asTransition.configure({ enterDuration: 150, leaveDuration: 0 });
    // duration-150 同时设置过渡时长，定位坐标不能随入场动画插值。
    def.rule({
      when: () => true,
      style: tw('transition-none origin-[var(--proto-ui-transform-origin)]'),
    });
    useGlassWhile(stateHandles.open);
    usePanelMotion({
      open: stateHandles.open,
      phase: asTransition.transitionState,
      enter: tw('animate-in fade-in-0 zoom-in-95 duration-150'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownContent as Prototype<DropdownContentProps, DropdownContentExposes>;
