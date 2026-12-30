import { projectBase } from '../field/base-projection';
import type { FormRootProps, FormRootExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormRoot } from '@proto.ui/prototypes-base/form';

const prototype = definePrototype({
  name: 'duostrap-form-root',
  setup(def) {
    asFormRoot();
    def.rule({
      when: () => true,
      style: tw('block min-w-0 m-0 mb-[20px] text-foreground text-[14px] leading-[20px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<FormRootProps, FormRootExposes>(prototype, asFormRoot.modules);
