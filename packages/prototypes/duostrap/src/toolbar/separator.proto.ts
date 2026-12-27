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
  name: 'duostrap-toolbar-separator',
  setup(def) {
    const { orientation } = asToolbarSeparator();

    def.rule({
      when: () => true,
      style: tw('shrink-0 self-stretch bg-border'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-[1px] h-auto mx-[5px] my-[2px]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-[1px] w-full my-[5px] mx-0'),
    });
    return () => null;
  },
});

export default toolbarSeparator;
