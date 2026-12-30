import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asNavigationMenuRoot,
  type NavigationMenuRootProps as BaseNavigationMenuRootProps,
  type NavigationMenuRootExposes,
} from '@proto.ui/prototypes-base/navigation-menu';

export type NavigationMenuRootProps = BaseNavigationMenuRootProps & {
  /** Auto enhances the floating navigation bar; pass opaque to opt out. */
  material?: 'auto' | 'opaque';
};

const navigationMenuRoot = definePrototype({
  name: 'liquid-glass-navigation-menu-root',
  setup(def) {
    const props = def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    asNavigationMenuRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex max-w-max min-w-0 flex-wrap items-center gap-1 rounded-full border border-border bg-secondary p-1 text-secondary-foreground shadow-sm'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default navigationMenuRoot as Prototype<NavigationMenuRootProps, NavigationMenuRootExposes>;
