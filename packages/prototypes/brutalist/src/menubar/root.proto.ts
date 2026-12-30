import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMenubarRoot } from '@proto.ui/prototypes-base/menubar';

export default definePrototype({
  name: 'brutalist-menubar-root',
  setup(def) {
    asMenubarRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex min-w-0 flex-wrap items-center gap-1 rounded-base border-2 border-black bg-secondary-background p-1 font-sans font-medium text-foreground shadow-[4px_4px_0_0_#000]'
      ),
    });
    return (r) => r.slot();
  },
});
