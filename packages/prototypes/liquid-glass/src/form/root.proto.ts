import type { Prototype } from '@proto.ui/core/authoring';
import type { FormRootProps, FormRootExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFormRoot } from '@proto.ui/prototypes-base/form/root/proto';

const prototype = definePrototype({
  name: 'liquid-glass-form-root',
  setup(def) {
    asFormRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-5 text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<FormRootProps, FormRootExposes>;
