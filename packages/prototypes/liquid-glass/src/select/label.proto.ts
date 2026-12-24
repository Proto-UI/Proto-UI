import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectLabel } from '@proto.ui/prototypes-base/select/label/proto';

// Group-local accessible name only; family typography mirrors the Dropdown Label.
const selectLabel = definePrototype({
  name: 'liquid-glass-select-label',
  setup(def) {
    asSelectLabel();
    def.rule({
      when: () => true,
      style: tw('px-3 py-1 text-xs font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectLabel;
