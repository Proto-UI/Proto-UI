import type {
  NumberFieldRootProps,
  NumberFieldRootExposes,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field';
import { projectBase } from '../field/base-projection';

const prototype = definePrototype({
  name: 'duostrap-number-field-root',
  setup(def) {
    asNumberFieldRoot();
    // Numeric composition is a Proto extension, not a Duostrap plugin.
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[4px] font-sans text-foreground text-[14px] leading-[20px]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<NumberFieldRootProps, NumberFieldRootExposes>(
  prototype,
  asNumberFieldRoot.modules
);
