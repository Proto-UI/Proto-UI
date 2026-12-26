import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChipRemove } from '@proto.ui/prototypes-base/combobox/chip-remove/proto';
import { COMMAND_FOCUS_INSET } from '../interactive-surface';

export default definePrototype({
  name: 'liquid-glass-combobox-chip-remove',
  setup(def) {
    const { disabled, focusVisible } = asComboboxChipRemove();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex size-4 items-center justify-center rounded-full text-muted-foreground outline-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS_INSET),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
