import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChips } from '@proto.ui/prototypes-base/combobox/chips/proto';

export default definePrototype({
  name: 'liquid-glass-combobox-chips',
  setup(def) {
    asComboboxChips();
    def.rule({
      when: () => true,
      style: tw(
        'flex min-h-9 flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background/80 px-2.5 py-1.5 text-sm text-foreground'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
