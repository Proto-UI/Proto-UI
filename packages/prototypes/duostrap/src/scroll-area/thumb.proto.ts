import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaThumb } from '@proto.ui/prototypes-base/scroll-area/thumb/proto';

const scrollAreaThumb = definePrototype({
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
  name: 'duostrap-scroll-area-thumb',
  setup(def) {
    asScrollAreaThumb();
    const forcedColors = def.meta.preference('preference.forcedColors');
    // Fill the track cross-axis cleanly; the Scroll host owns scrolling-axis
    // extent and flex-grow: 0, so flex-1 would leave a zero basis on an empty thumb.
    def.rule({
      when: () => true,
      style: tw(
        'relative h-full w-full rounded-[4px] border border-[#b3b3b3] bg-[linear-gradient(#fff,#e6e6e6)] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(forcedColors) === 'active',
      style: tw('box-border border border-current'),
    });
    return (r) => r.slot();
  },
});

export default scrollAreaThumb;
