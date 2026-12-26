import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChipRemove } from '@proto.ui/prototypes-base/combobox/chip-remove/proto';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export default definePrototype({
  name: 'brutalist-combobox-chip-remove',
  setup(def) {
    const { disabled, focusVisible } = asComboboxChipRemove();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex size-4 items-center justify-center rounded-base border border-black bg-secondary-background text-foreground outline-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
