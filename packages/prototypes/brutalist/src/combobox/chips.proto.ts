import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChips } from '@proto.ui/prototypes-base/combobox/chips/proto';

export default definePrototype({
  name: 'brutalist-combobox-chips',
  setup(def) {
    asComboboxChips();
    def.rule({
      when: () => true,
      style: tw(
        'flex min-h-10 flex-wrap items-center gap-1.5 rounded-base border-2 border-black bg-secondary-background px-2.5 py-1.5 font-sans font-medium text-foreground'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
