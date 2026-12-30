import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asNavigationMenuTrigger,
  type NavigationMenuTriggerProps,
  type NavigationMenuTriggerExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationTriggerPaint } from './interaction-paint';

export interface LiquidGlassNavigationMenuTriggerProps extends NavigationMenuTriggerProps {
  prominence?: 'regular' | 'prominent';
}

const navigationMenuTrigger = definePrototype({
  name: 'liquid-glass-navigation-menu-trigger',
  setup(def) {
    const behavior = asNavigationMenuTrigger();
    def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex min-w-0 cursor-pointer select-none items-center justify-center gap-1 rounded-full bg-secondary px-3.5 py-1.5 text-sm font-medium text-secondary-foreground outline-none transition-colors'
      ),
    });
    useNavigationTriggerPaint(behavior.stateHandles!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default navigationMenuTrigger as unknown as Prototype<
  LiquidGlassNavigationMenuTriggerProps,
  NavigationMenuTriggerExposes
>;
