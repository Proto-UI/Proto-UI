import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressIndicator } from '@proto.ui/prototypes-base/progress/indicator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-progress-indicator',
  setup(def) {
    const { indeterminate } = asProgressIndicator();
    // Retains the Luma compatibility selection without another style owner.
    setupShadcnStyleSelection04(def, 'luma');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: () => true,
      style: tw('block h-full bg-primary transition-none'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw('transition-[width] duration-300 ease-in-out'),
    });
    // The retained Base percentage token is the sole determinate width target.
    def.rule({
      when: (read) => !read.get(indeterminate),
      style: tw('w-[calc(var(--pui-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(indeterminate),
      style: tw('w-1/3 ms-auto me-auto rounded-[inherit] opacity-80'),
    });
    return (r) => r.slot();
  },
});

export default progressIndicator;
