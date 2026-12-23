import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetLegend } from '@proto.ui/prototypes-base/fieldset';
export default definePrototype({
  name: 'duostrap-fieldset-legend',
  setup(def) {
    const inherited = asFieldsetLegend();
    def.rule({
      when: () => true,
      style: tw(
        'block w-full m-0 mb-[20px] p-0 border-0 border-b border-border text-[21px] font-normal leading-[40px] text-foreground'
      ),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('opacity-50') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
