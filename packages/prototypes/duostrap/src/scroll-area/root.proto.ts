import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';

// Proto extension: Duostrap has no authored Scroll Area component.
// Root frames the scroll surface with the classic 4px bordered container grammar;
// Viewport remains the sole scroll owner.
const scrollAreaRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative min-w-0 min-h-0 overflow-hidden rounded-[4px] border border-[#ccc] bg-[#fff] text-[#333] font-sans shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      ),
    });
    return (r) => r.slot();
  },
});

export default scrollAreaRoot;
