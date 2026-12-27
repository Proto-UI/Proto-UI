import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaThumb } from '@proto.ui/prototypes-base/scroll-area/thumb/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-scroll-area-thumb',
  setup(def) {
    asScrollAreaThumb();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const forcedColors = def.meta.preference('preference.forcedColors');
    // Fill the track's cross-axis thickness. The Scroll host overrides the
    // scrolling-axis dimension with its measured extent and owns flex-grow: 0.
    // Keeping flex-1 would leave a zero flex basis on the empty hit target.
    def.rule({ when: () => true, style: tw('relative h-full w-full bg-border') });
    def.rule({
      when: (read) => read.get(forcedColors) === 'active',
      style: tw('box-border border border-current'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'sera',
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'lyra' && read.get(style) !== 'sera',
      style: tw('rounded-full'),
    });
    return (r) => r.slot();
  },
});

export default scrollAreaThumb;
