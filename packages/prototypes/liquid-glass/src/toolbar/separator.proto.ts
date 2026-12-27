import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarSeparator } from '@proto.ui/prototypes-base/toolbar';

const toolbarSeparator = definePrototype({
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
  name: 'liquid-glass-toolbar-separator',
  setup(def) {
    const { orientation } = asToolbarSeparator();
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');

    def.rule({
      when: () => true,
      style: tw('shrink-0 bg-foreground/8'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw('bg-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-px self-stretch mx-0.5 my-1.5'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-px w-full my-0.5 mx-0'),
    });
    return () => null;
  },
});

export default toolbarSeparator;
