import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNavigationMenuRoot } from '@proto.ui/prototypes-base/navigation-menu';

export default definePrototype({
  name: 'brutalist-navigation-menu-root',
  setup(def) {
    asNavigationMenuRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative z-10 inline-flex max-w-max min-w-0 flex-wrap items-center justify-center gap-1 rounded-base border-2 border-black bg-main p-1 text-main-foreground font-sans font-medium'
      ),
    });
    return (r) => r.slot();
  },
});
