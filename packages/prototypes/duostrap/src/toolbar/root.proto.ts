import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarRoot } from '@proto.ui/prototypes-base/toolbar';

const toolbarRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-toolbar-root',
  setup(def) {
    const { orientation } = asToolbarRoot();

    def.rule({
      when: () => true,
      style: tw('flex w-fit min-w-0 gap-[5px] my-[10px]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap items-center'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch'),
    });
    return (r) => r.slot();
  },
});

export default toolbarRoot;
