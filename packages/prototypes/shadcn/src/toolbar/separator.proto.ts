import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarSeparator } from '@proto.ui/prototypes-base/toolbar';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-toolbar-separator',
  setup(def) {
    const { orientation } = asToolbarSeparator();
    const style = setupShadcnStyleSelection04(def, 'rhea');

    def.rule({
      when: () => true,
      style: tw('shrink-0 self-stretch bg-border'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) !== 'mira',
      style: tw('w-px h-auto mx-1 my-1'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) === 'mira',
      style: tw('w-px h-auto mx-0.5 my-1'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(style) !== 'mira',
      style: tw('h-px w-auto my-1 mx-1'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(style) === 'mira',
      style: tw('h-px w-auto my-0.5 mx-1'),
    });
    return () => null;
  },
});

export default toolbarSeparator;
