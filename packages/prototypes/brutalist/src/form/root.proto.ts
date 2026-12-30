import { projectBase } from '../field/base-projection';
import type { FormRootProps, FormRootExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormRoot } from '@proto.ui/prototypes-base/form';

const prototype = definePrototype({
  name: 'brutalist-form-root',
  setup(def) {
    asFormRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-5 font-sans font-medium text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<FormRootProps, FormRootExposes>(prototype, asFormRoot.modules);
