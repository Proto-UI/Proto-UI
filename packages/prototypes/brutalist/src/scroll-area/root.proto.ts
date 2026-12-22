import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';

export const BrutalistScrollAreaRoot = definePrototype({
  name: 'brutalist-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative block overflow-hidden rounded-base border-2 border-foreground bg-background text-foreground font-sans font-medium'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default BrutalistScrollAreaRoot;
