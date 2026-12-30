import { createContextKey, definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asNavigationMenuContent,
  type NavigationMenuContentProps,
  type NavigationMenuContentExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useMenuPlacement } from '../dropdown/menu-paint';

export const DUOSTRAP_NAVIGATION_CONTENT_PAINT = createContextKey<{ content: boolean }>(
  'duostrap-navigation-content-paint'
);

export default definePrototype({
  name: 'duostrap-navigation-menu-content',
  setup(def) {
    asNavigationMenuContent();
    def.context.provide(DUOSTRAP_NAVIGATION_CONTENT_PAINT, () => ({ content: true }));
    useMenuPlacement({ sideOffset: 2 });
    def.rule({
      when: () => true,
      style: tw(
        'z-[1000] min-w-[160px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)] outline-none'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<NavigationMenuContentProps, NavigationMenuContentExposes>;
