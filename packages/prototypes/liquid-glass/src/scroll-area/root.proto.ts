import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';

const scrollAreaRoot = definePrototype({
  name: 'liquid-glass-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    // Content boundary only: never place Liquid Glass material on the scroll
    // container itself so floating glass bars never stack glass-on-glass.
    def.rule({
      when: () => true,
      style: tw('relative min-h-0 min-w-0 overflow-hidden text-foreground font-sans'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default scrollAreaRoot;
