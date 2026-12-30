import { createContextKey, definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asNavigationMenuContent,
  type NavigationMenuContentProps,
  type NavigationMenuContentExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useGlassWhile } from '../dialog/presentation';

export const LIQUID_GLASS_NAVIGATION_CONTENT_PAINT = createContextKey<{ content: boolean }>(
  'liquid-glass-navigation-content-paint'
);

export interface LiquidGlassNavigationMenuContentProps extends NavigationMenuContentProps {
  material?: 'auto' | 'opaque';
}

const navigationMenuContent = definePrototype({
  name: 'liquid-glass-navigation-menu-content',
  setup(def) {
    const behavior = asNavigationMenuContent();
    def.context.provide(LIQUID_GLASS_NAVIGATION_CONTENT_PAINT, () => ({ content: true }));
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw(
        'rounded-2xl border border-border bg-secondary text-secondary-foreground shadow-md z-50 min-w-48 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto p-1 outline-none'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    useGlassWhile(behavior.getState!('open')!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default navigationMenuContent as unknown as Prototype<
  LiquidGlassNavigationMenuContentProps,
  NavigationMenuContentExposes
>;
