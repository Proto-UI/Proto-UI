import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxGroupRoot } from '@proto.ui/prototypes-base/checkbox-group/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-checkbox-group-root',
  setup(def) {
    asCheckboxGroupRoot();
    setupShadcnStyleScope04(def);
    const props = def.props.define({
      orientation: {
        type: 'enum',
        options: ['vertical', 'horizontal'],
        default: 'vertical',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-3 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.orientation) === 'horizontal',
      style: tw('flex-row flex-wrap items-center gap-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
