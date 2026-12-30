import { createContextKey, definePrototype, tw } from '@proto.ui/core/authoring';
import { BRUTALIST_PANEL_TOKENS } from '../style';
import { asNavigationMenuContent } from '@proto.ui/prototypes-base/navigation-menu';

export const BRUTALIST_NAVIGATION_CONTENT_PAINT = createContextKey<{ content: boolean }>(
  'brutalist-navigation-content-paint'
);

export default definePrototype({
  name: 'brutalist-navigation-menu-content',
  setup(def) {
    asNavigationMenuContent();
    def.context.provide(BRUTALIST_NAVIGATION_CONTENT_PAINT, () => ({ content: true }));
    def.rule({
      when: () => true,
      style: tw(
        `${BRUTALIST_PANEL_TOKENS} shadow-[3px_3px_0_0_var(--pui-foreground)] z-50 min-w-48 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto p-1.5 outline-none`
      ),
    });
    return (r) => r.slot();
  },
});
