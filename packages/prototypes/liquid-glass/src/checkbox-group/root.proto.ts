import type { Prototype } from '@proto.ui/core/authoring';
import type {
  CheckboxGroupRootProps,
  CheckboxGroupRootExposes,
} from '@proto.ui/prototypes-base/checkbox-group';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxGroupRoot } from '@proto.ui/prototypes-base/checkbox-group/root/proto';

type LiquidGlassCheckboxGroupRootProps = CheckboxGroupRootProps & {
  orientation?: 'vertical' | 'horizontal';
};

const prototype = definePrototype({
  name: 'liquid-glass-checkbox-group-root',
  setup(def) {
    asCheckboxGroupRoot();
    const { orientation } = def.props.define({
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
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap items-center gap-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<LiquidGlassCheckboxGroupRootProps, CheckboxGroupRootExposes>;
