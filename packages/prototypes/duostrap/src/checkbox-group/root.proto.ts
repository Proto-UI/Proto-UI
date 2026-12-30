import type {
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
} from '@proto.ui/prototypes-base/checkbox-group';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxGroupRoot } from '@proto.ui/prototypes-base/checkbox-group';
import { projectBase } from '../field/base-projection';

type DuostrapCheckboxGroupRootProps = CheckboxGroupRootProps & {
  orientation?: 'vertical' | 'horizontal';
};

const prototype = definePrototype({
  name: 'duostrap-checkbox-group-root',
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
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 flex-col text-foreground text-[14px] leading-[20px]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap items-center gap-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<DuostrapCheckboxGroupRootProps, CheckboxGroupRootExposes>(prototype);
