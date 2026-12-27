import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderRoot } from '@proto.ui/prototypes-base/slider/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

// Independent scalar projection of shadcn-ui/ui@3d98900e .cn-slider*.
export default definePrototype({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'flex',
        'vue3': 'flex',
        'vue2': 'flex',
        'web-components': 'flex',
        'gpui': 'row',
        'flutter': 'row',
      },
    },
  },
  name: 'shadcn-slider-root',
  setup(def) {
    const { orientation } = asSliderRoot();
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive('style', (read) =>
      read.get(scope) === 'inherit' ? 'nova' : read.get(scope)
    );
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 items-center gap-3 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('w-full flex-wrap'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) === 'new-york-v4',
      style: tw('min-h-[11rem]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(style) !== 'new-york-v4',
      style: tw('min-h-40'),
    });
    return (r) => r.slot();
  },
});
