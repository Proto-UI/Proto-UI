import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesRoot } from '@proto.ui/prototypes-base/slider/values-root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-slider-values-root',
  setup(def) {
    const { orientation } = asSliderValuesRoot();
    setupShadcnStyleScope04(def);
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 items-center gap-3 text-foreground'),
    });
    def.rule({ when: (read) => read.get(orientation) !== 'vertical', style: tw('flex-wrap') });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap min-h-40'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
