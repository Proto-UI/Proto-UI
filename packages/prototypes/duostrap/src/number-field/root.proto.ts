import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldRoot } from '@proto.ui/prototypes-base/number-field/root/proto';

export default definePrototype({
  name: 'duostrap-number-field-root',
  setup(def) {
    asNumberFieldRoot();
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[4px] font-sans text-foreground text-[14px] leading-[20px]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
