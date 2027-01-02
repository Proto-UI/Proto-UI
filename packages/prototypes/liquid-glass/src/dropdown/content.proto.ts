import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import { setupDropdownContent } from '@proto.ui/prototypes-base/dropdown/content/proto';
import type {
  DropdownContentProps as BaseProps,
  DropdownContentExposes,
} from '@proto.ui/prototypes-base/dropdown';
import { setupLiquidGlassMenuPanel } from '../menu-panel04';

export type DropdownContentProps = BaseProps & {
  /** Opaque disables this panel’s backdrop material. */
  material?: 'auto' | 'opaque';
};

const dropdownContent = definePrototype({
  name: 'liquid-glass-dropdown-content',
  setup(def) {
    const { open, transitionState } = setupDropdownContent(def, {
      appear: true,
      enterDuration: 150,
      leaveDuration: 0,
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownContent as Prototype<DropdownContentProps, DropdownContentExposes>;
