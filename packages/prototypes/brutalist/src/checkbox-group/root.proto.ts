import type { Prototype } from '../field/base-projection';
import type {
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
} from '@proto.ui/prototypes-base/checkbox-group';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxGroupRoot } from '@proto.ui/prototypes-base/checkbox-group';

type BrutalistCheckboxGroupRootProps = CheckboxGroupRootProps & {
  orientation?: 'vertical' | 'horizontal';
};

const prototype = definePrototype({
  name: 'brutalist-checkbox-group-root',
  setup(def) {
    asCheckboxGroupRoot();
    const { orientation } = def.props.define({
      orientation: {
        type: 'enum',
        default: 'vertical',
        options: ['vertical', 'horizontal'],
        empty: 'fallback',
      },
    });
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 flex-col gap-3 text-foreground') });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap items-center gap-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<BrutalistCheckboxGroupRootProps, CheckboxGroupRootExposes>;
