import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressIndicator } from '@proto.ui/prototypes-base/progress/indicator/proto';

const progressIndicator = definePrototype({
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
  name: 'brutalist-progress-indicator',
  setup(def) {
    const { indeterminate, percentage } = asProgressIndicator();
    def.rule({
      when: () => true,
      style: tw('block h-full box-border bg-main transition-[width] duration-300 ease-in-out'),
    });
    def.rule({
      when: (read) => !read.get(indeterminate),
      style: tw('w-[calc(var(--pui-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => {
        if (read.get(indeterminate)) return false;
        const value = read.get(percentage);
        return value !== 0 && value !== 100;
      },
      style: tw('border-r border-border'),
    });
    def.rule({
      when: (read) => read.get(indeterminate),
      style: tw('w-1/3 ms-auto me-auto border-l border-r border-border opacity-80'),
    });
    return (r) => r.slot();
  },
});

export default progressIndicator;
