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
  name: 'brutalist-toolbar-separator',
  setup(def) {
    const { orientation } = asToolbarSeparator();

    def.rule({
      when: () => true,
      style: tw('shrink-0 bg-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-[2px] self-stretch mx-1 my-0.5'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-[2px] w-full my-1 mx-0'),
    });
    return () => null;
  },
});

export default toolbarSeparator;
