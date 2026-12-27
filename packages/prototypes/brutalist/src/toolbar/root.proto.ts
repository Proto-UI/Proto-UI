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
  name: 'brutalist-toolbar-root',
  setup(def) {
    const { orientation, disabled } = asToolbarRoot();

    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-black bg-secondary-background text-foreground shadow-[3px_3px_0_0_var(--pui-foreground)] p-2 flex w-fit min-w-0 gap-1.5 font-sans font-medium'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row items-center'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-muted'),
    });
    return (r) => r.slot();
  },
});

export default toolbarRoot;
